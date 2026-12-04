import os from "node:os";
import { app, net } from "electron";
import type { DiagnosticError, LocalCheckResults } from "./diagnostic-report.js";
import { redactSupportDiagnostics } from "./diagnostic-report.js";
import { lastFirstRunRequestId } from "./first-run-email.js";
import { t } from "./i18n.js";

let lastError: DiagnosticError | null = null;

export function noteDiagnosticError(code: DiagnosticError) {
  lastError = code;
}

export function setupDiagnosticError(code: DiagnosticError) {
  noteDiagnosticError(code);
  switch (code) {
    case "unreachable":
      return t("Could not reach that address.");
    case "rejected":
      return t("That code was not accepted.");
    case "access-denied":
      return t(
        "Access denied. Ask your VNBot administrator to invite your email, or use an invited address.",
      );
    case "rate-limited":
      return t("Too many attempts. Wait a few minutes, then try again.");
    case "unavailable":
      return t("VNBot is temporarily unavailable. Wait a few minutes, then try again.");
    case "timeout":
      return t("VNBot took too long to respond. Check your connection, then try again.");
    case "offline":
      return t("Your computer is offline. Reconnect to the internet, then try again.");
    case "local-startup":
      return t("VNBot could not start. Try again.");
  }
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
      supportId: lastFirstRunRequestId(),
      stage: local?.stage,
      systemCode: local?.systemCode,
      exitCode: local?.exitCode,
      sqlState: local?.sqlState,
      migrationName: local?.migrationName,
      occurredAt: local?.occurredAt,
      ...checks,
      version: app.getVersion(),
      os: process.platform,
      arch: process.arch,
      osRelease: os.release(),
      lastError: localFailed && !lastError ? "local-startup" : lastError,
    }),
  };
}

export type DesktopDiagnostics = ReturnType<typeof desktopDiagnostics>;
