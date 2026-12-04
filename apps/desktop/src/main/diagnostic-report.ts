const CHECKS = ["up", "down", "restarting", "unknown"] as const;
const CODES = [
  "access-denied",
  "rate-limited",
  "unavailable",
  "timeout",
  "offline",
  "unreachable",
  "rejected",
  "local-startup",
] as const;

export type CheckStatus = (typeof CHECKS)[number];
export type DiagnosticError = (typeof CODES)[number];
export const BOOT_STAGES = {
  profile: "Could not prepare your VNBot data folder.",
  identity: "Could not load this device’s sign-in configuration.",
  bundle: "Could not open the installed VNBot components.",
  initdb: "Could not initialize the local database.",
  ports: "Could not reserve a local port for VNBot.",
  cleanup: "Could not stop the previous VNBot services.",
  postgres: "Could not start the local database.",
  migrate: "Could not update the local database.",
  supervisor: "Could not start the bot computer service.",
  api: "Could not start the local VNBot service.",
  worker: "Could not start background tasks.",
} as const;
export type BootStage = keyof typeof BOOT_STAGES;
const OS_ERRORS = [
  "EACCES",
  "EPERM",
  "ENOENT",
  "EBUSY",
  "ENOSPC",
  "EADDRINUSE",
  "ETIMEDOUT",
  "EROFS",
  "ENOTDIR",
] as const;
export function bootSystemCode(error: unknown): string | undefined {
  for (let depth = 0; depth < 6 && error instanceof Error; depth++, error = error.cause) {
    if ("code" in error && allowed(OS_ERRORS, error.code) !== "unknown") return String(error.code);
  }
  return undefined;
}
export type MigrationFailureInfo = {
  exitCode?: number;
  sqlState?: string;
  migrationName?: string;
};

const SQLSTATE_RE = /\b(?:SQLSTATE[:=\s]+|code[:=\s]+["']?)([0-9A-Z]{5})\b/;
const MIGRATION_NAME_RE = /\b(\d{14}_[a-z0-9_]{1,80})\b/i;
const SUPPORT_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const OS_RELEASE_RE = /^\d{1,3}\.\d{1,3}(?:\.\d{1,6})?$/;

/** Extracts strictly allowlisted failure tokens (exit code, SQLSTATE, migration id) without raw logs. */
export function extractMigrationFailure(error: unknown, stderrText = ""): MigrationFailureInfo {
  const info: MigrationFailureInfo = {};
  for (let depth = 0, current: unknown = error; depth < 6 && current instanceof Error; depth++) {
    const candidate = current as Error & {
      exitCode?: unknown;
      sqlState?: unknown;
      migrationName?: unknown;
      code?: unknown;
      stderr?: unknown;
    };
    if (
      info.exitCode === undefined &&
      typeof candidate.exitCode === "number" &&
      Number.isInteger(candidate.exitCode) &&
      candidate.exitCode >= 0 &&
      candidate.exitCode <= 65535
    ) {
      info.exitCode = candidate.exitCode;
    } else if (
      info.exitCode === undefined &&
      typeof candidate.code === "number" &&
      Number.isInteger(candidate.code) &&
      candidate.code >= 0 &&
      candidate.code <= 65535
    ) {
      info.exitCode = candidate.code;
    }
    if (
      info.sqlState === undefined &&
      typeof candidate.sqlState === "string" &&
      /^[0-9A-Z]{5}$/.test(candidate.sqlState)
    ) {
      info.sqlState = candidate.sqlState;
    }
    if (
      info.migrationName === undefined &&
      typeof candidate.migrationName === "string" &&
      /^\d{14}_[a-z0-9_]{1,80}$/i.test(candidate.migrationName)
    ) {
      info.migrationName = candidate.migrationName;
    }
    if (!stderrText && typeof candidate.stderr === "string") {
      stderrText = candidate.stderr;
    }
    current = candidate.cause;
  }
  if (stderrText) {
    if (info.sqlState === undefined) {
      const sqlMatch = stderrText.match(SQLSTATE_RE);
      if (sqlMatch?.[1]) info.sqlState = sqlMatch[1];
    }
    if (info.migrationName === undefined) {
      const migMatch = stderrText.match(MIGRATION_NAME_RE);
      if (migMatch?.[1]) info.migrationName = migMatch[1];
    }
  }
  return info;
}

export type LocalCheckResults = {
  stage?: BootStage;
  systemCode?: string;
  exitCode?: number;
  sqlState?: string;
  migrationName?: string;
  occurredAt?: string;
  api: CheckStatus;
  database: CheckStatus;
  worker: CheckStatus;
};

export function classifyHttpFailure(status: number): DiagnosticError {
  if (status === 403) return "access-denied";
  if (status === 429) return "rate-limited";
  if (status >= 500) return "unavailable";
  return "rejected";
}

export function classifyNetworkFailure(error: unknown, online = true): DiagnosticError {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.message.includes("ERR_TIMED_OUT")) return "timeout";
    if (error.message.includes("ERR_INTERNET_DISCONNECTED")) return "offline";
    const cause = error.cause;
    if (cause && typeof cause === "object" && "code" in cause) {
      if (cause.code === "ETIMEDOUT" || cause.code === "UND_ERR_CONNECT_TIMEOUT") return "timeout";
      if (cause.code === "ENETUNREACH") return "offline";
    }
  }
  return online ? "unreachable" : "offline";
}

const PLATFORMS = ["win32", "darwin", "linux"] as const;
const ARCHITECTURES = ["x64", "arm64", "ia32", "arm"] as const;

function allowed(values: readonly string[], value: unknown) {
  return typeof value === "string" && values.includes(value) ? value : "unknown";
}

/** Construct the copy from fixed fields. No logs, URLs, response bodies, or user fields enter it. */
export function redactSupportDiagnostics(input: {
  stage?: unknown;
  systemCode?: unknown;
  exitCode?: unknown;
  sqlState?: unknown;
  migrationName?: unknown;
  supportId?: unknown;
  occurredAt?: unknown;
  osRelease?: unknown;
  version?: unknown;
  os?: unknown;
  arch?: unknown;
  api?: unknown;
  database?: unknown;
  worker?: unknown;
  remote?: unknown;
  lastError?: unknown;
}) {
  const version =
    typeof input.version === "string" &&
    input.version.trim() === input.version &&
    /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(input.version)
      ? input.version
      : "unknown";
  const exitCode =
    typeof input.exitCode === "number" &&
    Number.isInteger(input.exitCode) &&
    input.exitCode >= 0 &&
    input.exitCode <= 65535
      ? String(input.exitCode)
      : undefined;
  const sqlState =
    typeof input.sqlState === "string" && /^[0-9A-Z]{5}$/.test(input.sqlState)
      ? input.sqlState
      : undefined;
  const migrationName =
    typeof input.migrationName === "string" && /^\d{14}_[a-z0-9_]{1,80}$/i.test(input.migrationName)
      ? input.migrationName
      : undefined;
  const supportId =
    typeof input.supportId === "string" && SUPPORT_ID_RE.test(input.supportId)
      ? input.supportId
      : undefined;
  const occurredAt =
    typeof input.occurredAt === "string" && ISO_UTC_RE.test(input.occurredAt)
      ? input.occurredAt
      : undefined;
  const osRelease =
    typeof input.osRelease === "string" && OS_RELEASE_RE.test(input.osRelease)
      ? input.osRelease
      : undefined;
  return [
    "VNBot Desktop",
    ...(supportId ? [`Support ID: ${supportId}`] : []),
    ...(input.stage ? [`Startup stage: ${allowed(Object.keys(BOOT_STAGES), input.stage)}`] : []),
    ...(input.systemCode ? [`System code: ${allowed(OS_ERRORS, input.systemCode)}`] : []),
    ...(exitCode !== undefined ? [`Exit code: ${exitCode}`] : []),
    ...(sqlState ? [`SQLSTATE: ${sqlState}`] : []),
    ...(migrationName ? [`Migration: ${migrationName}`] : []),
    ...(occurredAt ? [`Timestamp: ${occurredAt}`] : []),
    `Version: ${version}`,
    `OS: ${allowed(PLATFORMS, input.os)}/${allowed(ARCHITECTURES, input.arch)}${osRelease ? ` (${osRelease})` : ""}`,
    `Local API: ${allowed(CHECKS, input.api)}`,
    `Database: ${allowed(CHECKS, input.database)}`,
    `Background worker: ${allowed(CHECKS, input.worker)}`,
    `Network / remote: ${allowed(CHECKS, input.remote)}`,
    `Last error: ${input.lastError == null ? "none" : allowed(CODES, input.lastError)}`,
  ].join("\n");
}
