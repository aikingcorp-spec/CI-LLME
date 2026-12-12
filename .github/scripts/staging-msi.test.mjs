import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  assertProductionDistribution,
  planStagingDesktop,
  runInstallerSmoke,
} from "./staging-desktop-verify.mjs";

test("rejects a blank production identity pin before packaging", () => {
  for (const pin of [undefined, "", "  \n"]) {
    assert.throws(
      () => assertProductionDistribution({ RAKAZO_IDENTITY_PIN: pin }),
      /RAKAZO_IDENTITY_PIN/,
    );
  }
});

test("requires an x64 MSI plus EXE for staging and production Windows artifacts", async () => {
  const { build } = JSON.parse(
    await readFile(new URL("../../apps/desktop/package.json", import.meta.url), "utf8"),
  );
  for (const channel of ["staging", "production"]) {
    const plan = planStagingDesktop(build, "windows-2025", channel);
    assert.deepEqual(plan.extensions, [".exe", ".msi"]);
    assert.deepEqual(plan.args.slice(0, 4), ["--win", "nsis", "msi", "--x64"]);
  }
});

test("runs each Windows installer with an independent profile and log", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "vnbot-msi-smoke-test-"));
  const profile = path.join(root, "vnbot-desktop-smoke");
  const log = path.join(root, "smoke.log");
  try {
    await writeFile(path.join(root, "VNBot.exe"), "");
    const launches = [];
    const launch = async (plan) => {
      launches.push(plan);
      return {
        code: 0,
        stdout: [
          "RAKAZO_DESKTOP_SMOKE ready postgres=up api=up worker=up web=http://127.0.0.1:49152",
          "RAKAZO_DESKTOP_SMOKE ok http://127.0.0.1:49152",
        ].join("\n"),
        stderr: "",
      };
    };
    const options = { runner: "windows-2025", outDir: root, profile, log, requireMsi: true };
    await assert.rejects(runInstallerSmoke(options, launch), /Expected one .msi installer/);
    await rm(profile, { recursive: true });
    launches.length = 0;

    await writeFile(path.join(root, "VNBot.msi"), "");
    await runInstallerSmoke(options, launch);
    assert.deepEqual(
      launches.map(({ kind }) => kind),
      ["nsis", "msi"],
    );
    assert.notEqual(launches[0].profile, launches[1].profile);
    assert.deepEqual(
      launches.map((plan) => plan.channel),
      ["staging", "staging"],
    );
    launches.length = 0;
    await runInstallerSmoke(
      { ...options, channel: "production", profile: `${profile}-stable` },
      launch,
    );
    assert.deepEqual(
      launches.map((plan) => plan.channel),
      ["production", "production"],
    );
    assert.match(await readFile(path.join(root, "msi", "smoke.log"), "utf8"), /SMOKE ok/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
