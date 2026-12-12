import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { areaOf, LEDGER, parseApply, parseLedger, takenFromTrailers } from "../upstream/triage.mjs";

const sha = (char) => char.repeat(40);

test("the committed ledger parses and names a base", () => {
  const ledger = parseLedger(readFileSync(LEDGER, "utf8"));
  assert.match(ledger.repo, /^https:\/\//);
  assert.match(ledger.base, /^[0-9a-f]{40}$/);
});

test("the latest base row is the sync point", () => {
  const ledger = parseLedger(
    [
      "# repo: https://example.test/upstream.git",
      "upstream_commit\tpr\tdecision\tnote",
      `${sha("a")}\t-\tbase\told base`,
      `${sha("b")}\t12\tskipped\thosted only`,
      `${sha("c")}\t-\tbase\tnew base`,
    ].join("\n"),
  );
  assert.equal(ledger.base, sha("c"));
  assert.equal(ledger.rows.length, 3);
});

test("a row with an unknown decision or short commit is refused", () => {
  const head = "# repo: https://example.test/u.git\n";
  assert.throws(() => parseLedger(`${head}${sha("a")}\t-\tmaybe\tx`), /bad row/);
  assert.throws(() => parseLedger(`${head}abc123\t-\tbase\tx`), /bad row/);
  assert.throws(() => parseLedger(`${sha("a")}\t-\tbase\tno repo line`), /repo/);
});

test("paths group into product areas", () => {
  assert.equal(areaOf("packages/db/prisma/migrations/20260101_x/migration.sql"), "migration");
  assert.equal(areaOf("apps/api/src/routes/mcp.ts"), "api");
  assert.equal(areaOf("packages/adapters/src/mcp/remote-mcp.ts"), "adapters");
  assert.equal(areaOf(".github/workflows/ci.yml"), "ci");
  assert.equal(areaOf("README.md"), "docs-root");
  assert.equal(areaOf("infra/compose/docker-compose.yml"), "infra");
});

test("conflicting and missing files are read from git apply output", () => {
  const output = [
    "error: patch failed: a.ts:10",
    "Applied patch to 'a.ts' with conflicts.",
    "Applied patch to 'b.ts' cleanly.",
    "error: c.ts: does not exist in index",
    "U a.ts",
  ].join("\n");
  assert.deepEqual(parseApply(output), ["a.ts", "c.ts"]);
});

test("cherry-pick -x trailers count as taken", () => {
  const log = `fix: x\n\n(cherry picked from commit ${sha("d")})\n\nother\n`;
  assert.deepEqual([...takenFromTrailers(log)], [sha("d")]);
});

test("bounded triage pins HEAD, isolates reports and rejects unrelated ranges", (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "triage-fixture-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const commit = (subject) => {
    git("commit", "--quiet", "--allow-empty", "-m", subject);
    return git("rev-parse", "HEAD");
  };
  git("init", "--quiet", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "test@example.test");
  git("config", "commit.gpgsign", "false");
  const base = commit("base");
  const from = commit("older release");
  writeFileSync(path.join(cwd, "note"), "new");
  git("add", "note");
  const fix = commit("resume (#123)");
  git("update-ref", "refs/upstream/tags/v1.1", fix);
  const to = commit("unreleased");
  git("update-ref", "refs/upstream/main", to);
  git("switch", "--quiet", "-c", "product", base);
  const head = commit("adapt resume\n\nUpstream-adapted: " + fix);
  mkdirSync(path.dirname(path.join(cwd, LEDGER)), { recursive: true });
  writeFileSync(
    path.join(cwd, LEDGER),
    "# repo: https://example.test/source.git\n" +
      base +
      "\t-\tbase\tinitial\n" +
      fix +
      "\t123\tdeferred\told\n",
  );
  git("add", LEDGER);
  const index = git("write-tree");
  const run = (start, end) =>
    spawnSync(
      process.execPath,
      [path.resolve("scripts/upstream/triage.mjs"), "--no-fetch", "--from", start, "--to", end],
      { cwd, encoding: "utf8" },
    );
  const report = (start, end) => {
    const result = run(start, end);
    assert.equal(result.status, 0, result.stderr);
    return path.join(cwd, result.stdout.trim().split("\n").at(-1));
  };
  const file = report(from, to);
  assert.ok(file.includes(head.slice(0, 9)));
  const rows = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t").slice(0, 4));
  assert.deepEqual(rows, [
    ["v1.1", fix, "123", "adapted"],
    ["unreleased", to, "-", "empty"],
  ]);
  assert.notEqual(report(base, to), file);
  assert.notEqual(report(from, fix), file);
  const earlier = readFileSync(report(base, from), "utf8");
  assert.ok(earlier.includes("v1.1\t" + from));
  // Publishing a tag or editing the ledger changes the result without moving any revision.
  const original = readFileSync(file, "utf8");
  git("update-ref", "refs/upstream/tags/v1.2", to);
  const released = report(from, to);
  assert.notEqual(released, file);
  assert.equal(readFileSync(file, "utf8"), original);
  const tagged = readFileSync(released, "utf8");
  assert.ok(tagged.includes("v1.2\t" + to));
  appendFileSync(path.join(cwd, LEDGER), to + "\t-\tskipped\tno product change\n");
  const revised = report(from, to);
  assert.notEqual(revised, released);
  assert.equal(readFileSync(released, "utf8"), tagged);
  assert.ok(readFileSync(revised, "utf8").includes(to + "\t-\tskipped\t"));
  assert.equal(report(from, to), revised);
  assert.notEqual(run(head, to).status, 0);
  assert.notEqual(run(to, from).status, 0);
  assert.equal(git("write-tree"), index);
  assert.equal(git("rev-parse", "HEAD"), head);
});
