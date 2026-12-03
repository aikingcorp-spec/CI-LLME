import { existsSync } from "node:fs";
import path from "node:path";
import type { DesktopReachability, DesktopSetup } from "@rakazo/contracts";
import {
  IDENTITY_EXCHANGE_REJECTED,
  parseServerHeaders,
  REMOTE_DEVICE_CONFLICT,
  REMOTE_DEVICE_REVOKED,
} from "@rakazo/contracts";
import type { Session } from "electron";
import { app, BrowserWindow, clipboard, net, screen, shell } from "electron";
import { desktopDiagnostics, setupDiagnosticError } from "../desktop-diagnostics.js";
import { desktop } from "../desktop-state.js";
import type { FirstRunCode, FirstRunResult } from "../first-run-email.js";
import { parseFirstRunCode, parseFirstRunEmail } from "../first-run-email.js";
import { desktopDirection, desktopLocale, desktopMessages, t } from "../i18n.js";
import { handleIpc, sentFrom } from "../ipc/ipc.js";
import { PRODUCTION_PORTAL_ORIGIN } from "../public-distribution.js";
import { dismissSplash } from "../splash.js";
import { dockerDownloadUrl, isDesktopSetupLink } from "../this-computer/docker-cli.js";
import { NativeStackController } from "../this-computer/native-stack.js";
import type { createAppOpener } from "../windows/app-opener.js";
import { developmentIcon, markOnce } from "../windows/app-window.js";
import { setupWindowOptions } from "../windows/window-options.js";
import {
  managedLocalOpenUrl,
  parseSetupInput,
  RAKAZO_CLOUD_URL,
  SETUP_FILE_NAME,
} from "./setup-config.js";
import { writeSetup } from "./setup-store.js";

let selectCloud = false;
let setupSaveInProgress = false;
function createSetupWindow() {
  const icon = developmentIcon();
  const win = new BrowserWindow({
    ...setupWindowOptions(process.platform, screen.getPrimaryDisplay().workAreaSize),
    ...(icon ? { icon } : {}),
    webPreferences: {
      preload: path.join(import.meta.dirname, "setup-preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // A long pull runs while this window sits behind others; throttled timers would freeze it.
      backgroundThrottling: false,
    },
  });
  desktop.setupWindow = win;
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.once("closed", () => {
    if (desktop.setupWindow === win) desktop.setupWindow = null;
    // Closing setup without saving restores a connected session (Change Server cancel).
    restoreAppWindowAfterSetup();
  });
  void win.loadFile(path.join(import.meta.dirname, "setup.html"));
  markOnce("rk:main:setup-window-created");
  return win;
}
/** Hide the app while setup is open; do not clear the saved target until a new one opens. */
export function showSetupWindow(error: string | null = null, cloud = false) {
  selectCloud = cloud;
  desktop.setupError = error;

  let win: BrowserWindow;
  if (desktop.setupWindow !== null && !desktop.setupWindow.isDestroyed()) {
    // A save the page is awaiting answers with the error itself; reloading would drop what was typed.
    if ((cloud || error !== null) && !setupSaveInProgress) desktop.setupWindow.reload();
    win = desktop.setupWindow;
  } else {
    win = createSetupWindow();
  }
  if (desktop.mainWindow !== null && !desktop.mainWindow.isDestroyed()) desktop.mainWindow.hide();
  win.show();
  win.focus();
  dismissSplash();
  return win;
}
function restoreAppWindowAfterSetup() {
  if (desktop.quitting) return;
  if (desktop.setupWindow !== null && !desktop.setupWindow.isDestroyed()) return;
  if (
    desktop.mainWindow === null ||
    desktop.mainWindow.isDestroyed() ||
    desktop.currentTargetUrl === null
  )
    return;
  clearTimeout(desktop.warmWindowTimer);
  desktop.mainWindow.show();
  desktop.mainWindow.focus();
}
/** Watch for a renderer crash until setup is persisted (or the switch is abandoned). */
function watchRendererUntilCommitted(win: BrowserWindow) {
  let crashed = false;
  const onGone = () => {
    crashed = true;
  };
  win.webContents.once("render-process-gone", onGone);
  return {
    crashed: () => crashed || (!win.isDestroyed() && win.webContents.isCrashed()),
    dispose: () => {
      if (!win.isDestroyed()) win.webContents.removeListener("render-process-gone", onGone);
    },
  };
}
export function destroySetupWindow() {
  const setup = desktop.setupWindow;
  desktop.setupWindow = null;
  if (setup !== null && !setup.isDestroyed()) setup.destroy();
}
type SetupIpcDeps = {
  userDataDir: string;
  appOpener: ReturnType<typeof createAppOpener>;
  probeServer: (
    rawUrl: string,
    signal?: AbortSignal,
    headers?: Record<string, string>,
  ) => Promise<DesktopReachability>;
  configureHeaderSession: (value: Session | undefined) => void;
  syncHostComputerAccess: () => void;
  commitPendingAppSwitch: () => void;
  abandonPendingAppSwitch: (
    previousSetup: DesktopSetup | null,
    previousUrl: string | null,
  ) => "restored" | "kept";
  recoverFromCrashedSave: (
    userDataDir: string,
    previousSetup: DesktopSetup | null,
    previousUrl: string | null,
  ) => Promise<string>;
  stopStackLeftBehind: (previousMode: DesktopSetup["mode"] | undefined) => void;
  /** Picks the stack This computer runs on, if launch left that open. */
  settleLocalStack: () => Promise<void>;
  /** Set only when this install has a pinned issuer. Absent keeps setup unchanged. */
  emailGate?: boolean;
  sendSignInCode?: (email: string) => Promise<FirstRunResult>;
  proveMailbox?: (staged: FirstRunCode) => Promise<FirstRunResult>;
  signInLocal?: (origin: string, staged: FirstRunCode) => Promise<FirstRunResult>;
};

/** The setup window's IPC. The channel map keeps a connected server from calling any of it. */
export function registerSetupIpc({
  userDataDir,
  appOpener,
  probeServer,
  configureHeaderSession,
  syncHostComputerAccess,
  commitPendingAppSwitch,
  abandonPendingAppSwitch,
  recoverFromCrashedSave,
  stopStackLeftBehind,
  settleLocalStack,
  emailGate = false,
  sendSignInCode,
  proveMailbox,
  signInLocal,
}: SetupIpcDeps) {
  let stagedCode: FirstRunCode | null = null;
  const emailError = (
    kind: Exclude<FirstRunResult, "ok"> | "invalid-email" | "invalid-code" | "missing",
  ) => {
    if (kind === "invalid-email") return t("Enter a valid email address.");
    if (kind === "invalid-code") return t("Enter the 6-digit code.");
    if (kind === "missing") return t("Enter the email code first.");
    if (kind === IDENTITY_EXCHANGE_REJECTED)
      return t("Could not finish signing in. Request a new code.");
    if (kind === "EMAIL_VERIFICATION_REQUIRED")
      return t("Email verification is required. Request a new code.");
    if (kind === REMOTE_DEVICE_CONFLICT)
      return t("Sign in with the email already linked to this device.");
    if (kind === REMOTE_DEVICE_REVOKED)
      return t("This device's access was revoked. Contact VNBot support.");
    return setupDiagnosticError(kind === "unreachable" && !net.isOnline() ? "offline" : kind);
  };

  // Synchronous so the setup page has its language before it first paints.
  handleIpc("desktop.setup.locale", () => ({
    lang: desktopLocale(),
    dir: desktopDirection(),
    messages: desktopMessages(),
  }));
  handleIpc("desktop.setup.diagnostics", async (event, copy) => {
    const stack = desktop.localStack;
    const report = desktopDiagnostics(
      stack instanceof NativeStackController ? await stack.diagnostics() : null,
      stack.state().phase === "failed",
    );
    if (!sentFrom("setup", event)) return null;
    if (copy === true) clipboard.writeText(report.supportText);
    return report;
  });
  handleIpc("desktop.setup.state", () => ({
    defaultLocalUrl: desktop.localStack.webUrl(),
    cloudUrl: RAKAZO_CLOUD_URL,
    saved: selectCloud
      ? { mode: "existing", serverUrl: PRODUCTION_PORTAL_ORIGIN }
      : desktop.currentSetup,
    selectCloud,
    firstRun:
      process.env.RAKAZO_FORCE_SETUP !== "picker" &&
      desktop.currentSetup === null &&
      desktop.currentTargetUrl === null &&
      !existsSync(path.join(userDataDir, SETUP_FILE_NAME)),
    error: desktop.setupError ?? undefined,
    ...(emailGate ? { emailGate: true } : {}),
  }));

  handleIpc("desktop.setup.email.send", async (_event, email) => {
    if (!emailGate || sendSignInCode === undefined || typeof email !== "string") {
      return { ok: false, error: emailError("invalid-email") };
    }
    stagedCode = null;
    try {
      parseFirstRunEmail(email);
    } catch {
      return { ok: false, error: emailError("invalid-email") };
    }
    const kind = await sendSignInCode(email);
    return kind === "ok" ? { ok: true } : { ok: false, error: emailError(kind) };
  });

  handleIpc("desktop.setup.email.stage", (_event, email, code) => {
    if (!emailGate || typeof email !== "string" || typeof code !== "string") {
      return { ok: false, error: emailError("invalid-code") };
    }
    try {
      stagedCode = parseFirstRunCode(email, code);
      return { ok: true };
    } catch (error) {
      stagedCode = null;
      const kind =
        error instanceof Error && error.message === "invalid-email"
          ? "invalid-email"
          : "invalid-code";
      return { ok: false, error: emailError(kind) };
    }
  });

  handleIpc("desktop.setup.test", async (_event, url, headers) => {
    if (typeof url !== "string") return { ok: false, error: t("Enter a server address.") };
    const parsedHeaders = parseServerHeaders(headers ?? {});
    if (parsedHeaders === null) return { ok: false, error: t("Invalid custom headers") };
    return probeServer(url, undefined, parsedHeaders);
  });

  handleIpc("desktop.setup.save", async (_event, payload) => {
    // A launch still loading counts too: the switch must open and check its own server.
    if (setupSaveInProgress || appOpener.busy())
      return { ok: false, error: t("A connection attempt is already running.") };
    setupSaveInProgress = true;
    desktop.setupError = null;
    const previousSetup = desktop.currentSetup;
    const previousUrl = desktop.currentTargetUrl;
    try {
      const setup = parseSetupInput(payload);
      if (setup === null) {
        return {
          ok: false,
          error: t(
            "Enter a valid server address. Public servers require HTTPS; a new local instance must use localhost.",
          ),
        };
      }

      // Only open the exact origin selected and authenticated by the managed stack.
      let openSetup = setup;
      if (setup.mode === "new") {
        const previousManagedUrl = desktop.localStack?.webUrl();
        await settleLocalStack();
        const currentManagedUrl = desktop.localStack.webUrl();
        const requestedUrl =
          desktop.localStack instanceof NativeStackController &&
          setup.serverUrl === previousManagedUrl
            ? currentManagedUrl
            : setup.serverUrl;
        const managedUrl = managedLocalOpenUrl(requestedUrl, currentManagedUrl);
        if (managedUrl === null || !(await desktop.localStack.matchesDesiredStack())) {
          return {
            ok: false,
            error: t("The app-managed VNBot services are not ready. Retry setup."),
          };
        }
        openSetup = { mode: "new", serverUrl: managedUrl };
      }

      if (emailGate) {
        const pending = stagedCode;
        stagedCode = null;
        if (pending === null || sendSignInCode === undefined) {
          return { ok: false, error: emailError("missing") };
        }
        const kind =
          openSetup.mode === "new"
            ? await signInLocal?.(openSetup.serverUrl, pending)
            : await proveMailbox?.(pending);
        if (kind !== "ok") {
          return {
            ok: false,
            error: emailError(kind ?? "unreachable"),
          };
        }
      }

      const reachability = await probeServer(openSetup.serverUrl, undefined, openSetup.headers);
      if (!reachability.ok) return { ok: false, error: reachability.error };

      // Open before persisting so a failed renderer load keeps the last working setup.
      desktop.currentSetup = openSetup;
      const opened = await appOpener.open(openSetup.serverUrl, { switching: true });
      if (!opened) {
        desktop.currentSetup = previousSetup;
        configureHeaderSession(desktop.mainWindow?.webContents.session);
        syncHostComputerAccess();
        // The opener reports why through showSetupWindow; hand it to the page as this answer.
        const detail = desktop.setupError;
        desktop.setupError = null;
        return {
          ok: false,
          error:
            detail ?? t("Could not open that server. The previous instance was left unchanged."),
        };
      }

      const appWindow = desktop.mainWindow;
      const rendererWatch =
        appWindow !== null && !appWindow.isDestroyed()
          ? watchRendererUntilCommitted(appWindow)
          : null;
      try {
        await writeSetup(userDataDir, openSetup);
        if (rendererWatch?.crashed()) {
          const message = await recoverFromCrashedSave(userDataDir, previousSetup, previousUrl);
          return { ok: false, error: message };
        }
        // Commit while the crash listener is still armed.
        commitPendingAppSwitch();
        if (rendererWatch?.crashed()) {
          const message = await recoverFromCrashedSave(userDataDir, previousSetup, previousUrl);
          return { ok: false, error: message };
        }
        destroySetupWindow();
        // Final check after setup closes — a crash in this gap still rolls back.
        if (rendererWatch?.crashed()) {
          const message = await recoverFromCrashedSave(userDataDir, previousSetup, previousUrl);
          return { ok: false, error: message };
        }
        // Only now is the switch final; a crash rollback above may restore the local server.
        stopStackLeftBehind(previousSetup?.mode);
        return { ok: true };
      } catch {
        const outcome = abandonPendingAppSwitch(previousSetup, previousUrl);
        return {
          ok: false,
          error:
            outcome === "restored"
              ? t("Could not save setup. The previous instance was restored.")
              : t("Connected, but could not save setup for the next launch. Try Continue again."),
        };
      } finally {
        rendererWatch?.dispose();
      }
    } finally {
      setupSaveInProgress = false;
    }
  });

  handleIpc("desktop.setup.quit", () => {
    app.quit();
  });
  handleIpc("desktop.setup.openLink", async (_event, link) => {
    if (!isDesktopSetupLink(link)) return;
    // An x64 build under Rosetta still needs the Apple silicon installer.
    const arch = app.runningUnderARM64Translation ? "arm64" : process.arch;
    await shell.openExternal(dockerDownloadUrl(process.platform, arch));
  });
  handleIpc("desktop.setup.stack.state", () => desktop.localStack.state());
  handleIpc("desktop.setup.stack.start", async () => {
    await settleLocalStack();
    // Respond right away; the setup window polls `stack.state` until a terminal phase.
    void desktop.localStack.start();
    return desktop.localStack.state();
  });
}
