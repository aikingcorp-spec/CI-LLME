// @vitest-environment jsdom
import { deferred } from "@rakazo/core/test-async";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useModelOAuthSignIn } from "./use-model-oauth-signin";

const models = vi.hoisted(() => ({
  beginOAuth: vi.fn(),
  cancelOAuth: vi.fn(),
  submitOAuthCode: vi.fn(),
  finishOAuth: vi.fn(),
}));
const analytics = vi.hoisted(() => ({ modelSignInStep: vi.fn() }));
vi.mock("../query/space-rpc", () => ({ useSpaceRpc: () => ({ models, analytics }) }));
function setDesktop(oauth: object) {
  Object.defineProperty(window, "rakazoDesktop", { configurable: true, value: { oauth } });
}
const waitForModelOAuth = vi.hoisted(() =>
  vi.fn(
    (_login: unknown, signal: AbortSignal) =>
      new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      ),
  ),
);
vi.mock("./model-auth", () => ({ waitForModelOAuth }));

const verificationUri = "https://example.test/device";
let latest: ReturnType<typeof useModelOAuthSignIn>;
let root: Root;
let container: HTMLDivElement;
const onError = vi.fn();
function Harness() {
  latest = useModelOAuthSignIn({ onFinished: vi.fn(), onError });
  return null;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  models.beginOAuth.mockResolvedValue({
    mode: "device-code",
    loginId: "login",
    verificationUri,
    userCode: "ABCD-1234",
    expiresInSeconds: 300,
  });
  models.cancelOAuth.mockResolvedValue(undefined);
  analytics.modelSignInStep.mockResolvedValue({ ok: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Harness />));
});
afterEach(() => {
  delete window.rakazoDesktop;
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("leaves a link sign-in's page to the person's click, since a tab opened later is blocked", async () => {
  models.beginOAuth.mockResolvedValue({
    mode: "auth-url",
    loginId: "login",
    verificationUri,
    expiresInSeconds: 300,
  });
  const open = vi.spyOn(window, "open");
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  expect(open).not.toHaveBeenCalled();
  expect(latest.oauth).toMatchObject({ mode: "auth-url", verificationUri });
  expect(onError).not.toHaveBeenCalled();
  expect(models.beginOAuth.mock.calls[0]?.[0]).toMatchObject({ surface: "web", codePage: true });
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();
});

it("asks for a code page on a desktop that cannot open the browser itself", async () => {
  setDesktop({ onCallback: () => () => undefined });
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  expect(models.beginOAuth.mock.calls[0]?.[0]).toMatchObject({ codePage: true });
});

it("shows a device code before its page opens, leaving the opening to the person", async () => {
  const open = vi.spyOn(window, "open");
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  expect(open).not.toHaveBeenCalled();
  expect(latest.oauth).toMatchObject({ userCode: "ABCD-1234", verificationUri });
  expect(onError).not.toHaveBeenCalled();
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();

  // The person opens the link and copies the code themselves; each is told once.
  act(() => {
    latest.reportSignInStep("page_opened");
    latest.reportSignInStep("code_copied");
    latest.reportSignInStep("code_copied");
  });
  expect(analytics.modelSignInStep.mock.calls).toEqual([
    [{ loginId: "login", step: "page_opened" }],
    [{ loginId: "login", step: "code_copied" }],
  ]);
});

it("ends a code waiting to be pasted when it expires, and says so", async () => {
  vi.useFakeTimers();
  try {
    models.beginOAuth.mockResolvedValue({
      mode: "auth-url",
      loginId: "login",
      verificationUri,
      expiresInSeconds: 300,
    });
    vi.spyOn(window, "open").mockReturnValue(null);
    await act(async () => {
      void latest.startSubscriptionSignIn({ provider: "subscription" });
    });
    expect(latest.oauth).toMatchObject({ mode: "auth-url" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(299_999);
    });
    expect(onError).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(onError).toHaveBeenCalledExactlyOnceWith("This code expired. Start again.");
    expect(latest.oauth).toBeNull();
    expect(models.cancelOAuth).toHaveBeenCalledExactlyOnceWith({
      loginId: "login",
      reason: "interrupted",
    });
  } finally {
    vi.useRealTimers();
  }
});

it("tells the server why a sign-in stopped: Cancel, a newer choice, or leaving", async () => {
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  act(() => latest.cancelOAuthAttempt());
  expect(latest.oauth).toBeNull();

  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  act(() => latest.cancelOAuthAttempt("replaced"));

  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  act(() => root.unmount());
  root = createRoot(container);

  expect(models.cancelOAuth.mock.calls).toEqual([
    [{ loginId: "login", reason: "cancelled" }],
    [{ loginId: "login", reason: "replaced" }],
    [{ loginId: "login", reason: "left" }],
  ]);
});

it("tells the server a sign-in the app gave up on was interrupted, not cancelled", async () => {
  waitForModelOAuth.mockRejectedValueOnce(new Error("Sign-in timed out"));
  await act(async () => {
    await latest.startSubscriptionSignIn({ provider: "subscription" });
  });

  expect(onError).toHaveBeenCalledWith("Sign-in timed out");
  expect(models.cancelOAuth.mock.calls).toEqual([[{ loginId: "login", reason: "interrupted" }]]);
});

const loopbackUri =
  "https://provider.example.com/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A53692%2Fcallback&state=s1";
const codePageUri =
  "https://provider.example.com/authorize?redirect_uri=https%3A%2F%2Fprovider.example.com%2Fcode&state=s2";
const loopbackLogin = {
  mode: "auth-url",
  loginId: "loopback-login",
  verificationUri: loopbackUri,
  expiresInSeconds: 900,
};
const codePageLogin = {
  ...loopbackLogin,
  loginId: "code-page-login",
  verificationUri: codePageUri,
};

it("replaces a failed loopback attempt and records a browser open only after native confirmation", async () => {
  const open = vi.fn().mockRejectedValue(new Error("Could not bind port"));
  const openExternal = vi
    .fn()
    .mockRejectedValueOnce(new Error("No browser"))
    .mockResolvedValue(undefined);
  const cancel = vi.fn().mockResolvedValue(undefined);
  const unsubscribe = vi.fn();
  setDesktop({ open, openExternal, cancel, onCallback: () => unsubscribe });
  models.beginOAuth.mockResolvedValueOnce(loopbackLogin).mockResolvedValueOnce(codePageLogin);
  const windowOpen = vi.spyOn(window, "open");

  await act(async () => latest.startSubscriptionSignIn({ provider: "anthropic" }));

  expect(models.beginOAuth.mock.calls.map(([input]) => input)).toEqual([
    expect.objectContaining({ provider: "anthropic", codePage: false, surface: "desktop" }),
    expect.objectContaining({ provider: "anthropic", codePage: true, surface: "desktop" }),
  ]);
  expect(open).toHaveBeenCalledExactlyOnceWith(loopbackUri);
  expect(cancel).toHaveBeenCalledExactlyOnceWith(loopbackUri);
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(models.cancelOAuth).toHaveBeenCalledExactlyOnceWith({
    loginId: loopbackLogin.loginId,
    reason: "replaced",
  });
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(codePageUri);
  expect(windowOpen).not.toHaveBeenCalled();
  expect(latest.oauth).toEqual(codePageLogin);
  expect(onError).toHaveBeenCalledWith(expect.stringContaining("Copy the sign-in link"));
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();

  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await act(async () => {
    expect(await latest.copyOAuthLink?.()).toBe(true);
    await latest.reopenOAuthPage?.();
    await latest.reopenOAuthPage?.();
  });
  expect(writeText).toHaveBeenCalledExactlyOnceWith(codePageUri);
  expect(openExternal).toHaveBeenCalledTimes(3);
  expect(analytics.modelSignInStep).toHaveBeenCalledExactlyOnceWith({
    loginId: codePageLogin.loginId,
    step: "page_opened",
  });
});

it("opens a server-provided code page without registering a loopback callback", async () => {
  const open = vi.fn();
  const openExternal = vi.fn().mockResolvedValue(undefined);
  const onCallback = vi.fn();
  setDesktop({ open, openExternal, onCallback });
  models.beginOAuth.mockResolvedValueOnce(codePageLogin);

  await act(async () => latest.startSubscriptionSignIn({ provider: "anthropic" }));

  expect(open).not.toHaveBeenCalled();
  expect(onCallback).not.toHaveBeenCalled();
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(codePageUri);
  expect(latest.oauth).toEqual(codePageLogin);
  expect(onError).not.toHaveBeenCalled();
});

it("cancels a late fallback response and ignores the old callback during a newer login", async () => {
  const fallback = deferred<typeof codePageLogin>();
  const replacement = {
    ...loopbackLogin,
    loginId: "new-login",
    verificationUri: loopbackUri.replace("s1", "s3"),
  };
  const register = vi
    .fn<(listener: (callback: { code: string; state: string }) => void) => () => void>()
    .mockReturnValue(() => undefined);
  const open = vi.fn().mockRejectedValueOnce(new Error("Busy")).mockResolvedValue(undefined);
  const openExternal = vi.fn().mockResolvedValue(undefined);
  setDesktop({ open, openExternal, onCallback: register });
  models.beginOAuth
    .mockResolvedValueOnce(loopbackLogin)
    .mockReturnValueOnce(fallback.promise)
    .mockResolvedValueOnce(replacement);
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "anthropic" });
  });
  expect(models.beginOAuth).toHaveBeenCalledTimes(2);
  await act(async () => latest.startSubscriptionSignIn({ provider: "anthropic" }));
  await act(async () => {
    fallback.resolve(codePageLogin);
    register.mock.calls[0]?.[0]({ code: "old", state: "s1" });
    register.mock.calls[1]?.[0]({ code: "wrong-state", state: "s1" });
  });

  expect(latest.oauth).toEqual(replacement);
  expect(models.submitOAuthCode).not.toHaveBeenCalled();
  expect(openExternal).not.toHaveBeenCalled();
  expect(models.cancelOAuth).toHaveBeenCalledWith({
    loginId: codePageLogin.loginId,
    reason: "replaced",
  });
});

it("submits a matching desktop callback that arrives while the browser is opening", async () => {
  const launch = deferred<void>();
  const register = vi
    .fn<(listener: (callback: { code: string; state: string }) => void) => () => void>()
    .mockReturnValue(() => undefined);
  setDesktop({ open: () => launch.promise, onCallback: register });
  models.beginOAuth.mockResolvedValueOnce(loopbackLogin);
  models.submitOAuthCode.mockResolvedValueOnce(undefined);
  waitForModelOAuth.mockResolvedValueOnce(undefined);
  models.finishOAuth.mockResolvedValueOnce({ id: "credential" });
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "anthropic" });
  });
  await act(async () => {
    register.mock.calls[0]?.[0]({ code: "example-code", state: "s1" });
  });
  expect(models.submitOAuthCode).toHaveBeenCalledExactlyOnceWith(
    { loginId: loopbackLogin.loginId, code: "example-code#s1" },
    expect.anything(),
  );
  expect(models.finishOAuth).toHaveBeenCalledExactlyOnceWith(
    { loginId: loopbackLogin.loginId },
    expect.anything(),
  );
  await act(async () => {
    launch.resolve();
  });
  expect(latest.oauth).toBeNull();
  expect(onError).not.toHaveBeenCalled();
  expect(analytics.modelSignInStep).toHaveBeenCalledExactlyOnceWith({
    loginId: loopbackLogin.loginId,
    step: "page_opened",
  });
});

it("keeps an unsafe authorize URL away from the browser and clipboard", async () => {
  const openExternal = vi.fn();
  setDesktop({ openExternal });
  models.beginOAuth.mockResolvedValueOnce({
    ...codePageLogin,
    verificationUri: "javascript:alert(1)",
  });

  await act(async () => latest.startSubscriptionSignIn({ provider: "anthropic" }));

  expect(openExternal).not.toHaveBeenCalled();
  expect(latest.oauth).toBeNull();
  expect(latest.copyOAuthLink).toBeUndefined();
  expect(models.cancelOAuth).toHaveBeenCalledExactlyOnceWith({
    loginId: codePageLogin.loginId,
    reason: "interrupted",
  });
});

it("ignores a late browser completion and stale controls after cancellation", async () => {
  const launch = deferred<void>();
  const openExternal = vi.fn(() => launch.promise);
  setDesktop({ openExternal });
  models.beginOAuth.mockResolvedValueOnce(codePageLogin);
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "anthropic" });
  });
  const stale = latest;
  act(() => latest.cancelOAuthAttempt());
  await act(async () => {
    launch.resolve();
    expect(await stale.copyOAuthLink?.()).toBe(false);
    await stale.reopenOAuthPage?.();
  });
  expect(openExternal).toHaveBeenCalledOnce();
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
  expect(latest.oauth).toBeNull();
});

it("does not offer a fallback link that still points at the unavailable loopback port", async () => {
  const open = vi.fn().mockRejectedValue(new Error("Port unavailable"));
  const openExternal = vi.fn();
  setDesktop({ open, openExternal, onCallback: () => () => undefined });
  models.beginOAuth.mockResolvedValueOnce(loopbackLogin).mockResolvedValueOnce({
    ...loopbackLogin,
    loginId: "fallback-login",
  });

  await act(async () => latest.startSubscriptionSignIn({ provider: "openai-codex" }));

  expect(open).toHaveBeenCalledOnce();
  expect(openExternal).not.toHaveBeenCalled();
  expect(latest.oauth).toBeNull();
  expect(latest.copyOAuthLink).toBeUndefined();
  expect(onError).toHaveBeenCalledWith(expect.stringContaining("start again"));
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();
  expect(models.cancelOAuth).toHaveBeenCalledWith({
    loginId: "fallback-login",
    reason: "interrupted",
  });
});

it("drops a paste-back link when its code expires during an unsuccessful submission", async () => {
  vi.useFakeTimers();
  try {
    const submitted = deferred();
    models.beginOAuth.mockResolvedValueOnce({ ...codePageLogin, expiresInSeconds: 5 });
    models.submitOAuthCode.mockReturnValueOnce(submitted.promise);
    await act(async () => latest.startSubscriptionSignIn({ provider: "anthropic" }));
    act(() => latest.setPasteCode("example-code"));
    await act(async () => {
      void latest.submitOAuthCode();
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(latest.oauth).not.toBeNull();

    await act(async () => submitted.reject(new Error("Code refused")));
    expect(latest.oauth).toBeNull();
    expect(onError).toHaveBeenCalledWith("This code expired. Start again.");
  } finally {
    vi.useRealTimers();
  }
});
