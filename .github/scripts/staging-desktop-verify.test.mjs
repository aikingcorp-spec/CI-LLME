import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertProductionDistribution,
  assertSmokeProfile,
  copyLogFiles,
  linuxCommand,
  macAppBinary,
  macMountPoint,
  packagedSmokePlan,
  planStagingDesktop,
  prepareCurrentPrefix,
  prepareLegacyPrefix,
  repoRoot,
  runInstallerSmoke,
  SMOKE_TIMEOUT_MS,
  smokeLaunches,
  smokeProcessEnv,
  stagingBuilderConfig,
  verifyInstallers,
  windowsInstallCommand,
  windowsInstalledExe,
  windowsUninstallCommand,
  withReadOnlyWindowsResources,
} from "./staging-desktop-verify.mjs";

const pkg = JSON.parse(await readFile(path.join(repoRoot, "apps/desktop/package.json"), "utf8"));

test("Windows smoke denies an explicit child write grant and restores it afterward", {
  skip: process.platform !== "win32",
}, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "vnbot-smoke-acl-test-"));
  try {
    const native = path.join(root, "resources", "native");
    const store = path.join(native, "node_modules", ".pnpm");
    await mkdir(store, { recursive: true });
    const asset = path.join(store, "asset.js");
    await writeFile(asset, "fixture");
    const sid = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value",
      ],
      { encoding: "utf8" },
    );
    assert.equal(sid.status, 0, sid.stderr);
    const grant = spawnSync("icacls.exe", [store, "/grant", `*${sid.stdout.trim()}:(M)`], {
      encoding: "utf8",
    });
    assert.equal(grant.status, 0, grant.stderr);

    let launches = 0;
    const child = path.join(store, "created-by-smoke");
    const launch = async () => {
      launches += 1;
      await assert.rejects(mkdir(child), (error) => ["EACCES", "EPERM"].includes(error.code));
      await assert.rejects(writeFile(asset, "changed"), (error) =>
        ["EACCES", "EPERM"].includes(error.code),
      );
      assert.equal(await readFile(asset, "utf8"), "fixture");
      return {
        code: 0,
        stderr: "",
        stdout:
          "RAKAZO_DESKTOP_SMOKE ready postgres=up api=up worker=up web=http://127.0.0.1:5500\nRAKAZO_DESKTOP_SMOKE ok http://127.0.0.1:5500\n",
      };
    };
    const result = await withReadOnlyWindowsResources(native, () =>
      smokeLaunches({ kind: "nsis", channel: "staging" }, launch),
    );
    assert.equal(result.code, 0, result.stderr);
    assert.equal(launches, 2);
    await mkdir(child);
    await writeFile(asset, "restored");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("preview packages and launch paths are isolated from stable VNBot", async () => {
  const original = structuredClone(pkg.build);
  const preview = stagingBuilderConfig(pkg.build);
  assert.equal(preview.appId, "run.vnbot.desktop.preview");
  assert.equal(preview.productName, "VNBot Preview");
  assert.equal(preview.extraMetadata.productName, preview.productName);
  assert.equal(preview.extraMetadata.name, "vnbot-preview");
  assert.equal(preview.linux.executableName, "vnbot-preview");
  assert.equal(preview.linux.desktop.entry.Name, preview.productName);
  assert.equal(preview.linux.desktop.entry.StartupWMClass, preview.productName);
  assert.equal(preview.publish, null);
  assert.equal(preview.msi.upgradeCode, "1965D4B2-0EF1-54BB-A476-CEE8E8657A12");
  assert.deepEqual(preview.extraResources, original.extraResources);
  assert.deepEqual(pkg.build, original);
  assert.deepEqual(
    JSON.parse(
      await readFile(path.join(repoRoot, "apps/desktop/electron-builder.staging.json"), "utf8"),
    ),
    preview,
  );
  const exe = windowsInstalledExe("C:\\Local");
  assert.equal(exe, "C:\\Local\\Programs\\vnbot-preview\\VNBot Preview.exe");
  assert.match(
    windowsUninstallCommand(path.win32.dirname(exe)).args.at(-1),
    /Uninstall VNBot Preview.exe/,
  );
  assert.equal(
    macAppBinary("/Volumes/Image"),
    "/Volumes/Image/VNBot Preview.app/Contents/MacOS/VNBot Preview",
  );
  assert.throws(() => planStagingDesktop(pkg.build, "windows-2025", "typo"), /channel/);
});

test("Windows installers and all previews relaunch once after a successful start", async () => {
  const ready = {
    stdout:
      "RAKAZO_DESKTOP_SMOKE ready postgres=up api=up worker=up web=http://127.0.0.1:43123\nRAKAZO_DESKTOP_SMOKE ok http://127.0.0.1:43123\n",
    stderr: "",
    code: 0,
  };
  const failed = { stdout: "fail", stderr: "startup failed", code: 17 };
  for (const kind of ["nsis", "msi", "appimage", "dmg"]) {
    for (const channel of ["staging", "production"]) {
      const plan = { kind, channel };
      const count = channel === "production" && ["appimage", "dmg"].includes(kind) ? 1 : 2;
      const run = async (outcomes) => {
        let launches = 0;
        const result = await smokeLaunches(plan, async () => outcomes[launches++]);
        assert.equal(launches, outcomes.length);
        return result;
      };
      assert.equal((await run(Array(count).fill(ready))).code, 0);
      assert.equal(await run([failed]), failed);
      if (count === 2) {
        const result = await run([ready, failed]);
        assert.equal(result.code, 17);
        assert.equal(result.stdout, failed.stdout);
        assert.match(result.stderr, /relaunched/);
        assert.match(result.stderr, /startup failed/);
      }
    }
  }
});

test("plans unsigned installers from the desktop package targets", () => {
  const linux = planStagingDesktop(pkg.build, "ubuntu-24.04");
  assert.deepEqual(linux.extensions, [".AppImage", ".deb"]);
  assert.deepEqual(linux.args, [
    "--linux",
    "--x64",
    "--publish",
    "never",
    "--config",
    "electron-builder.staging.json",
  ]);

  const windows = planStagingDesktop(pkg.build, "windows-2025");
  assert.deepEqual(windows.extensions, [".exe", ".msi"]);
  assert.equal(windows.args[windows.args.indexOf("--win") + 1], "nsis");
  assert.ok(windows.args.includes("--win"));
  assert.ok(windows.args.includes("--x64"));
  assert.equal(windows.args[windows.args.indexOf("--publish") + 1], "never");
  assert.ok(windows.args.includes("electron-builder.staging.json"));

  // One universal app; the Intel runner smokes the same download.
  const intel = planStagingDesktop(pkg.build, "macos-26-intel");
  const arm = planStagingDesktop(pkg.build, "macos-26");
  assert.deepEqual(arm.extensions, [".dmg", ".zip"]);
  assert.deepEqual(intel.args, arm.args);
  assert.ok(arm.args.includes("--universal"));
  assert.equal(arm.arch, "universal");
  assert.ok(arm.args.includes("-c.mac.notarize=false"));
  assert.ok(arm.args.includes("-c.mac.identity=null"));
  assert.ok(!arm.args.includes("-c.forceCodeSigning=true"));
  assert.throws(() => planStagingDesktop(pkg.build, "macos-13"), /Unsupported staging runner/);
});

test("checksums the expected installers and rejects an update feed", async () => {
  const out = await mkdtemp(path.join(tmpdir(), "staging-desktop-artifacts-"));
  try {
    await writeFile(path.join(out, "VNBot.AppImage"), "appimage");
    await writeFile(path.join(out, "VNBot.deb"), "deb");
    const checksums = path.join(out, "SHA256SUMS");
    const body = await verifyInstallers({
      outDir: out,
      extensions: [".AppImage", ".deb"],
      checksumPath: checksums,
    });
    assert.match(body, /^[a-f0-9]{64} {2}VNBot\.AppImage$/m);
    assert.match(body, /^[a-f0-9]{64} {2}VNBot\.deb$/m);
    assert.equal(await readFile(checksums, "utf8"), body);
    await assert.rejects(
      verifyInstallers({ outDir: out, extensions: [".dmg"], checksumPath: checksums }),
      /Expected one \.dmg installer/,
    );

    await writeFile(path.join(out, "VNBot.AppImage.blockmap"), "delta");
    const withBlockmap = await verifyInstallers({
      outDir: out,
      extensions: [".AppImage", ".deb"],
      checksumPath: checksums,
    });
    assert.equal(withBlockmap.includes("blockmap"), false);

    await writeFile(path.join(out, "latest-linux.yml"), "version: 0.4.0\n");
    await assert.rejects(
      verifyInstallers({ outDir: out, extensions: [".AppImage", ".deb"], checksumPath: checksums }),
      /Update feed files are present/,
    );
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("rejects a feed embedded in the unpacked app", async () => {
  const out = await mkdtemp(path.join(tmpdir(), "staging-desktop-unpacked-"));
  try {
    await writeFile(path.join(out, "VNBot.AppImage"), "appimage");
    await writeFile(path.join(out, "VNBot.deb"), "deb");
    const resources = path.join(out, "linux-unpacked", "resources");
    await mkdir(resources, { recursive: true });
    await writeFile(path.join(resources, "app-update.yml"), "provider: generic\n");
    await assert.rejects(
      verifyInstallers({
        outDir: out,
        extensions: [".AppImage", ".deb"],
        checksumPath: path.join(out, "SHA256SUMS"),
      }),
      /app-update\.yml/,
    );
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

async function writePostgres(layout) {
  await mkdir(layout.binDir, { recursive: true });
  await mkdir(layout.libDir, { recursive: true });
  await mkdir(layout.shareDir, { recursive: true });
  await writeFile(path.join(layout.binDir, "postgres"), "postgres-bin");
  await writeFile(path.join(layout.libDir, "libpq.so"), "lib");
  await writeFile(path.join(layout.shareDir, "postgres.bki"), "bki");
}

test("copies a Debian prefix without links that leave it and stages a legacy prefix inside the bundle root", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "staging-desktop-pg-"));
  try {
    await writePostgres({
      binDir: path.join(root, "lib", "postgresql", "18", "bin"),
      libDir: path.join(root, "lib", "postgresql", "18", "lib"),
      shareDir: path.join(root, "share", "postgresql", "18"),
    });
    await writePostgres({
      binDir: path.join(root, "lib", "postgresql", "16", "bin"),
      libDir: path.join(root, "lib", "postgresql", "16", "lib"),
      shareDir: path.join(root, "share", "postgresql", "16"),
    });
    const currentDest = path.join(root, "current");
    const legacyDest = path.join(root, "legacy");
    await symlink(
      "/nonexistent/dicts/en_us.dict",
      path.join(root, "share", "postgresql", "18", "en_us.dict"),
    );
    const current = await prepareCurrentPrefix({
      root,
      major: 18,
      dest: currentDest,
      platform: "linux",
    });
    assert.equal(current, path.resolve(currentDest));
    assert.equal(
      await readFile(path.join(current, "share", "postgresql", "18", "postgres.bki"), "utf8"),
      "bki",
    );
    await assert.rejects(access(path.join(current, "share", "postgresql", "18", "en_us.dict")));
    const legacy = await prepareLegacyPrefix({
      root,
      major: 16,
      dest: legacyDest,
      platform: "linux",
    });
    assert.equal(
      await readFile(path.join(legacy, "share", "postgresql", "postgres.bki"), "utf8"),
      "bki",
    );
    assert.equal(await readFile(path.join(legacy, "bin", "postgres"), "utf8"), "postgres-bin");
    assert.equal(await readFile(path.join(legacy, "lib", "postgresql", "libpq.so"), "utf8"), "lib");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("stages a Homebrew prefix so postgres.bki sits at the share root", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "staging-desktop-brew-"));
  try {
    const dest = path.join(root, "staged");
    await writePostgres({
      binDir: path.join(root, "bin"),
      libDir: path.join(root, "lib"),
      shareDir: path.join(root, "share", "postgresql"),
    });
    await writeFile(path.join(root, "lib", "libpq.dylib"), "dylib");
    const prefix = await prepareCurrentPrefix({
      root,
      major: 18,
      dest,
      platform: "darwin",
    });
    assert.equal(prefix, path.resolve(dest));
    assert.equal(await readFile(path.join(prefix, "share", "postgres.bki"), "utf8"), "bki");
    const legacy = await prepareLegacyPrefix({
      root,
      major: 18,
      dest: path.join(root, "legacy"),
      platform: "darwin",
    });
    assert.equal(await readFile(path.join(legacy, "lib", "libpq.dylib"), "utf8"), "dylib");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("launches the packaged installer and strips runtime identity, web, and mail overrides", async () => {
  assert.equal(SMOKE_TIMEOUT_MS, 180_000);
  const profile = await mkdtemp(path.join(tmpdir(), "vnbot-desktop-smoke-"));
  const out = await mkdtemp(path.join(tmpdir(), "staging-desktop-smoke-"));
  const log = path.join(out, "smoke.log");
  try {
    await writeFile(path.join(out, "VNBot.AppImage"), "not-a-real-image");
    await assert.rejects(
      packagedSmokePlan({ runner: "ubuntu-24.04", outDir: out, profile: out }),
      /vnbot-desktop-smoke/,
    );
    const plan = await packagedSmokePlan({
      runner: "ubuntu-24.04",
      outDir: out,
      profile,
    });
    assert.equal(plan.kind, "appimage");
    assert.equal(plan.installer, path.join(out, "VNBot.AppImage"));
    assert.deepEqual(linuxCommand(plan.installer).args.slice(-2), [
      "--appimage-extract-and-run",
      "--no-sandbox",
    ]);
    const env = smokeProcessEnv(
      {
        PATH: "/usr/bin",
        RAKAZO_IDENTITY_PIN: '{"publicKey":"pin-public-material"}',
        RAKAZO_CLOUD_URL: "https://stage.example.test",
        RAKAZO_WEB_URL: "data:text/html,skipped",
        RAKAZO_FORCE_SETUP: "1",
        SMTP_URL: "smtp://secret",
        SIGNUP_ALLOWLIST: "person@example.test",
      },
      profile,
    );
    assert.equal(env.RAKAZO_DESKTOP_SMOKE, "1");
    assert.equal(env.RAKAZO_PERFORMANCE_USER_DATA, profile);
    assert.equal(env.RAKAZO_IDENTITY_PIN, undefined);
    assert.equal(env.RAKAZO_WEB_URL, undefined);
    assert.equal(env.RAKAZO_FORCE_SETUP, undefined);
    assert.equal(env.SMTP_URL, undefined);
    assert.equal(env.SIGNUP_ALLOWLIST, undefined);
    assert.equal(
      windowsInstalledExe("C:\\Users\\runner\\AppData\\Local", "production"),
      path.win32.join("C:\\Users\\runner\\AppData\\Local", "Programs", "VNBot", "VNBot.exe"),
    );
    assert.match(windowsInstallCommand(plan.installer).args.at(-1) ?? "", /ArgumentList '\/S'/);
    assert.equal(
      macAppBinary("/Volumes/VNBot", "production"),
      "/Volumes/VNBot/VNBot.app/Contents/MacOS/VNBot",
    );
    assert.equal(
      macMountPoint("<key>mount-point</key><string>/Volumes/VNBot</string>"),
      "/Volumes/VNBot",
    );
    assert.throws(() => assertSmokeProfile("/home/person/.config/VNBot"), /vnbot-desktop-smoke/);

    const ready = `RAKAZO_DESKTOP_SMOKE ready postgres=up api=up worker=up web=http://127.0.0.1:43123\nRAKAZO_DESKTOP_SMOKE ok http://127.0.0.1:43123\n`;
    await assert.rejects(
      runInstallerSmoke({ runner: "ubuntu-24.04", outDir: out, profile, log }, async () => ({
        stdout: "RAKAZO_DESKTOP_SMOKE ok http://127.0.0.1:43123\n",
        stderr: "",
        code: 0,
      })),
      /loopback postgres, api, worker, and web/,
    );
    await rmProfile(profile);
    await runInstallerSmoke({ runner: "ubuntu-24.04", outDir: out, profile, log }, async () => ({
      stdout: ready,
      stderr: "stage\n",
      code: 0,
    }));
    assert.match(
      await readFile(log, "utf8"),
      /RAKAZO_DESKTOP_SMOKE ok http:\/\/127\.0\.0\.1:43123/,
    );
    await writeFile(path.join(profile, "credentials.json"), '{"auth":"secret-value"}');
    await mkdir(path.join(profile, "native"), { recursive: true });
    await writeFile(path.join(profile, "native", "postgres.log"), "ready\n");
    const logs = path.join(out, "profile-logs");
    await copyLogFiles(profile, logs);
    assert.equal(await readFile(path.join(logs, "native", "postgres.log"), "utf8"), "ready\n");
    await assert.rejects(readFile(path.join(logs, "credentials.json"), "utf8"));
  } finally {
    await rm(out, { recursive: true, force: true });
    await rm(profile, { recursive: true, force: true });
  }
});

async function rmProfile(profile) {
  const { rm } = await import("node:fs/promises");
  await rm(profile, { recursive: true, force: true });
  await mkdir(profile, { recursive: true });
}

test("the workflow stays on staging branches and read-only contents", async () => {
  const workflow = await readFile(
    path.join(repoRoot, ".github/workflows/staging-desktop.yml"),
    "utf8",
  );
  const setup = await readFile(
    path.join(repoRoot, ".github/actions/setup-workspace/action.yml"),
    "utf8",
  );
  assert.match(workflow, /branches:\n\s+- "staging\/\*\*"/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s*pull_request:/m);
  assert.match(workflow, /permissions:\n\s+contents: read/);
  assert.doesNotMatch(workflow, /contents: write/);
  assert.doesNotMatch(workflow, /id-token:/);
  assert.doesNotMatch(workflow, /secrets\./);
  assert.doesNotMatch(workflow, /pack:linux/);
  assert.doesNotMatch(workflow, /RAKAZO_DESKTOP_RELEASE/);
  assert.doesNotMatch(workflow, /gh release/);
  for (const runner of ["ubuntu-24.04", "windows-2025", "macos-26-intel", "macos-26"]) {
    assert.match(workflow, new RegExp(runner));
  }
  assert.match(workflow, /uses: \.\/\.github\/actions\/setup-workspace/);
  assert.match(workflow, /electron: "true"/);
  assert.match(workflow, /pnpm db:generate/);
  assert.match(workflow, /pnpm --filter @rakazo\/desktop test/);
  assert.match(workflow, /pnpm --filter @rakazo\/api build/);
  assert.match(workflow, /pnpm --filter @rakazo\/worker build/);
  assert.match(workflow, /pnpm --filter @rakazo\/web build/);
  assert.match(workflow, /pnpm --filter @rakazo\/desktop build\n/);
  assert.match(workflow, /run build:native \\\n\s+--node /);
  assert.match(workflow, /plan --runner/);
  assert.match(workflow, /CSC_IDENTITY_AUTO_DISCOVERY: "false"/);
  assert.match(workflow, /node --test \.github\/scripts\/staging-desktop-verify\.test\.mjs/);
  assert.match(workflow, /require-public/);
  assert.match(workflow, /vars\.RAKAZO_IDENTITY_PIN/);
  assert.match(workflow, /vars\.RAKAZO_CLOUD_URL/);
  assert.doesNotMatch(workflow, /RAKAZO_WEB_URL/);
  assert.doesNotMatch(workflow, /RAKAZO_FORCE_SETUP/);
  const requireAt = workflow.indexOf("require-public");
  const buildAt = workflow.indexOf("pnpm --filter @rakazo/desktop build");
  const smokeAt = workflow.indexOf("Smoke the packaged app");
  const uploadAt = workflow.indexOf("Upload installers and checksums");
  const logsAt = workflow.indexOf("Upload smoke diagnostics");
  assert.match(
    workflow.slice(smokeAt, logsAt),
    /--profile "\$\{\{ runner\.temp \}\}\/vnbot-desktop-smoke"/,
  );
  assert.ok(requireAt > 0 && requireAt < buildAt);
  // Installers upload before the smoke so a tester gets every build; diagnostics upload last.
  assert.ok(uploadAt > buildAt && uploadAt < smokeAt && smokeAt < logsAt);
  assert.match(workflow.slice(logsAt), /if: always\(\)/);
  assert.match(setup, /node-version: 24/);
  assert.match(setup, /pnpm install --frozen-lockfile/);
});

test("require-public accepts a staging pin without printing key material", () => {
  const script = fileURLToPath(new URL("./staging-desktop-verify.mjs", import.meta.url));
  const pin = {
    issuer: "https://stage.example.test",
    audience: "vnbot-native",
    publicKey: "pin-public-material",
    centralAuthUrl: "https://stage.example.test/api/auth",
    centralOrigin: "https://stage.example.test",
  };
  const accepted = spawnSync(process.execPath, [script, "require-public"], {
    env: {
      ...process.env,
      RAKAZO_IDENTITY_PIN: JSON.stringify(pin),
      RAKAZO_CLOUD_URL: pin.centralOrigin,
    },
    encoding: "utf8",
  });
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.stdout, /^public-pin=accepted\nportal=https:\/\/stage\.example\.test\n/m);
  assert.doesNotMatch(`${accepted.stdout}${accepted.stderr}`, /pin-public-material/);
  const missing = spawnSync(process.execPath, [script, "require-public"], {
    env: { ...process.env, RAKAZO_IDENTITY_PIN: "", RAKAZO_CLOUD_URL: "" },
    encoding: "utf8",
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /RAKAZO_IDENTITY_PIN/);
  assert.doesNotMatch(missing.stderr, /pin-public-material/);
});

test("plans a production package with the update feed and the production pin only", async () => {
  const build = {
    publish: [{ provider: "generic" }],
    win: { target: [{ target: "nsis", arch: "x64" }] },
  };
  const plan = planStagingDesktop(build, "windows-2025", "production");
  assert.ok(!plan.args.includes("--config"));
  assert.ok(planStagingDesktop(build, "windows-2025").args.includes("--config"));
  const { generateKeyPairSync } = await import("node:crypto");
  const { publicKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const pin = (origin) =>
    JSON.stringify({
      issuer: origin,
      audience: "vnbot-desktop",
      publicKey,
      centralAuthUrl: `${origin}/api/auth`,
      centralOrigin: origin,
    });
  assert.equal(
    assertProductionDistribution({ RAKAZO_IDENTITY_PIN: pin("https://app.vnbot.run") })
      .portalOrigin,
    "https://app.vnbot.run",
  );
  assert.throws(() =>
    assertProductionDistribution({ RAKAZO_IDENTITY_PIN: pin("https://staging.example.test") }),
  );
});
