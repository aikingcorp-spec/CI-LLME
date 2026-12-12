import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { createPostgresProcess } from "../../apps/desktop/src/main/native-process.ts";
import { acceptSmokeOutput } from "../../apps/desktop/src/main/native-smoke.ts";
import { postgresReady } from "../../apps/desktop/src/main/postgres-ready.ts";
import {
  smokeProcessEnv,
  windowsInstallCommand,
  windowsInstalledExe,
} from "./staging-desktop-verify.mjs";

const run = promisify(execFile);
const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const { Client } = require("pg");
const publishedSha = "dc66fac3e26d0ca5be9de3731143b260851fea97c0a076f49896fa73da1324b7";
const [oldInstaller, newInstaller, checksumFile, scenario] = process.argv.slice(2);
const { LOCALAPPDATA: localAppData, RUNNER_TEMP: runnerTemp } = process.env;
assert(process.platform === "win32" && runnerTemp && localAppData);
assert(oldInstaller && newInstaller && checksumFile);
assert(scenario === "retained-data" || scenario === "recovery");

async function verifyInstaller(file, expected) {
  assert.match(expected, /^[a-f0-9]{64}$/);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  assert.equal(hash.digest("hex"), expected, `Checksum for ${path.basename(file)}`);
}

async function install(installer, version) {
  const { command, args } = windowsInstallCommand(installer);
  await run(command, args, { timeout: 180_000, windowsHide: true });
  const app = windowsInstalledExe(localAppData, "production");
  const versionProbe = await run(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `[System.Diagnostics.FileVersionInfo]::GetVersionInfo('${app.replaceAll("'", "''")}').ProductVersion`,
    ],
    { timeout: 30_000, windowsHide: true },
  );
  assert(
    versionProbe.stdout.trim() === version || versionProbe.stdout.trim() === `${version}.0`,
    `Expected the installer to replace the executable with ${version}`,
  );
  console.log(`VNBot ${version} installed at the expected location.`);
  return app;
}

async function open(app, profile, timeout) {
  const launched = await run(app, [], {
    env: smokeProcessEnv(process.env, profile),
    timeout,
    windowsHide: true,
  });
  assert(acceptSmokeOutput(launched.stdout, 0).ok, "VNBot should start PostgreSQL, API and worker");
}

async function openOldVersion(app, profile) {
  try {
    await open(app, profile, 60_000);
    console.log("VNBot 0.6.0 completed startup.");
    return true;
  } catch (error) {
    const log = await readFile(path.join(profile, "desktop-smoke.log"), "utf8");
    if (!log.includes("service=postgres") || log.includes("service=migrate")) throw error;
    const pgLog = await readFile(path.join(profile, "native-pg_ctl.exe-start.log"), "utf8");
    const diagnosis = /Access is denied\./i.test(pgLog)
      ? "Access is denied."
      : "no access-denied message";
    console.log(`VNBot 0.6.0 stopped during PostgreSQL startup (${diagnosis}).`);
    return false;
  }
}

async function freePort() {
  const listener = createServer();
  try {
    await new Promise((resolve, reject) => {
      listener.once("error", reject);
      listener.listen(0, "127.0.0.1", resolve);
    });
    return listener.address().port;
  } finally {
    await new Promise((resolve) => listener.close(resolve));
  }
}

async function withProfileDatabase(profile, query, { migrate = false } = {}) {
  const root = path.join(profile, "native-040");
  const dataDir = path.join(root, "data");
  const { owner, runtime } = JSON.parse(
    await readFile(path.join(root, "credentials.json"), "utf8"),
  );
  assert(
    typeof owner === "string" && owner.length > 0,
    "The app created a database owner credential",
  );
  const port = await freePort();
  const bundle = path.join(
    path.dirname(windowsInstalledExe(localAppData, "production")),
    "resources",
    "native",
  );
  const pg = path.join(bundle, "pg");
  const bin = path.join(pg, "bin");
  const lib = path.join(pg, "lib");
  const env = {
    SystemRoot: process.env.SystemRoot,
    ComSpec: process.env.ComSpec,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    USERPROFILE: root,
    Path: [bin, lib, process.env.Path].filter(Boolean).join(";"),
  };
  const server = createPostgresProcess({
    bin,
    dataDir,
    cwd: root,
    env,
    startupTimeoutMs: 25_000,
    options: [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-c",
      "unix_socket_directories=",
      "-c",
      `dynamic_library_path=${lib}`,
    ],
    ready: async (signal) => assert(await postgresReady(port, signal), "Profile database is ready"),
  });
  const client = new Client({
    host: "127.0.0.1",
    port,
    user: "postgres",
    password: owner,
    database: "postgres",
    connectionTimeoutMillis: 10_000,
  });
  try {
    await server.start(new AbortController().signal);
    if (migrate) {
      assert(
        typeof runtime === "string" && runtime.length > 0,
        "The app created a runtime credential",
      );
      await run(
        path.join(bundle, "node.exe"),
        [path.join(bundle, "apps", "api", "dist", "cli", "migrate-database.js")],
        {
          cwd: bundle,
          env: {
            ...env,
            NODE_ENV: "production",
            RAKAZO_LOAD_ROOT_ENV: "false",
            RAKAZO_DB_PACKAGE_DIR: path.join(bundle, "packages", "db"),
            DATABASE_URL: `postgresql://rakazo_app:${runtime}@127.0.0.1:${port}/postgres`,
            DATABASE_MIGRATION_URL: `postgresql://postgres:${owner}@127.0.0.1:${port}/postgres`,
          },
          timeout: 90_000,
          windowsHide: true,
        },
      );
      console.log("Applied the migrations shipped with 0.6.0 to its original profile.");
    }
    await client.connect();
    await query(client);
  } finally {
    try {
      await client.end();
    } finally {
      await server.stop();
    }
  }
}

async function deviceId(profile) {
  const identity = JSON.parse(await readFile(path.join(profile, "native-device.json"), "utf8"));
  assert(
    typeof identity.deviceId === "string" && identity.deviceId.length > 0,
    "The app created the profile device identity",
  );
  return identity.deviceId;
}

const profile = await mkdtemp(path.join(runnerTemp, "vnbot-desktop-smoke-upgrade-"));
try {
  await verifyInstaller(oldInstaller, publishedSha);
  const checksumLine = (await readFile(checksumFile, "utf8"))
    .split(/\r?\n/)
    .find((line) => line.trimEnd().endsWith(`  ${path.basename(newInstaller)}`));
  assert(checksumLine, "The release artifact lists a checksum for the 0.6.1 installer");
  await verifyInstaller(newInstaller, checksumLine.slice(0, 64));
  const oldApp = await install(oldInstaller, "0.6.0");
  const oldOpened = await openOldVersion(oldApp, profile);
  const previousId = await deviceId(profile);
  const marker = randomUUID();
  if (scenario === "retained-data") {
    await withProfileDatabase(
      profile,
      async (client) => {
        await client.query("create schema vnbot_upgrade_smoke");
        await client.query("create table vnbot_upgrade_smoke.markers (marker text primary key)");
        await client.query("insert into vnbot_upgrade_smoke.markers values ($1)", [marker]);
      },
      { migrate: !oldOpened },
    );
    console.log("Inserted a test row in the original 0.6.0 PostgreSQL profile.");
  }
  const newApp = await install(newInstaller, "0.6.1");
  await open(newApp, profile, 200_000);
  assert((await deviceId(profile)) === previousId, "The original profile device ID survived");
  if (scenario === "retained-data") {
    await withProfileDatabase(profile, async (client) => {
      const result = await client.query("select marker from vnbot_upgrade_smoke.markers");
      assert(
        result.rowCount === 1 && result.rows[0]?.marker === marker,
        "The original database marker survived",
      );
    });
    console.log("Upgrade preserved the profile device ID and the pre-existing PostgreSQL row.");
  } else if (oldOpened) {
    console.log(
      "The 0.6.0 startup failure did not reproduce. Normal upgrade preserved device identity.",
    );
  } else {
    console.log(
      "VNBot 0.6.1 restored startup on the failed 0.6.0 profile and preserved the device ID.",
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  try {
    const log = await readFile(path.join(profile, "desktop-smoke.log"), "utf8");
    for (const line of log.split(/\r?\n/)) {
      if (
        /^RAKAZO_DESKTOP_SMOKE (?:stage|service|duration|fail|reason)=?[a-z -]+[0-9 ]*$/i.test(line)
      ) {
        console.error(line);
      }
    }
  } catch {}
  try {
    const postgresLog = await readFile(
      path.join(profile, "native-040", "postgres-server.log"),
      "utf8",
    );
    for (const line of postgresLog.split(/\r?\n/)) {
      if (
        /database system is (?:ready|shut down)|starting PostgreSQL|received .*shutdown request|terminating any other active server processes/i.test(
          line,
        )
      ) {
        console.error(line);
      }
    }
  } catch {}
  process.exitCode = 1;
}
