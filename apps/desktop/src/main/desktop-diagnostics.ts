import { app, net } from "electron";
import type { DiagnosticError, LocalCheckResults } from "./diagnostic-report.js";
import { redactSupportDiagnostics } from "./diagnostic-report.js";
import { desktopLocale, t } from "./i18n.js";

let lastError: DiagnosticError | null = null;

const SETUP_MESSAGES = {
  "access-denied": [
    "Access denied. Ask your VNBot administrator to invite your email, or use an invited address.",
    "Bạn chưa có quyền truy cập. Hãy nhờ người quản trị VNBot gửi lời mời hoặc dùng email đã được mời.",
  ],
  "rate-limited": [
    "Too many attempts. Wait a few minutes, then try again.",
    "Bạn đã thử quá nhiều lần. Hãy đợi vài phút rồi thử lại.",
  ],
  unavailable: [
    "VNBot is temporarily unavailable. Wait a few minutes, then try again.",
    "Dịch vụ VNBot tạm thời chưa sẵn sàng. Hãy đợi vài phút rồi thử lại.",
  ],
  timeout: [
    "VNBot took too long to respond. Check your connection, then try again.",
    "VNBot phản hồi quá lâu. Hãy kiểm tra kết nối rồi thử lại.",
  ],
  offline: [
    "Your computer is offline. Reconnect to the internet, then try again.",
    "Máy của bạn đang mất mạng. Hãy kết nối lại Internet rồi thử lại.",
  ],
  "local-startup": ["VNBot could not start. Try again.", "Chưa mở được VNBot. Hãy thử lại."],
} satisfies Record<Exclude<DiagnosticError, "unreachable" | "rejected">, [string, string]>;

export function noteDiagnosticError(code: DiagnosticError) {
  lastError = code;
}

export function setupDiagnosticError(code: DiagnosticError) {
  noteDiagnosticError(code);
  if (code === "unreachable") return t("Could not reach that address.");
  if (code === "rejected") return t("That code was not accepted.");
  return SETUP_MESSAGES[code][desktopLocale() === "vi" ? 1 : 0];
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
