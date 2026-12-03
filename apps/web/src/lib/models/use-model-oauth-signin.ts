import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type {
  AnalyticsModelSignInStep,
  ModelCredential,
  ModelOAuthBegin,
  ModelSignInCancelReason,
  SettingsScope,
  ThinkingLevel,
} from "@rakazo/contracts";
import { cancelModelOAuthAttempt, finishModelOAuthAttempt } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useEffect, useRef, useState } from "react";
import { writeClipboard } from "../copy-text";
import {
  analyticsSurface,
  desktopBridge,
  oauthPageOf,
  oauthStateOf,
  onDesktopOAuthCallback,
} from "../platform/desktop";
import { useSpaceRpc } from "../query/space-rpc";
import { errorText } from "../query/user-error";
import { waitForModelOAuth } from "./model-auth";

export type ModelOAuthSignInBegin = {
  provider: string;
  /** The connection to sign in again; null adds another. */
  credentialId?: string | null;
  modelId?: string;
  thinkingLevel?: ThinkingLevel | null;
  makeDefault?: boolean;
  /** Where makeDefault sets the main model. */
  scope?: SettingsScope;
  label?: string;
};

/**
 * Shared subscription sign-in lifecycle for desktop loopback capture and the
 * paste fallback. Preserves attempt-owned capture unsubscribe and submitting
 * guards so cancel-and-retry cannot drop a newer callback.
 */
export function useModelOAuthSignIn(options: {
  /** `saved` is the connection the sign-in saved, with the model it runs. */
  onFinished: (controller: AbortController, saved: ModelCredential) => void | Promise<void>;
  onError: (message: string) => void;
  onClearError?: () => void;
}) {
  const rpc = useSpaceRpc();
  const { onFinished, onError, onClearError } = options;
  const [oauth, setOauth] = useState<ModelOAuthBegin | null>(null);
  const [pasteCode, setPasteCode] = useState("");
  const [oauthPending, setOauthPending] = useState(false);
  const oauthAbortRef = useRef<AbortController | null>(null);
  const oauthLoginIdRef = useRef<string | null>(null);
  const stopReason = useRef(new WeakMap<AbortController, ModelSignInCancelReason>()).current;
  const openingRef = useRef<ModelOAuthBegin | null>(null);
  const oauthCodeSubmittingRef = useRef(false);
  const expiredLoginIdRef = useRef<string | null>(null);
  const oauthCaptureRef = useRef<(() => void) | null>(null);
  const reportedStepsRef = useRef(new Set<string>());
  const onFinishedRef = useRef(onFinished);
  const onErrorRef = useRef(onError);
  const onClearErrorRef = useRef(onClearError);
  onFinishedRef.current = onFinished;
  onErrorRef.current = onError;
  onClearErrorRef.current = onClearError;

  /** Tells the server a step only this app sees, once per sign-in. A caller that waits
   *  before reporting names the sign-in it began with, so a newer one never inherits it. */
  function reportSignInStep(
    step: AnalyticsModelSignInStep,
    loginId: string | null = oauthLoginIdRef.current,
  ) {
    const key = `${loginId}:${step}`;
    if (!loginId || reportedStepsRef.current.has(key)) return;
    reportedStepsRef.current.add(key);
    void bestEffort("report model sign-in step", rpc.analytics.modelSignInStep({ loginId, step }));
  }

  function releaseOAuthCapture(expected?: (() => void) | null) {
    if (expected !== undefined && oauthCaptureRef.current !== expected) return;
    oauthCaptureRef.current?.();
    oauthCaptureRef.current = null;
  }

  /** Stops the sign-in in progress; `reason` says why for measurement only. */
  function cancelOAuthAttempt(reason: ModelSignInCancelReason = "cancelled", resetState = true) {
    if (oauthAbortRef.current) stopReason.set(oauthAbortRef.current, reason);
    releaseOAuthCapture();
    oauthCodeSubmittingRef.current = false;
    const loginId = oauthLoginIdRef.current;
    oauthLoginIdRef.current = null;
    cancelModelOAuthAttempt(oauthAbortRef, () => {
      if (resetState) {
        setOauth(null);
        setOauthPending(false);
      }
    });
    if (loginId) endLogin(loginId, reason);
  }

  function endLogin(loginId: string, reason: ModelSignInCancelReason) {
    void bestEffort("end model sign-in", rpc.models.cancelOAuth({ loginId, reason }));
  }

  function isCurrent(login: ModelOAuthBegin, controller: AbortController | null) {
    return (
      controller !== null &&
      !controller.signal.aborted &&
      oauthAbortRef.current === controller &&
      oauthLoginIdRef.current === login.loginId
    );
  }

  async function finishSubscriptionSignIn(login: ModelOAuthBegin, controller: AbortController) {
    await waitForModelOAuth(login, controller.signal, rpc);
    if (controller.signal.aborted) return;
    const saved = await rpc.models.finishOAuth(
      { loginId: login.loginId },
      { signal: controller.signal },
    );
    if (controller.signal.aborted) return;
    oauthLoginIdRef.current = null;
    setOauth(null);
    // Keep post-connect UI work outside the OAuth try/catch so a refresh failure
    // is not reported as a failed sign-in (finishOAuth already persisted).
    try {
      await onFinishedRef.current(controller, saved);
    } catch (err) {
      if (controller.signal.aborted) return;
      onErrorRef.current(errorText(err, "Connected, but could not refresh"));
    }
  }

  async function submitOAuthCode(captured?: string, login?: ModelOAuthBegin) {
    const attempt = login ?? oauth;
    if (attempt?.mode !== "auth-url" || oauthCodeSubmittingRef.current) return;
    const controller = oauthAbortRef.current;
    const capture = oauthCaptureRef.current;
    const code = (captured ?? pasteCode).trim();
    if (!controller || !code || !isCurrent(attempt, controller)) return;
    oauthCodeSubmittingRef.current = true;
    setPasteCode("");
    onClearErrorRef.current?.();
    let submitted = false;
    let retryable = false;
    try {
      await rpc.models.submitOAuthCode(
        { loginId: attempt.loginId, code },
        { signal: controller.signal },
      );
      submitted = true;
      await finishSubscriptionSignIn(attempt, controller);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (expiredLoginIdRef.current === attempt.loginId) {
        cancelOAuthAttempt("interrupted");
        onErrorRef.current(t`This code expired. Start again.`);
        return;
      }
      if (submitted) {
        oauthLoginIdRef.current = null;
        setOauth(null);
        endLogin(attempt.loginId, "interrupted");
      } else {
        retryable = true;
        setPasteCode(code);
      }
      onErrorRef.current(errorText(err, "Could not finish sign-in"));
    } finally {
      // A cancelled attempt may already have started another sign-in; do not clear
      // its submitting guard or the newer desktop callback is dropped.
      if (oauthAbortRef.current === controller) {
        oauthCodeSubmittingRef.current = false;
      }
      if (!retryable && oauthAbortRef.current === controller) {
        // Only drop this attempt's listener — a newer sign-in may already own the ref.
        releaseOAuthCapture(capture);
        finishModelOAuthAttempt(oauthAbortRef, controller, () => setOauthPending(false));
      }
    }
  }

  function nativeOpener(login: ModelOAuthBegin) {
    const page = oauthPageOf(login.verificationUri);
    const browser = desktopBridge()?.oauth;
    if (page?.kind === "loopback") return browser?.open;
    if (page?.kind === "external") return browser?.openExternal;
    return undefined;
  }

  async function openPage(login: ModelOAuthBegin, controller: AbortController) {
    const open = nativeOpener(login);
    if (!open || !isCurrent(login, controller) || openingRef.current === login) return;
    openingRef.current = login;
    try {
      await open(login.verificationUri);
      // An authorized provider may have returned its code before the shell call settled.
      if (!controller.signal.aborted) reportSignInStep("page_opened", login.loginId);
    } finally {
      if (openingRef.current === login) openingRef.current = null;
    }
  }

  function browserOpenFailed(login: ModelOAuthBegin) {
    const codePage = oauthPageOf(login.verificationUri)?.kind === "external";
    if (i18n.locale === "vi") {
      return codePage
        ? "Không thể mở trình duyệt. Hãy sao chép liên kết rồi mở trong trình duyệt."
        : "Không thể mở trang đăng nhập. Hãy đóng các phiên đăng nhập khác rồi thử lại.";
    }
    return codePage
      ? t`Could not open your browser. Copy the sign-in link and open it in your browser.`
      : t`Could not open browser sign-in. Close other sign-in attempts and start again.`;
  }

  async function reopenOAuthPage() {
    const controller = oauthAbortRef.current;
    if (!oauth || !controller || !isCurrent(oauth, controller) || openingRef.current === oauth)
      return;
    onClearErrorRef.current?.();
    try {
      await openPage(oauth, controller);
    } catch {
      if (isCurrent(oauth, controller) && !oauthCodeSubmittingRef.current)
        onErrorRef.current(browserOpenFailed(oauth));
    }
  }

  async function copyOAuthLink() {
    const login = oauth;
    const page = login && oauthPageOf(login.verificationUri);
    const controller = oauthAbortRef.current;
    if (!login || page?.kind !== "external" || !isCurrent(login, controller)) return false;
    onClearErrorRef.current?.();
    const copied = await writeClipboard(page.url.href, () => isCurrent(login, controller));
    if (!isCurrent(login, controller)) return false;
    if (!copied) onErrorRef.current(t`Could not copy the link.`);
    return copied;
  }

  async function startSubscriptionSignIn(begin: ModelOAuthSignInBegin) {
    if (oauthAbortRef.current) cancelOAuthAttempt("replaced");
    reportedStepsRef.current.clear();
    expiredLoginIdRef.current = null;
    onClearErrorRef.current?.();
    setOauthPending(true);
    const controller = new AbortController();
    oauthAbortRef.current = controller;
    const browser = desktopBridge()?.oauth;
    let waitingForCode = false;
    try {
      const beginRequest = async (codePage: boolean) => {
        const login = await rpc.models.beginOAuth(
          {
            provider: begin.provider,
            ...(begin.credentialId !== undefined ? { credentialId: begin.credentialId } : {}),
            modelId: begin.modelId,
            thinkingLevel: begin.thinkingLevel,
            makeDefault: begin.makeDefault,
            ...(begin.scope ? { scope: begin.scope } : {}),
            label: begin.label,
            codePage,
            surface: analyticsSurface(),
          },
          { signal: controller.signal },
        );
        if (controller.signal.aborted) {
          endLogin(login.loginId, stopReason.get(controller) ?? "interrupted");
          return null;
        }
        oauthLoginIdRef.current = login.loginId;
        if (!oauthPageOf(login.verificationUri))
          throw new Error(t`Could not open the sign-in page. Try again.`);
        return login;
      };
      let login = await beginRequest(!browser?.open);
      if (!login || !isCurrent(login, controller)) return;
      setPasteCode("");
      setOauth(login);
      if (login.mode === "auth-url") {
        if (browser?.open && oauthPageOf(login.verificationUri)?.kind === "loopback") {
          const capturedLogin = login;
          let callbackReceived = false;
          const unsubscribe = onDesktopOAuthCallback((code) => {
            if (!isCurrent(capturedLogin, controller)) return;
            callbackReceived = true;
            void submitOAuthCode(code, capturedLogin);
          }, oauthStateOf(capturedLogin.verificationUri));
          oauthCaptureRef.current = () => {
            unsubscribe();
            void bestEffort(
              "cancel desktop model sign-in",
              browser.cancel?.(capturedLogin.verificationUri),
            );
          };
          try {
            await openPage(capturedLogin, controller);
          } catch {
            if (!isCurrent(capturedLogin, controller)) return;
            if (!callbackReceived && !oauthCodeSubmittingRef.current) {
              releaseOAuthCapture();
              endLogin(capturedLogin.loginId, "replaced");
              oauthLoginIdRef.current = null;
              setOauth(null);
              login = await beginRequest(true);
              if (!login || !isCurrent(login, controller)) return;
              if (
                login.mode !== "auth-url" ||
                oauthPageOf(login.verificationUri)?.kind !== "external"
              )
                throw new Error(browserOpenFailed(capturedLogin));
              setPasteCode("");
              setOauth(login);
            }
          }
          if (!isCurrent(login, controller)) return;
        }
        if (oauthPageOf(login.verificationUri)?.kind === "external" && browser?.openExternal) {
          try {
            await openPage(login, controller);
          } catch {
            if (!isCurrent(login, controller)) return;
            if (!oauthCodeSubmittingRef.current) onErrorRef.current(browserOpenFailed(login));
          }
        }
        if (!isCurrent(login, controller)) return;
      }
      waitingForCode = login.mode === "auth-url";
      if (!waitingForCode) await finishSubscriptionSignIn(login, controller);
    } catch (err) {
      if (controller.signal.aborted) return;
      const loginId = oauthLoginIdRef.current;
      oauthLoginIdRef.current = null;
      if (loginId) endLogin(loginId, "interrupted");
      onErrorRef.current(errorText(err, "Could not start sign-in"));
      setOauth(null);
    } finally {
      if (!waitingForCode) {
        if (oauthAbortRef.current === controller) releaseOAuthCapture();
        finishModelOAuthAttempt(oauthAbortRef, controller, () => setOauthPending(false));
      }
    }
  }

  // Nothing asks the server about a code waiting to be pasted, so the card ends on the code's
  // own clock. A device code's expiry arrives with its status.
  useTimeout(
    () => {
      if (!oauth || oauthLoginIdRef.current !== oauth.loginId) return;
      if (oauthCodeSubmittingRef.current) {
        expiredLoginIdRef.current = oauth.loginId;
        return;
      }
      cancelOAuthAttempt("interrupted");
      onErrorRef.current(t`This code expired. Start again.`);
    },
    oauth?.mode === "auth-url" ? oauth.expiresInSeconds * 1000 : null,
    oauth?.loginId,
  );

  useEffect(() => () => cancelOAuthAttempt("left", false), []);

  return {
    oauth,
    pasteCode,
    setPasteCode,
    oauthPending,
    cancelOAuthAttempt,
    reportSignInStep,
    reopenOAuthPage: oauth && nativeOpener(oauth) ? reopenOAuthPage : undefined,
    copyOAuthLink:
      oauth && desktopBridge() && oauthPageOf(oauth.verificationUri)?.kind === "external"
        ? copyOAuthLink
        : undefined,
    startSubscriptionSignIn,
    submitOAuthCode,
  };
}
