import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const helper = "packages/contracts/src/billing/commerce-config.server.ts";
const buildScripts = new Set(["apps/www/landing-v2/catalog.mjs"]);
const env = String.raw`\bprocess\s*(?:\.\s*env|\[\s*["']env["']\s*\])`;
const readDemo = new RegExp(
  String.raw`${env}\s*(?:\.\s*COMMERCE_DEMO\b|\[\s*["']COMMERCE_DEMO["']\s*\])|\{[^{}]*\bCOMMERCE_DEMO\b[^{}]*\}\s*=\s*${env}\b`,
  "m",
);

test("runtime code reads COMMERCE_DEMO only through the commerce configuration helper", () => {
  const files = execFileSync(
    "git",
    ["grep", "--untracked", "-lzF", "COMMERCE_DEMO", "--", "apps", "packages", "infra", "scripts"],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => /\.(?:[cm]?[jt]sx?|astro)$/.test(file));
  assert.ok(
    readDemo.test(readFileSync(new URL(helper, root), "utf8")),
    `Missing read in ${helper}`,
  );
  const duplicates = files.filter(
    (file) =>
      file !== helper &&
      file !== "scripts/checks/commerce-demo-single-source.test.mjs" &&
      !buildScripts.has(file) &&
      readDemo.test(readFileSync(new URL(file, root), "utf8")),
  );
  assert.deepEqual(duplicates.sort(), [], `Use ${helper} for runtime checks.`);
});
