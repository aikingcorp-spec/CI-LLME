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
export type LocalCheckResults = {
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
  return [
    "VNBot Desktop",
    `Version: ${version}`,
    `OS: ${allowed(PLATFORMS, input.os)}/${allowed(ARCHITECTURES, input.arch)}`,
    `Local API: ${allowed(CHECKS, input.api)}`,
    `Database: ${allowed(CHECKS, input.database)}`,
    `Background worker: ${allowed(CHECKS, input.worker)}`,
    `Network / remote: ${allowed(CHECKS, input.remote)}`,
    `Last error: ${input.lastError == null ? "none" : allowed(CODES, input.lastError)}`,
  ].join("\n");
}
