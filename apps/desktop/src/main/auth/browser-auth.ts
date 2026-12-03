import type { Server } from "node:http";
import { createServer } from "node:http";
import type { RakazoDesktopOAuthCallback } from "@rakazo/contracts";
import { t } from "../i18n.js";
import type { IpcCaller, IpcHandler } from "../ipc/ipc.js";
import { sentFrom } from "../ipc/ipc.js";
import { LOOPBACK_HOSTS, mcpLoopbackRefusalFrom } from "./oauth-callback.js";

function secureAuthorizationUrl(rawUrl: string) {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Sign-in requires an HTTPS URL.");
  }
  return url;
}

function loopbackTarget(url: URL) {
  const redirects = url.searchParams.getAll("redirect_uri");
  if (redirects.length === 0) return null;
  const redirect = redirects[0];
  const state = url.searchParams.get("state");
  if (redirects.length !== 1 || !redirect || !state) {
    throw new Error("Sign-in requires a loopback redirect and state.");
  }
  const callback = new URL(redirect);
  if (
    callback.protocol !== "http:" ||
    !LOOPBACK_HOSTS.has(callback.hostname) ||
    callback.username ||
    callback.password ||
    callback.search ||
    callback.hash ||
    Number(callback.port) < 1024
  ) {
    throw new Error("Sign-in requires a loopback redirect and state.");
  }
  return { callback, state };
}

/** Native transport only: providers still own PKCE, token exchange and persistence. */
export async function openBrowserAuth(
  authorizationUrl: string,
  options: {
    signal: AbortSignal;
    openExternal: (url: string) => Promise<unknown>;
    onCallback: (callback: RakazoDesktopOAuthCallback) => void;
    onClose?: () => void;
    onClosing?: (done: Promise<void>) => void;
  },
): Promise<void> {
  const url = secureAuthorizationUrl(authorizationUrl);
  const loopback = loopbackTarget(url);
  const servers: Server[] = [];
  let binding: Promise<void> | undefined;
  let ready = false;
  let closing: Promise<void> | undefined;
  const close = () => {
    if (closing) return;
    options.signal.removeEventListener("abort", close);
    const closeServers = async () => {
      await Promise.all(
        servers.map(
          (server) =>
            new Promise<void>((resolve) => {
              server.close(() => resolve());
              server.closeAllConnections();
            }),
        ),
      );
    };
    closing = binding ? binding.then(closeServers, closeServers) : closeServers();
    options.onClosing?.(closing);
    options.onClose?.();
  };
  options.signal.throwIfAborted();
  options.signal.addEventListener("abort", close, { once: true });
  try {
    if (loopback) {
      const { callback, state } = loopback;
      let consumed = false;
      // localhost may resolve to either family; bind whichever is available.
      const hosts =
        callback.hostname === "localhost"
          ? ["127.0.0.1", "::1"]
          : [callback.hostname === "[::1]" ? "::1" : callback.hostname];
      for (const host of hosts) {
        options.signal.throwIfAborted();
        const server = createServer({ maxHeaderSize: 8192 }, (request, response) => {
          response.setHeader("Cache-Control", "no-store");
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.setHeader("Referrer-Policy", "no-referrer");
          response.setHeader(
            "Content-Security-Policy",
            "default-src 'none'; frame-ancestors 'none'",
          );
          if (!URL.canParse(request.url ?? "/", callback.origin)) {
            response.writeHead(400).end();
            return;
          }
          const target = new URL(request.url ?? "/", callback.origin);
          const code = target.searchParams.get("code");
          const ours =
            ready &&
            !options.signal.aborted &&
            !consumed &&
            request.method === "GET" &&
            request.headers.host === callback.host &&
            target.origin === callback.origin &&
            target.pathname === callback.pathname &&
            target.searchParams.getAll("state").length === 1 &&
            target.searchParams.get("state") === state;
          // The user declined at the provider: nothing will ever arrive, so stop listening.
          if (ours && mcpLoopbackRefusalFrom(target.href)) {
            consumed = true;
            response.end(t("You can close this tab and return to VNBot."), close);
            return;
          }
          if (
            !ours ||
            target.searchParams.getAll("code").length !== 1 ||
            !code ||
            target.searchParams.has("error")
          ) {
            response.writeHead(400).end(t("Sign-in callback rejected. Return to VNBot to retry."));
            return;
          }
          consumed = true;
          response.end(t("You can close this tab and return to VNBot."), close);
          options.onCallback({ code, state });
        });
        server.requestTimeout = 10_000;
        server.headersTimeout = 10_000;
        binding = new Promise<void>((resolve, reject) => {
          server.once("error", reject);
          server.listen(Number(callback.port), host, () => {
            servers.push(server);
            resolve();
          });
        });
        try {
          await binding;
        } catch (error) {
          const code = error instanceof Error && "code" in error ? error.code : undefined;
          // Skip a disabled address family; still fail on conflicts like EADDRINUSE
          // so a localhost redirect cannot land on another process's listener.
          if (
            callback.hostname !== "localhost" ||
            (code !== "EAFNOSUPPORT" && code !== "EADDRNOTAVAIL")
          )
            throw error;
        }
      }
      if (servers.length === 0) {
        throw new Error("No loopback address is available.");
      }
    }
    options.signal.throwIfAborted();
    ready = true;
    await options.openExternal(url.href);
    if (!loopback) close();
  } catch (error) {
    close();
    throw error;
  }
}

type ActiveAttempt = {
  url: URL;
  sender: IpcCaller["sender"];
  controller: AbortController;
  done: Promise<void>;
};

/** Native browser opening and the lifetime of the loopback attempts. */
export function createBrowserAuthHandlers(openExternal: (url: string) => Promise<unknown>) {
  const attempts = new Map<string, ActiveAttempt>();
  const openFailure = () =>
    new Error(t("Could not open browser sign-in. Close other sign-in attempts and retry."));

  function authorizationUrl(value: unknown) {
    if (typeof value !== "string" || value.length > 16_384) throw openFailure();
    try {
      return secureAuthorizationUrl(value);
    } catch {
      throw openFailure();
    }
  }

  const open: IpcHandler<"desktop.oauth.open"> = async (event, value) => {
    const url = authorizationUrl(value);
    let key: string;
    try {
      key = loopbackTarget(url)?.callback.port ?? url.href;
    } catch {
      throw openFailure();
    }
    const previous = attempts.get(key);
    const sender = event.sender;
    if (previous ? previous.sender !== sender : attempts.size >= 8) {
      throw new Error(t("A sign-in attempt is already active. Cancel it and retry."));
    }
    const controller = new AbortController();
    let resolveDone!: () => void;
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    const attempt = { url, sender, controller, done };
    // Reserve the port before waiting so cancellation and later retries can see this attempt.
    attempts.set(key, attempt);
    const stop = () => controller.abort();
    const expiry = setTimeout(stop, 10 * 60_000);
    expiry.unref();
    sender.once("destroyed", stop);
    sender.once("did-navigate", stop);

    const retire = () => {
      clearTimeout(expiry);
      sender.removeListener("destroyed", stop);
      sender.removeListener("did-navigate", stop);
      if (attempts.get(key) === attempt) attempts.delete(key);
      resolveDone();
    };
    let closing: Promise<void> | undefined;
    try {
      if (previous) {
        previous.controller.abort();
        await previous.done;
      }
      controller.signal.throwIfAborted();
      await openBrowserAuth(url.href, {
        signal: controller.signal,
        onClosing: (done) => {
          closing = done.then(retire);
        },
        openExternal: (target) => {
          if (!sentFrom("app", event)) throw openFailure();
          return openExternal(target);
        },
        onCallback: (callback) => {
          if (sentFrom("app", event)) sender.send("desktop.oauth.callback", callback);
        },
      });
    } catch {
      controller.abort();
      if (closing) await closing;
      else retire();
      throw openFailure();
    }
  };

  const openExternalPage: IpcHandler<"desktop.oauth.openExternal"> = async (_event, value) => {
    const url = authorizationUrl(value);
    try {
      const redirects = url.searchParams.getAll("redirect_uri");
      if (redirects.length > 1) throw openFailure();
      if (redirects[0] !== undefined) secureAuthorizationUrl(redirects[0]);
      await openExternal(url.href);
    } catch {
      throw openFailure();
    }
  };

  const cancel: IpcHandler<"desktop.oauth.cancel"> = (event, url) => {
    if (typeof url !== "string" || url.length > 16_384 || !URL.canParse(url)) return;
    const href = new URL(url).href;
    for (const attempt of attempts.values()) {
      if (attempt.url.href === href && attempt.sender === event.sender) attempt.controller.abort();
    }
  };
  const cancelAll = () => {
    for (const attempt of attempts.values()) attempt.controller.abort();
  };
  return { open, openExternalPage, cancel, cancelAll };
}
