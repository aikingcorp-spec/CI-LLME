import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const require = createRequire(new URL("apps/desktop/package.json", root));
const { parse } = require("yaml");
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("staging and stable release assemble native resources before packaging every desktop target", () => {
  for (const [channel, job] of [
    ["staging", "package"],
    ["release", "build"],
  ]) {
    const workflow = parse(read(`.github/workflows/${channel}-desktop.yml`));
    const steps = workflow.jobs[job].steps;
    const nativeIndex = steps.findIndex((step) =>
      /^\s*pnpm --filter @rakazo\/desktop run build:native\b/m.test(step.run ?? ""),
    );
    const packages = steps
      .map((step, index) => (/\bexec electron-builder\b/.test(step.run ?? "") ? index : -1))
      .filter((index) => index >= 0);
    assert.ok(nativeIndex >= 0, `${channel} needs build:native`);
    assert.equal(steps[nativeIndex].if, undefined, `${channel} must build native on every runner`);
    assert.equal(steps[nativeIndex]["continue-on-error"], undefined);
    assert.ok(packages.length > 0, `${channel} needs an Electron packaging step`);
    assert.ok(
      packages.every((index) => index > nativeIndex),
      `${channel} packages too early`,
    );
  }
});

test("stable release requires and uploads the configured MSI and Debian targets", () => {
  const { build } = JSON.parse(read("apps/desktop/package.json"));
  const { jobs } = parse(read(".github/workflows/release-desktop.yml"));
  const upload = jobs.build.steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
  const verify = jobs.publish.steps.find(
    (step) => step.name === "Verify the complete stable update feed",
  );
  for (const [os, extension] of [
    ["win", "msi"],
    ["linux", "deb"],
  ]) {
    assert.ok(build[os].target.some(({ target }) => target === extension));
    assert.ok(upload.with.path.split("\n").includes(`apps/desktop/out/*.${extension}`));
    assert.ok(verify.run.includes(`compgen -G 'release-artifacts/*.${extension}'`));
  }
});
