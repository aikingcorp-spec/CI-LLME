import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { areaOf, LEDGER, parseApply, parseLedger, takenFromTrailers } from "./triage.mjs";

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
