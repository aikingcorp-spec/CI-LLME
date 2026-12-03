import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { HostScreen } from "@rakazo/adapters/host-screen";
import { startUserDeviceClient } from "@rakazo/adapters/user-device-client";
import { parseNativeIssuerPin } from "@rakazo/auth/identity-exchange-config";
import type { DesktopLocalStackState, DesktopSetup, RakazoDesktopDevice } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging";
import type { Session } from "electron";
import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  Notification,
  nativeImage,
  net,
  powerMonitor,
  session,
  shell,
  systemPreferences,
} from "electron";
import { createBrowserAuthHandlers } from "./auth/browser-auth.js";
import { chooseLinuxKeyring, deviceTokenCipher } from "./auth/device-token-cipher.js";
import { associatedPasskeyRpIds } from "./auth/passkeys.js";
import { installSessionPermissions } from "./auth/session-permissions.js";
import { createUserDeviceAccess, deviceName } from "./auth/user-device.js";
import { desktopDiagnostics, noteDiagnosticError } from "./desktop-diagnostics.js";
import { appWindowTargets, desktop, permissionTarget } from "./desktop-state.js";
import { classifyNetworkFailure } from "./diagnostic-report.js";
import {
  firstRunResponse,
  localSignInRequest,
  proveCentralMailbox,
  sendFirstRunCode,
} from "./first-run-email.js";
import { openFirstRunLocalStack } from "./first-run-open.js";
import { createLocaleHandler, errorDetail, startDesktopLocale, t, withDetail } from "./i18n.js";
import type { IpcCaller } from "./ipc/ipc.js";
import { handleIpc, sentFrom } from "./ipc/ipc.js";
import { ensureSmokeUserData, runNativeSmoke, smokeLog } from "./native-smoke.js";
import { stagingUserDataDir } from "./public-distribution.js";
import { probeManagedStack, probeServer } from "./server-probe.js";
import { installServerHeaders } from "./setup/server-request-headers.js";
import {
  DEFAULT_LOCAL_WEB_URL,
  managedLocalOpenUrl,
  probeFailureMessage,
  resolveStartupTarget,
} from "./setup/setup-config.js";
import {
  clearSetup,
  readSetup,
  readUiLocale,
  writeSetup,
  writeUiLocale,
} from "./setup/setup-store.js";
import { destroySetupWindow, registerSetupIpc, showSetupWindow } from "./setup/setup-window.js";
import { createSplash, setSplashProgress } from "./splash.js";
import { createBadgeHandler } from "./system/badge.js";
import { createClipboardHandler } from "./system/clipboard.js";
import {
  configureDesktopMonitoring,
  desktopReportsErrors,
  disableDesktopMonitoring,
  installDesktopEarlyErrorReporting,
  refreshDesktopMonitoringUser,
  reportDesktopError,
} from "./system/monitoring.js";
import { createSystemSpeech } from "./system/system-speech.js";
import {
  confirmRemoteComputerAccess,
  createComputerAccessHandler,
  isManagedComputerRequest,
} from "./this-computer/computer-access.js";
import {
  createComputerPermissionSetup,
  waitForComputerSetupReturn,
} from "./this-computer/computer-permissions.js";
import { launchDockerApp, runDocker } from "./this-computer/docker-cli.js";
import { prepareHostComputer } from "./this-computer/host-computer.js";
import type { ScreenPermissionApi } from "./this-computer/host-screen.js";
import {
  createDesktopHostScreen,
  screenDriverInstaller,
  screenDriverRelease,
} from "./this-computer/host-screen.js";
import {
  createLocalComputerChoice,
  saveLocalComputerHost,
} from "./this-computer/local-settings.js";
import { syncLocalSignup } from "./this-computer/local-signup.js";
import {
  LocalStackController,
  readStackToken,
  readStackWebUrl,
  resolveImageTag,
  stackDir,
  stackResourceDir,
} from "./this-computer/local-stack.js";
import {
  NativeStackController,
  nativeBundleDirectory,
  selectDesktopStack,
} from "./this-computer/native-stack.js";
import {
  StackStopMenuAvailability,
  stopStackLeftBehind,
} from "./this-computer/stop-local-stack.js";
import type { ElectronAutoUpdater } from "./updates/auto-update.js";
import { DEBIAN_DOWNLOAD_URL, DesktopUpdateController } from "./updates/auto-update.js";
import { linuxUpdateMode, verifyDownloadedLinuxUpdate } from "./updates/linux-update-signature.js";
import {
  applicationMenuInstaller,
  confirmUpdateRestart,
  followUpdateState,
  installUpdate,
} from "./windows/app-menu.js";
import { createAppOpener } from "./windows/app-opener.js";
import {
  createWindow,
  developmentIcon,
  installBundledRenderer,
  markOnce,
  probeDocument,
  remoteServerOrigin,
  resolveSessionForTarget,
  ServerUnavailable,
} from "./windows/app-window.js";
import { revealSecondInstanceWindow, secondInstanceWindow } from "./windows/second-instance.js";
import { registerWindowControls } from "./windows/window-controls.js";
import { isMcpOAuthServerId, mcpOAuthPartition } from "./windows/window-open.js";

process.setSourceMapsEnabled(true);
installDesktopEarlyErrorReporting();
ensureSmokeUserData(process.env);
smokeLog("RAKAZO_DESKTOP_SMOKE stage=main");
const PERFORMANCE_USER_DATA = process.env.RAKAZO_PERFORMANCE_USER_DATA;
/** Test hook: where the app-managed stack answers. Mode `new` still requires loopback. */
const LOCAL_WEB_URL = process.env.RAKAZO_LOCAL_WEB_URL?.trim() || DEFAULT_LOCAL_WEB_URL;
let monitoringSession: Session | undefined;
let monitoringTargetUrl: string | undefined;
let stopMonitoringSession: (() => void) | undefined;
const appOpener = createAppOpener(openAppOnce);
const reportsErrors = desktopReportsErrors(app.isPackaged);
const updateMode = linuxUpdateMode(process.platform, process.env.APPIMAGE);
const updatesDisabled =
  process.env.RAKAZO_DISABLE_AUTO_UPDATE === "1" || process.env.RAKAZO_DESKTOP_SMOKE === "1";
const manualLinuxUpdates = app.isPackaged && !updatesDisabled && updateMode === "manual";
let manualDebianUpdate = false;
if (manualLinuxUpdates) {
  try {
    manualDebianUpdate =
      readFileSync(path.join(process.resourcesPath, "package-type"), "utf8").trim() === "deb";
  } catch {
    // Unpacked Linux builds have no installer type marker.
  }
}
const updaterEnvironment = {
  // A `--dir` build has no update feed to read.
  packaged: app.isPackaged && existsSync(path.join(process.resourcesPath, "app-update.yml")),
  version: app.getVersion(),
  disabled: updatesDisabled || updateMode === "manual",
  manualDebianUpdate,
};
let hostScreen: HostScreen | undefined;
markOnce("rk:main:module-evaluated");
chooseLinuxKeyring();
if (PERFORMANCE_USER_DATA) {
  app.setPath("userData", PERFORMANCE_USER_DATA);
  app.setPath("sessionData", path.join(PERFORMANCE_USER_DATA, "session"));
} else {
  // Inline build-time constants via explicit property access so esbuild `define` substitutes them.
  const stagingUserData = stagingUserDataDir(
    {
      RAKAZO_IDENTITY_PIN: process.env.RAKAZO_IDENTITY_PIN,
      RAKAZO_CLOUD_URL: process.env.RAKAZO_CLOUD_URL,
    },
    app.getPath("appData"),
    path.join,
  );
  if (stagingUserData !== null) {
    app.setPath("userData", stagingUserData);
    app.setPath("sessionData", path.join(stagingUserData, "session"));
  }
}
app.once("will-finish-launching", () => markOnce("rk:main:will-finish-launching"));
app.once("ready", () => markOnce("rk:main:ready"));
// Includes fresh partitions and popup-created sessions, before they load remote content.
app.on("session-created", (value) => installSessionPermissions(value, permissionTarget));
const passkeyRpIds = associatedPasskeyRpIds({
  platform: process.platform,
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  exists: existsSync,
});
// Routes WebAuthn to the system passkey sheet (iCloud Keychain and other providers).
if (passkeyRpIds.length > 0) app.configureWebAuthn({ platformPasskeys: true });
async function saveHostChoice(computerHost: "docker" | "this-mac") {
  const origin = new URL(desktop.localStack.webUrl()).origin;
  const token =
    desktop.localStack instanceof NativeStackController
      ? desktop.localStack.stackToken()
      : await readStackToken(stackDir(app.getPath("userData")));
  if (!token || !(await desktop.localStack.matchesDesiredStack()))
    throw new Error(t("Local server is unavailable"));
  await saveLocalComputerHost({ origin, token }, computerHost, (input, init) =>
    net.fetch(input instanceof URL ? input.href : input, {
      ...init,
      bypassCustomProtocolHandlers: true,
    }),
  );
}
const localComputerChoice = createLocalComputerChoice({
  save: saveHostChoice,
  revoke: () => desktop.hostComputer?.revoke(),
  settled: () => installApplicationMenu(),
});
const persistHostChoice = localComputerChoice.persist;
const revokeLocalComputerAccess = localComputerChoice.revoke;
const installApplicationMenu = applicationMenuInstaller({
  revokeLocalComputerAccess,
  updaterEnvironment,
});
/**
 * Failures raised here carry their translated detail; any other is a network error. Their
 * messages stay English for error reports.
 */
function openFailureDetail(error: unknown): string {
  return errorDetail(error) ?? probeFailureMessage(error);
}
function activateDesktopMonitoring(url: string | undefined, targetSession?: Session) {
  if (monitoringTargetUrl === url && monitoringSession === targetSession) return;
  stopMonitoringSession?.();
  stopMonitoringSession = undefined;
  monitoringTargetUrl = url;
  monitoringSession = targetSession;
  if (!url || !targetSession) {
    disableDesktopMonitoring();
    return;
  }
  const fetchMonitoringConfig = () =>
    targetSession.fetch(new URL("/api/monitoring/config", url).href, {
      signal: AbortSignal.timeout(8_000),
    });
  const refreshMonitoringUser = () => {
    if (monitoringSession === targetSession && monitoringTargetUrl === url)
      void refreshDesktopMonitoringUser(fetchMonitoringConfig);
  };
  targetSession.cookies.on("changed", refreshMonitoringUser);
  stopMonitoringSession = () =>
    targetSession.cookies.removeListener("changed", refreshMonitoringUser);
  void configureDesktopMonitoring(fetchMonitoringConfig, {
    version: app.getVersion(),
    base: url,
    reportsErrors,
  });
}
let headerSession: Session | undefined;
function configureHeaderSession(value: Session | undefined) {
  if (headerSession) headerSession.webRequest.onBeforeSendHeaders(null);
  headerSession = undefined;
  if (
    !value ||
    !desktop.currentSetup?.headers ||
    Object.keys(desktop.currentSetup.headers).length === 0
  )
    return;
  headerSession = value;
  installServerHeaders(
    value,
    () => desktop.currentSetup,
    () => desktop.mainWindow?.webContents.id,
  );
}
async function allowLocalSignupIn(value: Session, managedLocal: boolean) {
  const token = !managedLocal
    ? null
    : desktop.localStack instanceof NativeStackController
      ? desktop.localStack.stackToken()
      : await readStackToken(stackDir(app.getPath("userData")));
  await syncLocalSignup(value, desktop.localStack.webUrl(), token);
}
/** Opening another server removed the cookie from a session it may share with this window. */
function restoreLocalSignup(window: BrowserWindow) {
  if (appWindowTargets.get(window) !== desktop.localStack.webUrl()) return;
  void bestEffort(
    "restore the local signup cookie",
    allowLocalSignupIn(window.webContents.session, true),
  );
}
async function openAppOnce(targetUrl: string, switching: boolean) {
  const managedLocal =
    desktop.currentSetup?.mode === "new" && targetUrl === desktop.localStack.webUrl();
  desktop.hostComputer?.activate(managedLocal);
  const target = await resolveSessionForTarget(targetUrl);
  configureHeaderSession(target.value);
  // A failed switch must leave telemetry with the window that remains selected.
  if (desktop.mainWindow === null) activateDesktopMonitoring(targetUrl, target.value);
  const previous = desktop.mainWindow;
  let win: BrowserWindow | null = null;
  try {
    await allowLocalSignupIn(target.value, managedLocal);
    const documentError = await probeDocument(targetUrl);
    if (documentError !== null) throw documentError;
    await installBundledRenderer(
      targetUrl,
      target.value,
      target.partition,
      desktop.currentSetup?.mode === "new",
    );
    const created = createWindow(targetUrl, target.partition);
    win = created.win;
    // Kept until the caller commits (after setup.json is written) or the switch is abandoned.
    desktop.replacedAppWindow =
      previous !== null && !previous.isDestroyed() && previous !== win ? previous : null;
    // On launch the window stays up: the web app shows its own loading, reconnecting or error
    // screen and recovers from it. Switching to a server that is not ready keeps the previous one.
    const state = await created.loaded;
    if (switching && state === "pending") {
      throw withDetail(
        new ServerUnavailable("The server page did not become ready."),
        t("The server page did not become ready."),
      );
    }
    if (switching && state === "failed") {
      throw withDetail(
        new Error("The server page did not become ready."),
        t("The server page did not become ready."),
      );
    }
    desktop.currentTargetUrl = targetUrl;
    activateDesktopMonitoring(targetUrl, target.value);
    desktop.setupError = null;
    if (desktop.replacedAppWindow !== null && !desktop.replacedAppWindow.isDestroyed())
      desktop.replacedAppWindow.hide();
    return true;
  } catch (error) {
    const closed = win?.isDestroyed() === true;
    if (!closed && !(error instanceof ServerUnavailable)) {
      reportDesktopError(error, "desktop.startup");
    }
    desktop.replacedAppWindow = null;
    // Keep the previous app window so Cancel / close can restore it.
    if (previous !== null && !previous.isDestroyed()) {
      desktop.mainWindow = previous;
      restoreLocalSignup(previous);
    }
    // Closing the window while it loads is the user leaving, not a failure to explain.
    if (closed) return false;
    // Show the setup window BEFORE destroying the failed one: on Windows/Linux,
    // destroying the last window fires "window-all-closed" -> app.quit() before
    // showSetupWindow() runs, so the app silently exits instead of showing this error.
    showSetupWindow(
      t("Could not open that server. {detail}", { detail: openFailureDetail(error) }),
    );
    if (win !== null && !win.isDestroyed()) win.destroy();
    return false;
  }
}
function syncHostComputerAccess() {
  desktop.hostComputer?.activate(
    desktop.currentSetup?.mode === "new" &&
      desktop.mainWindow !== null &&
      !desktop.mainWindow.isDestroyed() &&
      appWindowTargets.get(desktop.mainWindow) === desktop.localStack.webUrl(),
  );
  void desktop.userDevices?.select(remoteServerOrigin()).catch(() => undefined);
  installApplicationMenu();
}
/** Drop the previous app window after the new server is opened and persisted. */
function commitPendingAppSwitch() {
  syncHostComputerAccess();
  const previous = desktop.replacedAppWindow;
  desktop.replacedAppWindow = null;
  if (previous !== null && !previous.isDestroyed() && previous !== desktop.mainWindow)
    previous.destroy();
}
/**
 * Undo an open that could not be persisted. When a prior session exists, restore
 * it. On first run keep the connected window so the user can retry save.
 */
function abandonPendingAppSwitch(
  previousSetup: DesktopSetup | null,
  previousUrl: string | null,
): "restored" | "kept" {
  const previous = desktop.replacedAppWindow;
  desktop.replacedAppWindow = null;
  if (previous !== null && !previous.isDestroyed()) {
    const failed = desktop.mainWindow;
    if (failed !== null && !failed.isDestroyed() && failed !== previous) failed.destroy();
    desktop.mainWindow = previous;
    desktop.currentSetup = previousSetup;
    configureHeaderSession(desktop.mainWindow?.webContents.session);
    restoreLocalSignup(previous);
    desktop.currentTargetUrl = previousUrl;
    activateDesktopMonitoring(previousUrl ?? undefined, previous.webContents.session);
    syncHostComputerAccess();
    // If setup was already closed (e.g. during a slow write), make the restored
    // session visible — otherwise macOS can be left with no shown window.
    if (desktop.setupWindow === null || desktop.setupWindow.isDestroyed()) {
      clearTimeout(desktop.warmWindowTimer);
      previous.show();
      previous.focus();
    }
    return "restored";
  }
  return "kept";
}
/** Best-effort restore of setup.json after a failed save that already wrote disk. */
async function rollbackSetupFile(userDataDir: string, previousSetup: DesktopSetup | null) {
  try {
    if (previousSetup !== null) await writeSetup(userDataDir, previousSetup);
    else await clearSetup(userDataDir);
  } catch {
    // Disk rollback is best-effort; callers already restored in-memory state when possible.
  }
}
/**
 * After a renderer crash around save: restore prior setup when possible, otherwise
 * drop the crashed first-run window so setup remains the only recovery surface.
 */
async function recoverFromCrashedSave(
  userDataDir: string,
  previousSetup: DesktopSetup | null,
  previousUrl: string | null,
): Promise<string> {
  const outcome = abandonPendingAppSwitch(previousSetup, previousUrl);
  await rollbackSetupFile(userDataDir, previousSetup);
  if (outcome === "kept") {
    if (desktop.mainWindow !== null && !desktop.mainWindow.isDestroyed())
      desktop.mainWindow.destroy();
    desktop.mainWindow = null;
    desktop.currentSetup = previousSetup;
    configureHeaderSession(undefined);
    desktop.currentTargetUrl = previousUrl;
    if (previousUrl) {
      const restored = await resolveSessionForTarget(previousUrl);
      activateDesktopMonitoring(previousUrl, restored.value);
    } else activateDesktopMonitoring(undefined);
  }
  const message =
    previousSetup !== null
      ? t(
          "Could not open that server. Renderer stopped. The previous instance was restored for the next launch.",
        )
      : t("Could not open that server. Renderer stopped.");
  showSetupWindow(message);
  return message;
}
// A second launch on Linux/Windows would rerun host-computer setup, overwrite
// the saved token and restart the local stack under the running instance.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = secondInstanceWindow(desktop.setupWindow, desktop.mainWindow);
    if (win === null) return;
    revealSecondInstanceWindow(win);
  });
}
let nativeQuitFinished = false;
let nativeQuitStarted = false;
app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  installSessionPermissions(session.defaultSession, permissionTarget);
  const userDataDir = app.getPath("userData");
  startDesktopLocale(
    await readUiLocale(userDataDir),
    app.getPreferredSystemLanguages()[0] ?? app.getLocale(),
  );
  createSplash(BrowserWindow, process.platform, import.meta.dirname, (url) =>
    shell.openExternal(url),
  );
  desktop.desktopUpdater = new DesktopUpdateController(
    updaterEnvironment,
    // Loaded only when a packaged build actually checks for updates.
    async () => {
      const module = await import("electron-updater");
      const updaters = module.default ?? module;
      // The AppImage launch environment takes precedence over the bundled package-type marker.
      const updater =
        updateMode === "signed-appimage" ? new updaters.AppImageUpdater() : updaters.autoUpdater;
      return updater as unknown as ElectronAutoUpdater;
    },
    undefined,
    () => {
      desktop.quitting = false;
    },
    // electron-updater's getFeedURL returns a deprecation message. Use the official signature URL.
    updateMode === "signed-appimage"
      ? ({ version, downloadedFile }) =>
          verifyDownloadedLinuxUpdate({ version, downloadedFile }, (url, signal) =>
            net.fetch(url, { signal }),
          )
      : undefined,
    confirmUpdateRestart,
  );
  const nativeBundle = nativeBundleDirectory({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  });
  const stackKind = selectDesktopStack({
    packaged: app.isPackaged,
    nativeBundlePresent: existsSync(path.join(nativeBundle, "manifest.json")),
  });
  followUpdateState(() => installApplicationMenu());
  const screenDriver = screenDriverRelease(process.platform);
  const screenPermissions: ScreenPermissionApi = {
    isTrustedAccessibilityClient: (prompt) =>
      systemPreferences.isTrustedAccessibilityClient(prompt),
    getMediaAccessStatus: (type) => systemPreferences.getMediaAccessStatus(type),
    requestScreenCapture: () =>
      desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 0, height: 0 } }),
  };
  function showComputerNotice(options: Electron.MessageBoxOptions) {
    const win = desktop.mainWindow;
    return win && !win.isDestroyed()
      ? dialog.showMessageBox(win, options)
      : dialog.showMessageBox(options);
  }
  const prepareComputerAccess = createComputerPermissionSetup({
    platform: process.platform,
    permissions: screenPermissions,
    showSetup: async (readyForRestart) => {
      const options: Electron.MessageBoxOptions = {
        type: "info",
        title: t("Mac app control"),
        message: readyForRestart ? t("Restart VNBot to finish setup") : t("Set up Mac app control"),
        detail: readyForRestart
          ? undefined
          : [
              t(
                "Commands already work. To use apps, allow Accessibility and Screen Recording for VNBot in System Settings, then restart VNBot.",
              ),
              t("If VNBot is already on in the list, switch it off and on again."),
            ].join("\n"),
        buttons: readyForRestart
          ? [t("Restart VNBot"), t("Not Now")]
          : [t("Open System Settings"), t("Restart VNBot"), t("Not Now")],
        defaultId: 0,
        cancelId: readyForRestart ? 1 : 2,
        noLink: true,
      };
      const { response } = await showComputerNotice(options);
      if (readyForRestart) return response === 0 ? "restart" : "later";
      return response === 0 ? "settings" : response === 1 ? "restart" : "later";
    },
    openSettings: () =>
      waitForComputerSetupReturn(app, () =>
        shell.openExternal("x-apple.systempreferences:com.apple.preference.security"),
      ),
    restart: () => {
      desktop.quitting = true;
      app.relaunch();
      app.quit();
    },
  });
  hostScreen =
    screenDriver &&
    createDesktopHostScreen({
      platform: process.platform,
      driver: screenDriverInstaller({
        dir: path.join(userDataDir, "screen-driver", "bin"),
        fetch: (url) => net.fetch(url),
        release: screenDriver,
        onDownloadFailure: () => {
          const options: Electron.MessageBoxOptions = {
            type: "warning",
            title: "VNBot",
            message: t(
              "VNBot could not download or verify its screen driver. Check your connection, allow the VNBot driver download if blocked, then try again.",
            ),
          };
          void bestEffort("show screen driver notice", showComputerNotice(options));
        },
      }),
      home: path.join(userDataDir, "screen-driver", "home"),
      permissions: screenPermissions,
      onMissingPermissions: () => {
        void bestEffort("prepare Mac app control", prepareComputerAccess());
      },
      locked: () => powerMonitor.getSystemIdleState(1) === "locked",
      fitImage: (png, maxDimension) => {
        const image = nativeImage.createFromBuffer(png);
        const { width, height } = image.getSize();
        if (!width || !height) return undefined;
        const fitted = image.resize(
          width >= height ? { width: maxDimension } : { height: maxDimension },
        );
        return { png: fitted.toPNG(), ...fitted.getSize() };
      },
    });
  try {
    desktop.hostComputer = await prepareHostComputer(userDataDir, stackKind, hostScreen);
  } catch {
    /* Local access fails closed; Docker remains available. */
  }
  desktop.userDevices = createUserDeviceAccess({
    userDataDir,
    cipher: deviceTokenCipher(),
    device: async () => ({
      name: await deviceName(),
      platform:
        process.platform === "win32" || process.platform === "linux" ? process.platform : "darwin",
    }),
    confirm: (host) => confirmRemoteComputerAccess(host),
    prepareAccess: prepareComputerAccess,
    // The app window's session carries the sign-in for that server; the token never reaches it.
    fetch: (url, init) =>
      (desktop.mainWindow && !desktop.mainWindow.isDestroyed()
        ? desktop.mainWindow.webContents.session
        : net
      ).fetch(url, {
        ...init,
        bypassCustomProtocolHandlers: true,
      }),
    connect: (origin, token, events) =>
      startUserDeviceClient({
        serverUrl: origin,
        token,
        root: path.join(userDataDir, "computers"),
        screen: hostScreen,
        ...events,
      }),
  });
  const userStackDir = stackDir(userDataDir);
  // Must exist before the stack controller: its lifecycle transitions refresh the stop item.
  const stopStackMenu = new StackStopMenuAvailability(() => installApplicationMenu());
  const publishStackState = (state: DesktopLocalStackState) => {
    setSplashProgress(state.phase === "preparing" ? state.message : null);
    if (desktop.setupWindow !== null && !desktop.setupWindow.isDestroyed()) {
      desktop.setupWindow.webContents.send("desktop.setup.stack.changed", state);
    }
    // A stack can start or stop without a server switch; its phase transitions refresh
    // the stop item.
    stopStackMenu.stackChanged(state.phase);
  };
  desktop.localStack =
    stackKind === "native"
      ? new NativeStackController({
          profile: userDataDir,
          notify: (body) => {
            if (Notification.isSupported()) new Notification({ title: "VNBot", body }).show();
          },
          bundle: nativeBundle,
          env: process.env,
          issuerPin: process.env.RAKAZO_IDENTITY_PIN,
          onState: publishStackState,
          hostComputer: desktop.hostComputer?.connection,
        })
      : new LocalStackController({
          hostComputer: desktop.hostComputer?.connection,
          platform: process.platform,
          env: process.env,
          exists: existsSync,
          run: runDocker,
          launchDockerApp: (binary) => launchDockerApp(process.platform, binary),
          stackDir: userStackDir,
          resourceDir: stackResourceDir({
            packaged: app.isPackaged,
            resourcesPath: process.resourcesPath,
            appPath: app.getAppPath(),
          }),
          localWebUrl:
            process.env.RAKAZO_LOCAL_WEB_URL?.trim() ||
            (await readStackWebUrl(userStackDir, LOCAL_WEB_URL)),
          imageTag: resolveImageTag({
            version: app.getVersion(),
            packaged: app.isPackaged,
            override: process.env.RAKAZO_IMAGE_TAG,
          }),
          probe: (url, signal, token) => probeManagedStack(url, token, signal),
          randomHex: (bytes) => randomBytes(bytes).toString("hex"),
          onState: publishStackState,
          // A confirmed reuse changes no phase; the menu must hear about it separately.
          onReuseConfirmed: () => stopStackMenu.reuseConfirmed(),
        });
  const settleLocalStack = async () => undefined;
  if (process.env.RAKAZO_DESKTOP_SMOKE === "1") {
    const code =
      desktop.localStack instanceof NativeStackController
        ? await runNativeSmoke({ stack: desktop.localStack, userDataDir })
        : 1;
    if (!(desktop.localStack instanceof NativeStackController)) {
      console.log("RAKAZO_DESKTOP_SMOKE fail startup");
    }
    nativeQuitFinished = true;
    app.exit(code);
    return;
  }
  desktop.currentSetup = await readSetup(userDataDir);
  const forceSetup = ["1", "picker"].includes(process.env.RAKAZO_FORCE_SETUP ?? "");
  const target = resolveStartupTarget({
    envUrl: process.env.RAKAZO_WEB_URL,
    saved: desktop.currentSetup,
    forceSetup,
  });
  if (process.env.RAKAZO_PERFORMANCE_CLEAR_CACHE === "1") {
    const cacheSessions = new Set<Session>([session.defaultSession]);
    if (target.kind === "app") {
      cacheSessions.add((await resolveSessionForTarget(target.url)).value);
    }
    await Promise.all(
      [...cacheSessions].flatMap((value) => [value.clearCache(), value.clearCodeCaches({})]),
    );
    markOnce("rk:main:caches-cleared");
  }

  const icon = developmentIcon();
  if (process.platform === "darwin" && icon) app.dock?.setIcon(icon);
  installApplicationMenu();
  const browserAuth = createBrowserAuthHandlers((target) => shell.openExternal(target));
  app.on("before-quit", browserAuth.cancelAll);
  handleIpc("desktop.oauth.open", browserAuth.open);
  handleIpc("desktop.oauth.openExternal", browserAuth.openExternalPage);
  handleIpc("desktop.oauth.cancel", browserAuth.cancel);
  // Signing an MCP server in again with another account starts from an empty
  // browser: no cookies, no cached login pages, no stored site data.
  handleIpc("desktop.mcpBrowser.clear", async (_event, serverId) => {
    const target = permissionTarget();
    if (!target || !isMcpOAuthServerId(serverId))
      throw new Error("Invalid sign-in browser request.");
    const browser = session.fromPartition(mcpOAuthPartition(target.url, serverId));
    await Promise.all([
      browser.clearStorageData(),
      browser.clearCache(),
      browser.clearAuthCache(),
      browser.clearCodeCaches({}),
    ]);
  });
  handleIpc(
    "desktop.computer.requestAccess",
    createComputerAccessHandler({
      persistHostChoice: () => persistHostChoice("this-mac"),
      installApplicationMenu,
      prepareAccess: prepareComputerAccess,
    }),
  );
  handleIpc("desktop.computer.retryIsolation", (event) => {
    if (!isManagedComputerRequest(event)) return;
    desktop.quitting = true;
    app.relaunch();
    app.quit();
  });
  handleIpc("desktop.computer.revokeAccess", async (event, intent) => {
    if (!isManagedComputerRequest(event)) return;
    if (intent === "switch-mode") await localComputerChoice.switchToIsolation();
    else await revokeLocalComputerAccess();
  });
  /** The remote server the app window shows; null for the local stack, or once the window moved on. */
  const remoteDeviceOrigin = (event: IpcCaller) =>
    sentFrom("app", event) ? remoteServerOrigin() : null;
  const deviceState = async (origin: string | null): Promise<RakazoDesktopDevice | null> => {
    const state = origin === null ? null : desktop.userDevices?.state(origin);
    return state ? { ...state, name: await deviceName() } : null;
  };
  handleIpc("desktop.device.state", (event) => deviceState(remoteDeviceOrigin(event)));
  handleIpc("desktop.device.setAllowed", async (event, allowed) => {
    const origin = remoteDeviceOrigin(event);
    if (origin === null || typeof allowed !== "boolean") return null;
    await desktop.userDevices?.setAllowed(origin, allowed);
    return deviceState(remoteDeviceOrigin(event));
  });
  handleIpc(
    "desktop.locale.set",
    createLocaleHandler((locale) => writeUiLocale(userDataDir, locale), installApplicationMenu),
  );
  handleIpc(
    "desktop.badge.set",
    createBadgeHandler((count) => app.setBadgeCount(count)),
  );
  if (process.platform === "darwin") {
    // Installed builds ship the helper as an extra resource; `pnpm build` compiles it for development.
    const helper = app.isPackaged
      ? path.join(process.resourcesPath, "speech", "rakazo-speech")
      : path.join(app.getAppPath(), "build", "speech", "rakazo-speech");
    const speech = createSystemSpeech(permissionTarget, (language) =>
      spawn(helper, [language], { stdio: "pipe" }),
    );
    handleIpc("desktop.speech.start", (event, language, session) =>
      speech.start(event, language, session),
    );
    handleIpc("desktop.speech.stop", (event, session) => speech.stop(event, session));
    handleIpc("desktop.speech.abort", (event, session) => speech.abort(event, session));
  }
  handleIpc(
    "desktop.clipboard.write",
    createClipboardHandler(permissionTarget, (text) => clipboard.writeText(text)),
  );
  handleIpc("desktop.passkeys.rpIds", () => passkeyRpIds);
  handleIpc("desktop.monitoring.enabled", () => reportsErrors);
  handleIpc("desktop.server.change", (event, destination) => {
    showSetupWindow(null, destination === "cloud" && isManagedComputerRequest(event));
  });
  registerWindowControls();
  handleIpc("desktop.diagnostics", async (event, retry) => {
    const stack = desktop.localStack;
    if (retry === true && stack instanceof NativeStackController) await stack.retryWorker();
    const local = stack instanceof NativeStackController ? await stack.diagnostics() : null;
    if (!sentFrom("app", event)) return null;
    return desktopDiagnostics(local, stack.state().phase === "failed");
  });
  const updateState = () => {
    const state = desktop.desktopUpdater.state();
    if (!manualLinuxUpdates) return state;
    return manualDebianUpdate
      ? { ...state, debianDownload: DEBIAN_DOWNLOAD_URL }
      : { ...state, message: t("Download the latest VNBot installer for Linux from vnbot.run.") };
  };
  handleIpc("desktop.update.state", updateState, updateState);
  handleIpc(
    "desktop.update.check",
    () => (manualLinuxUpdates ? updateState() : desktop.desktopUpdater.check(true)),
    updateState,
  );
  handleIpc("desktop.update.download", () => desktop.desktopUpdater.download(), updateState);
  handleIpc("desktop.update.install", () => installUpdate(), updateState);
  const issuerPin = process.env.RAKAZO_IDENTITY_PIN
    ? parseNativeIssuerPin(process.env.RAKAZO_IDENTITY_PIN)
    : undefined;
  const mailbox = issuerPin
    ? { authUrl: issuerPin.centralAuthUrl, origin: issuerPin.centralOrigin }
    : null;
  registerSetupIpc({
    userDataDir,
    appOpener,
    probeServer,
    configureHeaderSession,
    syncHostComputerAccess,
    commitPendingAppSwitch,
    abandonPendingAppSwitch,
    recoverFromCrashedSave,
    emailGate: mailbox !== null,
    sendSignInCode: async (email) =>
      mailbox === null ? "unreachable" : sendFirstRunCode(fetch, mailbox, email),
    proveMailbox: async (staged) =>
      mailbox === null ? "unreachable" : proveCentralMailbox(fetch, mailbox, staged),
    signInLocal: async (origin, staged) => {
      try {
        const request = localSignInRequest(origin, staged);
        const { value } = await resolveSessionForTarget(origin);
        await allowLocalSignupIn(value, true);
        const response = await value.fetch(request.url, request.init);
        return await firstRunResponse(response);
      } catch (error) {
        return classifyNetworkFailure(error, net.isOnline());
      }
    },
    stopStackLeftBehind: (previousMode) =>
      stopStackLeftBehind({
        mode: desktop.currentSetup?.mode,
        serverUrl: desktop.currentSetup?.serverUrl,
        previousMode,
        stack: desktop.localStack,
        rebuildMenu: () => installApplicationMenu(),
      }),
    settleLocalStack,
  });

  // Register before startup awaits so macOS dock clicks during probe/open are handled.
  app.on("activate", () => {
    if (desktop.setupWindow !== null && !desktop.setupWindow.isDestroyed()) {
      desktop.setupWindow.show();
      desktop.setupWindow.focus();
      return;
    }
    if (desktop.mainWindow !== null && !desktop.mainWindow.isDestroyed()) {
      clearTimeout(desktop.warmWindowTimer);
      desktop.mainWindow.show();
      desktop.mainWindow.focus();
      return;
    }
    if (appOpener.busy()) return;
    if (desktop.currentTargetUrl === null) showSetupWindow(desktop.setupError);
    else
      void appOpener.open(desktop.currentTargetUrl).then((opened) => {
        if (opened) commitPendingAppSwitch();
      });
  });

  const nativeFirstRun =
    desktop.localStack instanceof NativeStackController &&
    !forceSetup &&
    (target.kind === "setup" ||
      (target.source === "saved" && desktop.currentSetup?.mode === "new"));
  if (nativeFirstRun) {
    const state = await desktop.localStack.start();
    if (state.phase === "ready") {
      const opened = await openFirstRunLocalStack({
        url: desktop.localStack.webUrl(),
        getSetup: () => desktop.currentSetup,
        setSetup: (setup) => {
          desktop.currentSetup = setup;
        },
        open: (nextUrl) => appOpener.open(nextUrl),
        persist: (setup) => writeSetup(userDataDir, setup),
        onRollback: syncHostComputerAccess,
      });
      if (opened) {
        commitPendingAppSwitch();
        destroySetupWindow();
      } else {
        showSetupWindow(state.message);
      }
    } else {
      noteDiagnosticError("local-startup");
      showSetupWindow(state.message);
    }
  } else if (target.kind === "setup") {
    showSetupWindow();
  } else if (target.source === "saved" && desktop.currentSetup?.mode === "new") {
    const managedUrl = managedLocalOpenUrl(target.url, desktop.localStack.webUrl());
    const managedStackReady =
      managedUrl !== null ? await desktop.localStack.matchesDesiredStack() : false;
    if (managedStackReady && managedUrl !== null) {
      if (await appOpener.open(managedUrl)) {
        commitPendingAppSwitch();
        destroySetupWindow();
      }
    } else {
      // Missing, stale, foreign, or owned by another process: reconcile the
      // app-managed stack before any API or computer traffic is allowed.
      void desktop.localStack.start();
      showSetupWindow();
    }
  } else if (target.source !== "env") {
    const reachability = await probeServer(target.url, undefined, desktop.currentSetup?.headers);
    if (reachability.ok) {
      if (await appOpener.open(target.url)) {
        commitPendingAppSwitch();
        destroySetupWindow();
      }
    } else {
      // An unreachable first-launch Cloud lands in setup, where the other servers are.
      showSetupWindow(
        target.source === "saved"
          ? t("Could not reconnect to the saved server. {detail}", {
              detail: reachability.error ?? "",
            })
          : (reachability.error ?? null),
      );
    }
  } else {
    if (await appOpener.open(target.url)) {
      commitPendingAppSwitch();
      destroySetupWindow();
    }
  }
});
app.on("window-all-closed", () => {
  // A hidden session probe (defaultSessionHasOriginData) can be the only window
  // during startup; its teardown must not quit the app.
  if (desktop.liveProbeWindows > 0) return;
  if (process.platform !== "darwin") app.quit();
});
app.on("quit", (_event, exitCode) => {
  if (exitCode === 0 && process.env.RAKAZO_DESKTOP_SMOKE !== "1") {
    desktop.desktopUpdater?.installOnQuit();
  }
});
app.on("before-quit", (event) => {
  desktop.quitting = true;
  // Server processes this app runs itself stop with it; quit again once they have.
  if (
    !nativeQuitFinished &&
    desktop.localStack instanceof NativeStackController &&
    desktop.localStack.hasProcesses()
  ) {
    event.preventDefault();
    if (!nativeQuitStarted) {
      nativeQuitStarted = true;
      void desktop.localStack.stop().finally(() => {
        nativeQuitFinished = true;
        app.quit();
      });
    }
    return;
  }
  clearTimeout(desktop.warmWindowTimer);
  // Docker containers keep running. Native children must exit before the profile is released.
  desktop.hostComputer?.activate(false);
  void desktop.hostComputer?.close();
  desktop.userDevices?.close();
  void hostScreen?.close();
  if (!(desktop.localStack instanceof NativeStackController)) desktop.localStack?.abort();
});
