#!/usr/bin/env node
// Lists every upstream commit since the ledger's base that VNBot has not decided on yet,
// and dry-runs each one against HEAD so triage starts from facts: does it apply, which
// VNBot files it touches, does it carry a migration. Writes nothing to the working tree.
//
//   node scripts/upstream/triage.mjs [--no-fetch] [--from <ref>] [--to <ref>] [--out <dir>]
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LEDGER = "docs/upstream/ledger.tsv";
const DECISIONS = new Set(["base", "taken", "adapted", "skipped", "deferred"]);
const MIGRATIONS = "packages/db/prisma/migrations/";

export function parseLedger(text) {
  let repo;
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    if (line.startsWith("#")) {
      const match = line.match(/^#\s*repo:\s*(\S+)/);
      if (match) repo = match[1];
      continue;
    }
    const [commit, pr, decision, note = ""] = line.split("\t");
    if (commit === "upstream_commit") continue;
    if (!/^[0-9a-f]{40}$/.test(commit ?? "") || !DECISIONS.has(decision)) {
      throw new Error(`${LEDGER}: bad row: ${line}`);
    }
    rows.push({ commit, pr, decision, note });
  }
  const base = rows.findLast((row) => row.decision === "base");
  if (!repo || !base) throw new Error(`${LEDGER} needs a "# repo:" line and a base row`);
  return { repo, base: base.commit, rows };
}

/** The part of the product a path belongs to, coarse enough to group a triage table. */
export function areaOf(file) {
  if (file.startsWith(MIGRATIONS)) return "migration";
  if (file.startsWith(".github/")) return "ci";
  if (file.startsWith("docs/") || !file.includes("/")) return "docs-root";
  const [top, name] = file.split("/");
  if (top === "apps" || top === "packages") return name;
  return top;
}

/** Reads `git apply --3way` output: which files merged with conflicts or are missing here. */
export function parseApply(output) {
  const conflicts = new Set();
  for (const line of output.split("\n")) {
    const conflict = line.match(/^Applied patch to '(.+)' with conflicts\.$/);
    const missing = line.match(/^error: (.+): does not exist in index$/);
    const file = conflict?.[1] ?? missing?.[1];
    if (file) conflicts.add(file);
  }
  return [...conflicts];
}

export function takenFromTrailers(log) {
  return new Set([...log.matchAll(/cherry picked from commit ([0-9a-f]{40})/g)].map((m) => m[1]));
}

const git = (args, options = {}) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, ...options });

function tryGit(args, options) {
  try {
    return { ok: true, out: git(args, { stdio: ["pipe", "pipe", "pipe"], ...options }) };
  } catch (error) {
    return { ok: false, out: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}

/** clean | already | conflict, judged against HEAD in a throwaway index. */
function dryRun(commit, head, env) {
  const patch = git(["diff", "--binary", `${commit}^`, commit]);
  if (!patch.trim()) return { status: "empty", conflicts: [] };
  git(["read-tree", head], { env });
  if (tryGit(["apply", "--cached", "--check"], { env, input: patch }).ok) {
    return { status: "clean", conflicts: [] };
  }
  if (tryGit(["apply", "--cached", "--check", "-R"], { env, input: patch }).ok) {
    return { status: "already", conflicts: [] };
  }
  const merged = tryGit(["apply", "--cached", "--3way"], { env, input: patch });
  if (merged.ok) return { status: "clean-3way", conflicts: [] };
  return { status: "conflict", conflicts: parseApply(merged.out) };
}

// Walk only the selected first-parent line. A tag on another branch cannot label a fix.
function releaseOf(commits) {
  const tags = new Map();
  for (const line of git([
    "for-each-ref",
    "--sort=v:refname",
    "--format=%(objectname) %(*objectname) %(refname)",
    "refs/upstream/tags/",
  ])
    .trim()
    .split("\n")) {
    if (!line) continue;
    const [object, peeled, ref] = line.split(" ");
    if (!tags.has(peeled || object))
      tags.set(peeled || object, ref.slice("refs/upstream/tags/".length));
  }
  const release = new Map();
  let label = "unreleased";
  for (const commit of commits) {
    label = tags.get(commit) ?? label;
    release.set(commit, label);
  }
  return release;
}

function resolveCommit(ref) {
  return git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]).trim();
}

const tsv = (value) => String(value).replaceAll(/[\t\n]/g, " ");

function main() {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => {
    const at = args.indexOf(name);
    return at === -1 ? fallback : args[at + 1];
  };

  const outDir = flag("--out", ".tmp/upstream");
  const ledger = parseLedger(readFileSync(LEDGER, "utf8"));

  if (!args.includes("--no-fetch")) {
    git([
      "fetch",
      "--quiet",
      "--no-tags",
      ledger.repo,
      "+refs/heads/main:refs/upstream/main",
      "+refs/tags/v*:refs/upstream/tags/v*",
    ]);
  }

  const head = resolveCommit("HEAD");
  const from = resolveCommit(flag("--from", ledger.base));
  const to = resolveCommit(flag("--to", "refs/upstream/main"));
  const history = git(["rev-list", "--first-parent", to]).trim().split("\n");
  const offset = history.indexOf(from);
  if (offset < 0 || history.indexOf(ledger.base) < offset)
    throw new Error("Expected ledger base, --from and --to in first-parent order");
  const commits = history.slice(0, offset);
  // A bounded scan can stop between tags. Label it from the same upstream line,
  // but never dry-run commits beyond the requested end.
  const upstream = tryGit(["rev-list", "--first-parent", "refs/upstream/main"]);
  const line = upstream.ok ? upstream.out.trim().split("\n") : [];
  const release = releaseOf(line.includes(to) ? line : commits);
  commits.reverse();

  const decided = new Map(ledger.rows.map((row) => [row.commit, row.decision]));
  const log = git(["log", "--format=%B", head]);
  for (const commit of takenFromTrailers(log)) {
    if (decided.get(commit) !== "adapted") decided.set(commit, "taken");
  }
  for (const [, commit] of log.matchAll(/^Upstream-adapted: ([0-9a-f]{40})$/gm))
    decided.set(commit, "adapted");
  const vnbotChanged = new Set(git(["diff", "--name-only", ledger.base, head]).split("\n"));
  const objects = git(["rev-parse", "--path-format=absolute", "--git-path", "objects"]).trim();
  const scratch = mkdtempSync(path.join(os.tmpdir(), "upstream-triage-"));

  const rows = [];
  try {
    // A three-way apply can write blobs even with a temporary index.
    const env = {
      ...process.env,
      GIT_INDEX_FILE: path.join(scratch, "index"),
      GIT_OBJECT_DIRECTORY: path.join(scratch, "objects"),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: [objects, process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES]
        .filter(Boolean)
        .join(path.delimiter),
    };
    mkdirSync(env.GIT_OBJECT_DIRECTORY);
    for (const [n, commit] of commits.entries()) {
      if (n % 100 === 0) process.stderr.write(`${n}/${commits.length}\n`);
      const subject = git(["log", "-1", "--format=%s", commit]).trim();
      const files = git(["diff", "--name-only", `${commit}^`, commit])
        .split("\n")
        .filter(Boolean);
      const known = decided.get(commit);
      const { status, conflicts } = known
        ? { status: known, conflicts: [] }
        : dryRun(commit, head, env);
      rows.push({
        release: release.get(commit) ?? "unreleased",
        commit,
        pr: subject.match(/\(#(\d+)\)\s*$/)?.[1] ?? "-",
        status,
        migration: files.some((file) => file.startsWith(MIGRATIONS)) ? "yes" : "",
        areas: [...new Set(files.map(areaOf))].join(","),
        vnbotFiles: files.filter((file) => vnbotChanged.has(file)).length,
        conflicts: conflicts.join(" "),
        subject,
      });
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  mkdirSync(outDir, { recursive: true });
  const stamp = [head, from, to].map((sha) => sha.slice(0, 12)).join("-");
  const header =
    "release\tupstream_commit\tpr\tstatus\tmigration\tareas\tvnbot_files\tconflicts\tsubject";
  const lines = rows.map((r) =>
    [
      r.release,
      r.commit,
      r.pr,
      r.status,
      r.migration,
      r.areas,
      r.vnbotFiles,
      r.conflicts,
      r.subject,
    ]
      .map(tsv)
      .join("\t"),
  );
  const report = `${header}\n${lines.join("\n")}\n`;
  const digest = createHash("sha256").update(report).digest("hex").slice(0, 16);
  const file = path.join(outDir, `triage-${stamp}-${digest}.tsv`);
  // Concurrent scans of the same range must only expose complete reports.
  const temporary = path.join(outDir, `.triage-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, report);
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }

  const counts = new Map();
  for (const r of rows) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  console.log(`base ${from.slice(0, 9)} → ${to.slice(0, 9)}: ${rows.length} commits`);
  for (const [status, count] of [...counts].sort()) console.log(`  ${status}: ${count}`);
  console.log(`  with migrations: ${rows.filter((r) => r.migration).length}`);
  console.log(file);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
