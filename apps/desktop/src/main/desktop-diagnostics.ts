import { app, net } from "electron";
import type { DiagnosticError, LocalCheckResults } from "./diagnostic-report.js";
import { redactSupportDiagnostics } from "./diagnostic-report.js";
import { t } from "./i18n.js";

let lastError: DiagnosticError | null = null;

const SETUP_MESSAGES = {
  "access-denied":
    "Access denied. Ask your VNBot administrator to invite your email, or use an invited address.",
  "rate-limited": "Too many attempts. Wait a few minutes, then try again.",
  unavailable: "VNBot is temporarily unavailable. Wait a few minutes, then try again.",
  timeout: "VNBot took too long to respond. Check your connection, then try again.",
  offline: "Your computer is offline. Reconnect to the internet, then try again.",
  "local-startup": "VNBot could not start. Try again.",
} satisfies Record<Exclude<DiagnosticError, "unreachable" | "rejected">, string>;

export function noteDiagnosticError(code: DiagnosticError) {
  lastError = code;
}

export function setupDiagnosticError(code: DiagnosticError) {
  noteDiagnosticError(code);
  if (code === "unreachable") return t("Could not reach that address.");
  if (code === "rejected") return t("That code was not accepted.");
  return t(SETUP_MESSAGES[code]);
}

export function desktopDiagnostics(local: LocalCheckResults | null, localFailed = false) {
  const checks = {
    api: local?.api ?? (localFailed ? "down" : "unknown"),
    database: local?.database ?? "unknown",
    worker: local?.worker ?? (localFailed ? "down" : "unknown"),
    remote: net.isOnline() ? "up" : "down",
  } as const;
  return {
    ...checks,
    supportText: redactSupportDiagnostics({
      ...checks,
      version: app.getVersion(),
      os: process.platform,
      arch: process.arch,
      lastError: localFailed && !lastError ? "local-startup" : lastError,
    }),
  };
}

export type DesktopDiagnostics = ReturnType<typeof desktopDiagnostics>;
