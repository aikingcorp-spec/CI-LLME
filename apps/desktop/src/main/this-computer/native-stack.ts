import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  access,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { managedLoopbackHost } from "@rakazo/adapters/host-computer-server";
import type {
  IdentityExchangeConfig,
  NativeIssuerPin,
} from "@rakazo/auth/identity-exchange-config";
import {
  parseIdentityExchangeConfig,
  parseNativeIssuerPin,
} from "@rakazo/auth/identity-exchange-config";
import { createRemoteDeviceKey } from "@rakazo/auth/remote-device-key";
import type { DesktopLocalStackState } from "@rakazo/contracts";
import {
  nativeBundleFiles as contractBundleFiles,
  nativeBundleManifest as contractBundleManifest,
  isNativePostgresVersion,
} from "../../../scripts/native-bundle-contract.mjs";
import type { BootStage, MigrationFailureInfo } from "../diagnostic-report.js";
import { BOOT_STAGES, bootSystemCode, extractMigrationFailure } from "../diagnostic-report.js";
import { t } from "../i18n.js";
import { planLegacyUpgrade, readLegacyUpgradeReceipt } from "../legacy-upgrade.js";
import { desktopMcpEnv } from "../mcp-stdio-defaults.js";
import {
  CURRENT_NATIVE_DIRECTORY,
  CURRENT_NATIVE_LAYOUT_ID,
  CURRENT_NATIVE_POSTGRES_MAJOR,
  LEGACY_PROFILE_MARKERS,
  NATIVE_POSTGRES_MAJOR,
} from "../native-postgres-layout.js";
import { createNativeProcess, createPostgresProcess } from "../native-process.js";
import type { NativeRuntimeService } from "../native-runtime.js";
import { NativeRuntime } from "../native-runtime.js";
import { smokeLog } from "../native-smoke.js";
import { nativeWeb } from "../native-web.js";
import { postgresReady } from "../postgres-ready.js";
import { readPrivateFile, writePrivateFile } from "../setup/setup-store.js";
import { prepareWindowsNativeBundle } from "../windows-links.js";
import { allocateLoopbackPort, portFreeOnLoopback } from "./local-stack.js";
import { childEnvironment, nativeEnvironment } from "./native-environment.js";
import { readNativeActiveRuns, workerHeartbeatIsFresh } from "./native-health.js";
import { startManagedSupervisor } from "./native-supervisor.js";

export { nativeEnvironment } from "./native-environment.js";
export type { NativeSandboxEnv } from "./native-sandbox-provider.js";
export { detectNativeSandboxProvider } from "./native-sandbox-provider.js";

const LEGACY_SECRET_KEYS = ["owner", "runtime", "auth", "encryption", "token", "screen"] as const;
const SECRET_KEYS = [...LEGACY_SECRET_KEYS, "supervisor"] as const;
const NODE_NAME = process.platform === "win32" ? "node.exe" : "node";

export type NativeSecrets = Record<(typeof SECRET_KEYS)[number], string>;

/**
 * Electron copies `build/native` to `resources/native`. electron-builder drops a
 * `node_modules` at the root of a copied folder, so the copy starts one level up.
 */
export const NATIVE_BUNDLE_RESOURCE = { from: "build", to: ".", filter: ["native/**/*"] };

export function nativeBundleFiles(platform: NodeJS.Platform = process.platform): string[] {
  return contractBundleFiles(platform);
}

/** The manifest `validateNativeBundle` accepts. Postgres major 18 is the only current target. */
export function nativeBundleManifest(input: { platform: NodeJS.Platform; arch: string }) {
  return contractBundleManifest(input);
}

/** Packaged installs never fall back to Docker. Development keeps Docker until a bundle exists. */
export function selectDesktopStack(input: {
  packaged: boolean;
  nativeBundlePresent: boolean;
}): "native" | "docker" {
  if (input.packaged) return "native";
  return input.nativeBundlePresent ? "native" : "docker";
}

export function nativeBundleDirectory(input: {
  packaged: boolean;
  resourcesPath: string;
  appPath: string;
}): string {
  return input.packaged
    ? path.join(input.resourcesPath, "native")
    : path.join(input.appPath, "build", "native");
}

/**
 * Credentials the API and worker may use to reach this machine's host computer.
 * A Docker gateway URL or an inherited process value is not a native connection.
 */
export function nativeHostComputerEnv(hostComputer: { url: string; token: string } | undefined): {
  SANDBOX_PROVIDER: "none";
  SANDBOX_HOST_URL: string;
  SANDBOX_HOST_TOKEN: string;
} {
  const managed = loopbackHostComputer(hostComputer);
  return {
    SANDBOX_PROVIDER: "none",
    SANDBOX_HOST_URL: managed?.url ?? "",
    SANDBOX_HOST_TOKEN: managed?.token ?? "",
  };
}

function loopbackHostComputer(
  hostComputer: { url: string; token: string } | undefined,
): { url: string; token: string } | undefined {
  return managedLoopbackHost(hostComputer);
}

async function exists(file: string) {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

/**
 * 4-lock guard that archives stopped 0.3.9 profile markers instead of shipping pg16:
 * (1) `native-040/` must not exist;
 * (2) markers in `LEGACY_PROFILE_MARKERS` must exist and none may be a symlink;
 * (3) `pg/data/postmaster.pid` must not exist;
 * (4) move only those existing markers into `legacy-039-archived-<ts>/` without touching other files.
 */
export async function archiveLegacy039Profile(
  profile: string,
  options?: { now?: () => number },
): Promise<{ archivedDir: string | null; moved: string[] }> {
  let profileInfo: Awaited<ReturnType<typeof lstat>>;
  try {
    profileInfo = await lstat(profile);
  } catch {
    return { archivedDir: null, moved: [] };
  }
  if (profileInfo.isSymbolicLink() || !profileInfo.isDirectory()) {
    return { archivedDir: null, moved: [] };
  }
  // Lock 1: never archive once native-040 already exists.
  if (await exists(path.join(profile, CURRENT_NATIVE_DIRECTORY))) {
    return { archivedDir: null, moved: [] };
  }

  // Lock 2: find existing 0.3.9 markers; refuse if any is a symlink or unreadable.
  const present: string[] = [];
  for (const name of LEGACY_PROFILE_MARKERS) {
    const candidate = path.join(profile, name);
    try {
      const info = await lstat(candidate);
      if (info.isSymbolicLink()) return { archivedDir: null, moved: [] };
      present.push(name);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      return { archivedDir: null, moved: [] };
    }
  }
  if (present.length === 0) return { archivedDir: null, moved: [] };

  // Lock 3: refuse while postmaster.pid exists, pg/data is unreadable/symlink, or PG_VERSION !== 16.
  if (present.includes("pg")) {
    const dataDir = path.join(profile, "pg", "data");
    try {
      const dataInfo = await lstat(dataDir);
      if (dataInfo.isSymbolicLink()) return { archivedDir: null, moved: [] };
      if (await exists(path.join(dataDir, "postmaster.pid"))) {
        return { archivedDir: null, moved: [] };
      }
      const versionInfo = await lstat(path.join(dataDir, "PG_VERSION"));
      if (versionInfo.isSymbolicLink() || !versionInfo.isFile()) {
        return { archivedDir: null, moved: [] };
      }
      const version = (await readFile(path.join(dataDir, "PG_VERSION"), "utf8")).trim();
      if (version !== NATIVE_POSTGRES_MAJOR) {
        return { archivedDir: null, moved: [] };
      }
    } catch {
      return { archivedDir: null, moved: [] };
    }
  }

  // Lock 4: move only the existing 0.3.9 markers into `legacy-039-archived-<ts>/`.
  const stamp = options?.now ? options.now() : Date.now();
  let archivedDir = path.join(profile, `legacy-039-archived-${stamp}`);
  let suffix = 0;
  while (await exists(archivedDir)) {
    suffix += 1;
    archivedDir = path.join(profile, `legacy-039-archived-${stamp}-${suffix}`);
  }
  await mkdir(archivedDir, { mode: 0o700 });
  const moved: string[] = [];
  for (const name of present) {
    await rename(path.join(profile, name), path.join(archivedDir, name));
    moved.push(name);
  }
  return { archivedDir, moved };
}

const MIGRATE_COMPLETE_MARKER = ".migrate-complete";

/**
 * Safely quarantines a half-initialized `native-040` directory only when ALL 5 locks prove
 * first-time migration never finished and no user files exist:
 * (1) `native-040` exists, is not a symlink, and matches `CURRENT_NATIVE_LAYOUT_ID`;
 * (2) `.migrate-complete` does NOT exist;
 * (3) `legacy-upgrade.json` does NOT exist;
 * (4) `data/postmaster.pid` does NOT exist;
 * (5) `files/` either does not exist or is completely empty.
 * Moves `native-040` aside to `native-040-incomplete-<ts>` (never deletes it).
 */
export async function quarantineIncompleteFreshNativeRoot(
  profile: string,
  options?: { now?: () => number },
): Promise<{ quarantinedDir: string | null }> {
  const root = path.join(profile, CURRENT_NATIVE_DIRECTORY);
  let rootInfo: Awaited<ReturnType<typeof lstat>>;
  try {
    rootInfo = await lstat(root);
  } catch {
    return { quarantinedDir: null };
  }
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) return { quarantinedDir: null };
  if ((await readPrivateFile(path.join(root, "layout"), 128)) !== CURRENT_NATIVE_LAYOUT_ID) {
    return { quarantinedDir: null };
  }
  if (await exists(path.join(root, MIGRATE_COMPLETE_MARKER))) return { quarantinedDir: null };
  if (await exists(path.join(root, "legacy-upgrade.json"))) return { quarantinedDir: null };
  if (await exists(path.join(root, "data", "postmaster.pid"))) return { quarantinedDir: null };
  const filesDir = path.join(root, "files");
  if (await exists(filesDir)) {
    try {
      const filesInfo = await lstat(filesDir);
      if (filesInfo.isSymbolicLink() || !filesInfo.isDirectory()) return { quarantinedDir: null };
      if ((await readdir(filesDir)).length > 0) return { quarantinedDir: null };
    } catch {
      return { quarantinedDir: null };
    }
  }
  // Only quarantine if `data/` already exists (meaning initdb ran, then migrate/startup failed).
  if (!(await exists(path.join(root, "data")))) return { quarantinedDir: null };

  const stamp = options?.now ? options.now() : Date.now();
  let quarantinedDir = path.join(profile, `${CURRENT_NATIVE_DIRECTORY}-incomplete-${stamp}`);
  let suffix = 0;
  while (await exists(quarantinedDir)) {
    suffix += 1;
    quarantinedDir = path.join(
      profile,
      `${CURRENT_NATIVE_DIRECTORY}-incomplete-${stamp}-${suffix}`,
    );
  }
  await rename(root, quarantinedDir);
  return { quarantinedDir };
}

/** Never initialize over an old profile, even when its major happens to match. */
export async function assertNativeProfileSafe(profile: string) {
  for (const name of LEGACY_PROFILE_MARKERS) {
    if (await exists(path.join(profile, name))) {
      throw new Error(
        "Existing native data requires a verified copy-only migration before startup.",
      );
    }
  }
}

const DEVICE_FILE = "native-device.json";

export async function readNativeDeviceConfig(
  profile: string,
): Promise<Extract<IdentityExchangeConfig, { kind: "local" }>> {
  const raw = await readPrivateFile(path.join(profile, DEVICE_FILE), 16_384);
  const config = parseIdentityExchangeConfig(raw ?? undefined);
  if (config?.kind !== "local") throw new Error("Native identity setup is required.");
  return config;
}

function samePin(config: Extract<IdentityExchangeConfig, { kind: "local" }>, pin: NativeIssuerPin) {
  return (
    config.issuer === pin.issuer &&
    config.audience === pin.audience &&
    config.publicKey === pin.publicKey &&
    config.centralAuthUrl === pin.centralAuthUrl &&
    config.centralOrigin === pin.centralOrigin
  );
}

/** Writes one stable device binding. A different pin or an unreadable file is left untouched. */
export async function ensureNativeDeviceFile(profile: string, pin: NativeIssuerPin) {
  const file = path.join(profile, DEVICE_FILE);
  const raw = await readPrivateFile(file, 16_384);
  if (raw !== null) {
    const config = parseIdentityExchangeConfig(raw);
    if (config?.kind !== "local" || !samePin(config, pin)) {
      throw new Error("Native identity setup is required.");
    }
    if (config.devicePrivateKey) return config;
    const upgraded = parseIdentityExchangeConfig(
      JSON.stringify({ ...config, devicePrivateKey: createRemoteDeviceKey().privateKey }),
    );
    if (upgraded?.kind !== "local" || upgraded.deviceId !== config.deviceId) {
      throw new Error("Native identity setup is required.");
    }
    await writePrivateFile(file, JSON.stringify(upgraded));
    return upgraded;
  }
  if (await exists(file)) throw new Error("Native identity setup is required.");
  const created = parseIdentityExchangeConfig(
    JSON.stringify({
      kind: "local",
      ...pin,
      deviceId: randomBytes(32).toString("hex"),
      devicePrivateKey: createRemoteDeviceKey().privateKey,
    }),
  );
  if (created?.kind !== "local") throw new Error("Native identity setup is required.");
  await mkdir(profile, { recursive: true, mode: 0o700 });
  await writePrivateFile(file, JSON.stringify(created));
  return created;
}

function parseSecrets(raw: string): { secrets: NativeSecrets; backfilled: boolean } {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid native credentials.");
  const secrets = {} as NativeSecrets;
  for (const key of LEGACY_SECRET_KEYS) {
    const value: unknown = Reflect.get(parsed, key);
    if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) {
      throw new Error("Invalid native credentials.");
    }
    secrets[key] = value;
  }
  const supervisor: unknown = Reflect.get(parsed, "supervisor");
  if (supervisor === undefined) {
    secrets.supervisor = randomBytes(32).toString("hex");
    return { secrets, backfilled: true };
  }
  if (typeof supervisor !== "string" || !/^[a-f0-9]{64}$/.test(supervisor)) {
    throw new Error("Invalid native credentials.");
  }
  secrets.supervisor = supervisor;
  return { secrets, backfilled: false };
}

/**
 * Creates the current layout only. An upgrade passes the keys its copied rows were
 * written with; a layout saved with other keys is never reused for that copy.
 */
export async function prepareCurrentNativeLayout(
  profile: string,
  kept?: Pick<NativeSecrets, "auth" | "encryption">,
): Promise<{
  root: string;
  dataDir: string;
  webPort: number;
  secrets: NativeSecrets;
  needsInit: boolean;
}> {
  const root = path.join(profile, CURRENT_NATIVE_DIRECTORY);
  const layoutFile = path.join(root, "layout");
  if (!(await exists(root))) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writePrivateFile(layoutFile, CURRENT_NATIVE_LAYOUT_ID);
  } else if (
    (await lstat(root)).isSymbolicLink() ||
    (await readPrivateFile(layoutFile, 128)) !== CURRENT_NATIVE_LAYOUT_ID
  ) {
    throw new Error("Unrecognized native data directory.");
  }
  const secretFile = path.join(root, "credentials.json");
  const dataDir = path.join(root, "data");
  const saved = await readPrivateFile(secretFile, 4096);
  let secrets: NativeSecrets;
  if (saved !== null) {
    const loaded = parseSecrets(saved);
    secrets = loaded.secrets;
    if (loaded.backfilled) await writePrivateFile(secretFile, JSON.stringify(secrets));
  } else if (await exists(dataDir)) throw new Error("Native credentials are missing.");
  else {
    secrets = {
      ...(Object.fromEntries(
        SECRET_KEYS.map((key) => [key, randomBytes(32).toString("hex")]),
      ) as NativeSecrets),
      ...(kept && { auth: kept.auth, encryption: kept.encryption }),
    };
    await writePrivateFile(secretFile, JSON.stringify(secrets));
  }
  if (kept && (secrets.auth !== kept.auth || secrets.encryption !== kept.encryption)) {
    throw new Error("Unrecognized native data directory.");
  }
  const scratch = path.join(root, "data.initializing");
  const needsInit = !(await exists(dataDir));
  if (!needsInit) {
    if (!(await lstat(dataDir)).isDirectory()) {
      throw new Error("Invalid native database directory.");
    }
    if (
      (await readFile(path.join(dataDir, "PG_VERSION"), "utf8")).trim() !==
      CURRENT_NATIVE_POSTGRES_MAJOR
    ) {
      throw new Error("Native database version mismatch.");
    }
  } else if (await exists(scratch)) {
    const entry = await lstat(scratch);
    if (!entry.isDirectory() && !entry.isFile()) {
      throw new Error("Invalid native database directory.");
    }
    // This staging name is only used before initdb publishes a cluster. Keep the
    // interrupted files in case they were placed there outside VNBot.
    await rename(scratch, path.join(root, `data.initializing-${randomBytes(8).toString("hex")}`));
  }
  const portFile = path.join(root, "web-port");
  const savedPort = await readPrivateFile(portFile, 16);
  const preferred = savedPort === null ? null : Number(savedPort);
  if (
    preferred !== null &&
    (!Number.isInteger(preferred) || preferred < 1024 || preferred > 65535)
  ) {
    throw new Error("Invalid native origin.");
  }
  const webPort =
    preferred !== null && (await portFreeOnLoopback(preferred))
      ? preferred
      : await allocateLoopbackPort();
  if (webPort !== preferred) await writePrivateFile(portFile, String(webPort));
  return { root, dataDir, webPort, secrets, needsInit };
}

function run(
  executable: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  timeout = 120_000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      { cwd, env, signal, timeout, maxBuffer: 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const detail = String(stderr || stdout || error.message);
          smokeLog(
            `RAKAZO_DESKTOP_SMOKE command=${path.basename(args[0] ?? executable)} ${detail.slice(-8000)}`,
          );
          const failure = extractMigrationFailure(error, detail);
          reject(Object.assign(new Error("Native command failed.", { cause: error }), failure));
        } else resolve(stdout.trim());
      },
    );
  });
}

async function poll(signal: AbortSignal, check: () => Promise<boolean>) {
  while (!signal.aborted) {
    if (await check().catch(() => false)) return;
    await setTimeout(100, undefined, { signal });
  }
  signal.throwIfAborted();
}

export function assertNativeBundleManifest(
  manifest: unknown,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
) {
  const files: unknown =
    manifest && typeof manifest === "object" ? Reflect.get(manifest, "files") : undefined;
  if (
    !manifest ||
    typeof manifest !== "object" ||
    Reflect.get(manifest, "version") !== 1 ||
    Reflect.get(manifest, "platform") !== platform ||
    // One macOS bundle can serve both chips; its node and servers are universal.
    (Reflect.get(manifest, "arch") !== arch &&
      !(platform === "darwin" && Reflect.get(manifest, "arch") === "universal")) ||
    Reflect.get(manifest, "postgresMajor") !== 18 ||
    !files ||
    typeof files !== "object"
  ) {
    throw new Error("Native bundle target mismatch.");
  }
  for (const file of nativeBundleFiles(platform)) {
    if (Reflect.get(files, file) !== true) throw new Error("Incomplete native bundle.");
  }
  return files as Record<string, unknown>;
}

/** Rejects a path that resolves outside the bundle, including a symlink to another tree. */
export async function assertNativeBundleTree(root: string, files: Record<string, unknown>) {
  for (const file of Object.keys(files)) {
    const resolved = await realpath(path.resolve(root, file));
    if (!resolved.startsWith(`${root}${path.sep}`) || !(await stat(resolved)).isFile()) {
      throw new Error("Invalid native bundle asset.");
    }
  }
  for (const directory of ["pg/lib", "packages/db/prisma/migrations"]) {
    const resolved = await realpath(path.join(root, directory));
    if (
      !resolved.startsWith(`${root}${path.sep}`) ||
      !(await stat(resolved)).isDirectory() ||
      (await readdir(resolved)).length === 0
    ) {
      throw new Error("Invalid native bundle asset.");
    }
  }
  const migrations = path.join(root, "packages/db/prisma/migrations");
  let hasMigration = false;
  for (const entry of await readdir(migrations, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(migrations, entry.name, "migration.sql");
    if (!(await exists(file))) continue;
    const resolved = await realpath(file);
    if (!resolved.startsWith(`${root}${path.sep}`) || !(await stat(resolved)).isFile()) {
      throw new Error("Invalid native bundle asset.");
    }
    hasMigration = true;
  }
  if (!hasMigration) throw new Error("Invalid native bundle asset.");
}

export async function validateNativeBundle(
  bundle: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
) {
  const root = await realpath(bundle);
  const manifest: unknown = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
  const files = assertNativeBundleManifest(manifest);
  await assertNativeBundleTree(root, files);
  const target = await run(
    path.join(root, NODE_NAME),
    ["-p", "process.platform + '/' + process.arch"],
    root,
    nativeEnvironment(env),
    signal,
  );
  if (target !== `${process.platform}/${process.arch}`) {
    throw new Error("Native Node target mismatch.");
  }
  return root;
}

/**
 * The first start after an install reads thousands of files that antivirus scans on first
 * touch, which can take minutes on an ordinary Windows machine; later starts take seconds.
 */
const FIRST_START_TIMEOUT_MS = 5 * 60_000;

function safeMessage(error: unknown, stage: BootStage) {
  const message = error instanceof Error ? error.message : "";
  // Only known messages and stage labels can reach the setup window.
  smokeLog(`RAKAZO_DESKTOP_SMOKE cause=${message}`);
  switch (message) {
    case "Existing native data requires a verified copy-only migration before startup.":
      return t("Keep your existing VNBot data folder and contact support to migrate it.");
    case "Invalid native credentials.":
    case "Native credentials are missing.":
      return t("Could not read the key for your VNBot data.");
    case "Native database version mismatch.":
      return t("This VNBot version cannot open the database on this computer.");
    case "Invalid native bundle asset.":
    case "Incomplete native bundle.":
    case "Native bundle target mismatch.":
    case "Native Node target mismatch.":
    case "Native bundle must provide PostgreSQL 18.":
      return t("Reinstall VNBot using the installer for this computer.");
    default:
      return t(BOOT_STAGES[stage]);
  }
}

export class NativeStackController {
  private stage: BootStage = "profile";
  private systemCode?: string;
  private failureInfo: MigrationFailureInfo = {};
  private failedAt?: string;
  private runtime: NativeRuntime | undefined;
  private pending: Promise<DesktopLocalStackState> | undefined;
  private cancellation: AbortController | undefined;
  private url = "http://127.0.0.1:8080";
  private current: DesktopLocalStackState = {
    phase: "idle",
    message: null,
    output: [],
    layerBytes: {},
    imageTag: "native",
  };
  private token: string | null = null;
  private workerHealth: string | undefined;
  private apiPort: number | undefined;
  private pgPort: number | undefined;

  constructor(
    private readonly input: {
      profile: string;
      /** Reviewed native distribution containing node, PostgreSQL 18, API, worker and web. */
      bundle: string;
      env: NodeJS.ProcessEnv;
      /** Public issuer pin. Absent pin keeps an existing device file and never invents an issuer. */
      issuerPin?: string;
      /** Loopback host-computer connection. Absent or non-loopback stays closed. */
      hostComputer?: { url: string; token: string };
      notify?: (message: string) => void;
      onState(state: DesktopLocalStackState): void;
    },
  ) {}

  state() {
    return this.current;
  }

  webUrl() {
    return this.url;
  }

  stackToken() {
    return this.token;
  }

  hasProcesses() {
    const status = this.runtime?.status();
    return (
      status === "starting" || status === "ready" || status === "degraded" || status === "stopping"
    );
  }

  managedStackRunning() {
    return this.hasProcesses();
  }

  private update(phase: DesktopLocalStackState["phase"], message: string | null = null) {
    this.current = { ...this.current, phase, message };
    this.input.onState(this.current);
  }

  async diagnostics() {
    if (this.current.phase === "failed")
      return {
        api: "down",
        database: "unknown",
        worker: "unknown",
        stage: this.stage,
        systemCode: this.systemCode,
        exitCode: this.failureInfo.exitCode,
        sqlState: this.failureInfo.sqlState,
        migrationName: this.failureInfo.migrationName,
        occurredAt: this.failedAt,
      } as const;
    const apiPort = this.apiPort;
    const pgPort = this.pgPort;
    if (!this.hasProcesses() || apiPort === undefined || pgPort === undefined) return null;
    const [api, database, heartbeat] = await Promise.all([
      fetch(`http://127.0.0.1:${apiPort}/health`, {
        signal: AbortSignal.timeout(2000),
        redirect: "error",
      }).then(
        (response) => response.ok,
        () => false,
      ),
      postgresReady(pgPort),
      workerHeartbeatIsFresh(this.workerHealth),
    ]);
    const status = this.runtime?.workerStatus();
    return {
      api: api ? "up" : "down",
      database: database ? "up" : "down",
      worker: status === "restarting" ? status : status === "ready" && heartbeat ? "up" : "down",
    } as const;
  }

  hasActiveRuns() {
    if (!this.hasProcesses()) return Promise.resolve(false);
    if (!this.apiPort || !this.token) return Promise.resolve(null);
    return readNativeActiveRuns(this.apiPort, this.token);
  }

  async retryWorker() {
    if (this.runtime?.status() === "ready" && !(await workerHeartbeatIsFresh(this.workerHealth))) {
      this.runtime.workerExited();
    }
    await this.runtime?.retryWorker();
  }

  async matchesDesiredStack(url = this.url) {
    if (
      url !== this.url ||
      this.runtime?.status() !== "ready" ||
      !this.token ||
      !this.workerHealth
    ) {
      return false;
    }
    try {
      const response = await fetch(`${url}/.well-known/rakazo-desktop-stack`, {
        headers: { "x-rakazo-desktop-stack-token": this.token },
        redirect: "error",
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) return false;
      if (!(await workerHeartbeatIsFresh(this.workerHealth))) return false;
      return (
        await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000), redirect: "error" })
      ).ok;
    } catch {
      return false;
    }
  }

  start(): Promise<DesktopLocalStackState> {
    if (this.pending) return this.pending;
    if (this.runtime?.status() === "degraded") return this.retryWorker().then(() => this.current);
    const controller = new AbortController();
    this.cancellation = controller;
    this.stage = "profile";
    this.systemCode = undefined;
    this.failureInfo = {};
    this.failedAt = undefined;
    const pending = this.boot(controller.signal)
      .catch(async (error: unknown) => {
        this.systemCode = bootSystemCode(error);
        this.failureInfo = extractMigrationFailure(error);
        this.failedAt = new Date().toISOString();
        await this.runtime?.stop().catch(() => undefined);
        this.update(
          controller.signal.aborted ? "idle" : "failed",
          controller.signal.aborted ? null : safeMessage(error, this.stage),
        );
        return this.current;
      })
      .finally(() => {
        this.pending = undefined;
        this.cancellation = undefined;
      });
    this.pending = pending;
    return pending;
  }

  abort() {
    this.cancellation?.abort();
  }

  async stop() {
    this.abort();
    await this.pending;
    await this.runtime?.stop();
    this.update("idle");
    return this.current;
  }

  private async boot(signal: AbortSignal) {
    if (await this.matchesDesiredStack()) return this.current;
    this.stage = "cleanup";
    await this.runtime?.stop();
    this.stage = "profile";
    this.update("preparing");
    await archiveLegacy039Profile(this.input.profile);
    await quarantineIncompleteFreshNativeRoot(this.input.profile);
    const currentRoot = path.join(this.input.profile, CURRENT_NATIVE_DIRECTORY);
    const receipt = await readLegacyUpgradeReceipt(currentRoot);
    if (receipt?.phase !== "verified") {
      const upgrade = await planLegacyUpgrade({ profile: this.input.profile });
      switch (upgrade.action) {
        case "blocked":
        case "copy":
          throw new Error(
            "Existing native data requires a verified copy-only migration before startup.",
          );
        case "fresh":
          if (receipt) throw new Error("Unrecognized native data directory.");
          await assertNativeProfileSafe(this.input.profile);
          break;
        default: {
          const unreachable: never = upgrade;
          throw new Error(unreachable);
        }
      }
    }
    this.stage = "identity";
    const pin = parseNativeIssuerPin(this.input.issuerPin);
    const identity = pin
      ? await ensureNativeDeviceFile(this.input.profile, pin)
      : await readNativeDeviceConfig(this.input.profile);
    this.stage = "bundle";
    const bundle = await validateNativeBundle(this.input.bundle, this.input.env, signal);
    const cacheStarted = performance.now();
    const jsBundle =
      process.platform === "win32"
        ? await prepareWindowsNativeBundle({ bundle, profile: this.input.profile, signal })
        : bundle;
    if (process.platform === "win32") {
      smokeLog(
        `RAKAZO_DESKTOP_SMOKE duration=native-js ms=${Math.round(performance.now() - cacheStarted)}`,
      );
    }
    const executable = (name: string) =>
      path.join(bundle, "pg", "bin", `${name}${process.platform === "win32" ? ".exe" : ""}`);
    for (const file of [path.join(bundle, "pg", "lib"), path.join(bundle, "pg", "share")]) {
      await access(file);
    }
    signal.throwIfAborted();
    const probed = childEnvironment(this.input.env, bundle, this.input.profile);
    const version = await run(executable("postgres"), ["--version"], bundle, probed, signal);
    if (!isNativePostgresVersion(version)) {
      throw new Error("Native bundle must provide PostgreSQL 18.");
    }
    this.stage = "profile";
    const prepared = await prepareCurrentNativeLayout(this.input.profile);
    const base = childEnvironment(this.input.env, bundle, prepared.root);
    if (prepared.needsInit) {
      this.stage = "initdb";
      const scratch = path.join(prepared.root, "data.initializing");
      const password = path.join(prepared.root, "owner-password");
      await writePrivateFile(password, prepared.secrets.owner);
      await run(
        executable("initdb"),
        [
          "-D",
          scratch,
          "--username=postgres",
          "-L",
          path.join(bundle, "pg", "share"),
          `--pwfile=${password}`,
          "--auth=scram-sha-256",
          "--encoding=UTF8",
          "--locale=C",
        ],
        prepared.root,
        base,
        signal,
      );
      await rename(scratch, prepared.dataDir);
    }
    this.stage = "ports";
    const pgPort = await allocateLoopbackPort();
    const apiPort = await allocateLoopbackPort();
    this.pgPort = pgPort;
    this.apiPort = apiPort;
    this.url = `http://127.0.0.1:${prepared.webPort}`;
    this.token = prepared.secrets.token;
    const database = (role: string, password: string) =>
      `postgresql://${role}:${password}@127.0.0.1:${pgPort}/postgres`;
    const health = path.join(prepared.root, "worker-health.json");
    this.workerHealth = health;
    const node = path.join(bundle, NODE_NAME);
    const dataDir = path.join(prepared.root, "files");
    let openDockerDesktop = false;
    let ownedSupervisor: NativeRuntimeService | undefined;
    const env = {
      ...base,
      RAKAZO_IDENTITY_EXCHANGE: JSON.stringify(identity),
      RAKAZO_REMOTE_NAME_SUFFIX: this.input.env.RAKAZO_REMOTE_NAME_SUFFIX,
      RAKAZO_DB_PACKAGE_DIR: path.join(jsBundle, "packages", "db"),
      DATABASE_URL: database("rakazo_app", prepared.secrets.runtime),
      API_HOST: "127.0.0.1",
      API_PORT: String(apiPort),
      WEB_ORIGIN: this.url,
      BETTER_AUTH_URL: this.url,
      BETTER_AUTH_SECRET: prepared.secrets.auth,
      ENCRYPTION_KEY: prepared.secrets.encryption,
      SCREEN_PROXY_SECRET: prepared.secrets.screen,
      RAKAZO_DESKTOP_STACK_TOKEN: prepared.secrets.token,
      RAKAZO_IMAGE_TAG: "native",
      DATA_DIR: dataDir,
      WORKER_HEALTH_FILE: health,
      SANDBOX_PROVIDER: "none",
      SANDBOX_HOST_URL: "",
      SANDBOX_HOST_TOKEN: "",
      // Only this computer can reach the local native stack, so its own endpoints and curated stdio MCP servers are allowed.
      ...desktopMcpEnv(this.input.env, process.platform),
      // 0.3.9 accounts have no identity binding; the first verified sign-in of the same email claims one.
      ...(receipt ? { RAKAZO_LEGACY_ACCOUNTS: "claimable" } : {}),
    };
    const serviceEnv = {
      ...env,
      ...nativeHostComputerEnv(this.input.hostComputer),
    };
    const service = (
      entry: string,
      ready: (readySignal: AbortSignal) => Promise<void>,
      onUnexpectedExit?: () => void,
    ) =>
      createNativeProcess({
        executable: node,
        args: [path.join(jsBundle, entry)],
        cwd: prepared.root,
        env: serviceEnv,
        ready,
        onUnexpectedExit,
        startupTimeoutMs: FIRST_START_TIMEOUT_MS,
      });
    const api = service("apps/api/dist/index.js", (readySignal) =>
      poll(
        readySignal,
        async () =>
          (
            await fetch(`http://127.0.0.1:${apiPort}/health`, {
              signal: readySignal,
              redirect: "error",
            })
          ).ok,
      ),
    );
    const web = nativeWeb({
      portalOrigin: identity.centralOrigin,
      port: prepared.webPort,
      apiPort,
      web: path.join(bundle, "apps", "web", "dist"),
      token: prepared.secrets.token,
      screenProxySecret: prepared.secrets.screen,
    });
    const worker = service(
      "apps/worker/dist/index.js",
      (readySignal) => poll(readySignal, () => workerHeartbeatIsFresh(this.workerHealth)),
      () => runtime.workerExited(),
    );
    const runtime = new NativeRuntime({
      onStartStage: (stage) => {
        this.stage = stage;
      },
      origin: this.url,
      onWorkerState: (state) => {
        if (state === "ready") this.update("ready");
        else if (state === "restarting") this.update("waiting-healthy");
        else this.update("failed", t("Background work could not start. Try again."));
      },
      supervisor: {
        start: async (signal) => {
          const managedSupervisor = await startManagedSupervisor({
            openDockerDesktop,
            onOpeningDocker: () => {
              this.update("preparing", "Đang mở Docker…");
            },
            onMemoryWarning: () => this.input.notify?.("Máy bot sắp dùng hết 2 GB RAM."),
            bundle: jsBundle,
            node,
            cwd: prepared.root,
            dataDir,
            secrets: prepared.secrets,
            sourceEnv: this.input.env,
            signal,
          });
          this.update("starting");
          ownedSupervisor = managedSupervisor.service;
          Object.assign(serviceEnv, managedSupervisor.sandboxEnv);
        },
        stop: async () => {
          await ownedSupervisor?.stop();
        },
      },
      postgres: createPostgresProcess({
        bin: path.join(bundle, "pg", "bin"),
        dataDir: prepared.dataDir,
        options: [
          "-h",
          "127.0.0.1",
          "-p",
          String(pgPort),
          "-c",
          "unix_socket_directories=",
          "-c",
          `dynamic_library_path=${path.join(bundle, "pg", "lib")}`,
        ],
        cwd: prepared.root,
        env: base,
        ready: (readySignal) => poll(readySignal, () => postgresReady(pgPort, readySignal)),
        startupTimeoutMs: FIRST_START_TIMEOUT_MS,
      }),
      migrate: async (readySignal) => {
        const migrationEnv = {
          ...env,
          DATABASE_MIGRATION_URL: database("postgres", prepared.secrets.owner),
          // Keep the verified Windows runtime free of files generated by the config loader.
          ...(process.platform === "win32" ? { JITI_FS_CACHE: "0" } : {}),
        };
        const output = await run(
          node,
          [
            path.join(jsBundle, "apps", "api", "dist", "cli", "migrate-database.js"),
            ...(process.platform === "linux" ? [] : ["--desktop-computer-host"]),
          ],
          jsBundle,
          migrationEnv,
          readySignal,
        );
        await writePrivateFile(path.join(prepared.root, MIGRATE_COMPLETE_MARKER), "1");
        openDockerDesktop = output.split(/\r?\n/).includes("desktop-computer-host=docker");
      },
      api: {
        async start(readySignal) {
          await api.start(readySignal);
          await web.start(readySignal);
        },
        async stop() {
          await web.stop();
          await api.stop();
        },
      },
      worker: {
        async start(readySignal) {
          await rm(health, { force: true });
          await worker.start(readySignal);
        },
        stop: () => worker.stop(),
      },
    });
    this.runtime = runtime;
    this.update("starting");
    signal.throwIfAborted();
    const cancel = () => {
      void runtime.stop().catch(() => undefined);
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await runtime.start();
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    signal.throwIfAborted();
    this.update("ready");
    return this.current;
  }
}
