import type { DesktopReachability } from "@rakazo/contracts";
import { net } from "electron";
import { setupDiagnosticError } from "./desktop-diagnostics.js";
import { classifyHttpFailure, classifyNetworkFailure } from "./diagnostic-report.js";
import { t } from "./i18n.js";
import {
  desktopStackImageTag,
  isRakazoHealth,
  maySendDesktopStackToken,
  normalizeServerUrl,
  probeFailureMessage,
  readProbeJson,
} from "./setup/setup-config.js";
import { PROBE_TIMEOUT_MS } from "./windows/app-window.js";

const DESKTOP_STACK_PROBE_PATH = "/.well-known/rakazo-desktop-stack";
const DESKTOP_STACK_TOKEN_HEADER = "x-rakazo-desktop-stack-token";
export async function probeServer(
  rawUrl: string,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
): Promise<DesktopReachability> {
  const url = normalizeServerUrl(rawUrl);
  if (url === null) return { ok: false, error: t("Enter a valid http:// or https:// address.") };
  const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS);

  try {
    const response = await net.fetch(`${url}/rpc/health`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ json: {} }),
      cache: "no-store",
      credentials: "omit",
      redirect: "manual",
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        status: response.status,
        url,
        error: t("That address redirects elsewhere. Enter the final VNBot server address."),
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        url,
        error:
          response.status === 403 || response.status === 429 || response.status >= 500
            ? setupDiagnosticError(classifyHttpFailure(response.status))
            : t("The server answered with HTTP {status}.", { status: response.status }),
      };
    }
    const health = await readProbeJson(response);
    if (!isRakazoHealth(health)) {
      return {
        ok: false,
        status: response.status,
        url,
        error: t("That address did not respond like a VNBot server."),
      };
    }
    return {
      ok: true,
      status: response.status,
      url,
    };
  } catch (error) {
    const code = timeout.aborted ? "timeout" : classifyNetworkFailure(error, net.isOnline());
    const guidance = setupDiagnosticError(code);
    return {
      ok: false,
      url,
      error: code === "unreachable" ? probeFailureMessage(error) : guidance,
    };
  }
}
/** A public health response is not enough: another checkout may own the same fixed port. */
export async function probeManagedStack(
  rawUrl: string,
  token: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const url = normalizeServerUrl(rawUrl);
  // Never put the private stack token on a cleartext LAN or .local hop.
  if (url === null || !maySendDesktopStackToken(url)) return null;
  const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS);
  try {
    const response = await net.fetch(`${url}${DESKTOP_STACK_PROBE_PATH}`, {
      method: "GET",
      headers: { [DESKTOP_STACK_TOKEN_HEADER]: token },
      cache: "no-store",
      credentials: "omit",
      redirect: "manual",
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    if (!response.ok) return null;
    return desktopStackImageTag(await readProbeJson(response));
  } catch {
    return null;
  }
}
