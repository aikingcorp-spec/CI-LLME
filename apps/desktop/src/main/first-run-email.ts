/** First-run mailbox proof. The code and any session token stay in the main process. */
import { randomUUID } from "node:crypto";
import {
  EMAIL_NOT_INVITED,
  IDENTITY_EXCHANGE_REJECTED,
  REMOTE_DEVICE_CONFLICT,
  REMOTE_DEVICE_REVOKED,
} from "@rakazo/contracts";
import { errorCode } from "@rakazo/core";
import type { DiagnosticError } from "./diagnostic-report.js";
import { classifyHttpFailure, classifyNetworkFailure } from "./diagnostic-report.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^\d{6}$/;

export interface FirstRunCode {
  email: string;
  code: string;
}

export interface FirstRunResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type FirstRunFetch = (url: string, init: RequestInit) => Promise<FirstRunResponse>;
export type FirstRunResult =
  | "ok"
  | DiagnosticError
  | typeof IDENTITY_EXCHANGE_REJECTED
  | typeof REMOTE_DEVICE_CONFLICT
  | typeof REMOTE_DEVICE_REVOKED
  | "EMAIL_VERIFICATION_REQUIRED";

export interface CentralMailbox {
  authUrl: string;
  origin: string;
}

export function parseFirstRunEmail(value: string): string {
  const email = value.trim();
  if (!EMAIL.test(email) || email.length > 320) throw new Error("invalid-email");
  return email;
}

export function parseFirstRunCode(email: string, code: string): FirstRunCode {
  const parsed = parseFirstRunEmail(email);
  const otp = code.trim();
  if (!CODE.test(otp)) throw new Error("invalid-code");
  return { email: parsed, code: otp };
}

/** Public issuer auth base. Rejects anything that is not a pinned HTTPS origin path. */
export function centralAuthBase(authUrl: string): string {
  const url = new URL(authUrl);
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error("Invalid identity issuer");
  }
  return authUrl.replace(/\/$/, "");
}

/** Local sign-in only. A public or credentialed origin cannot receive the code. */
export function localSignInUrl(origin: string): string {
  const url = new URL(origin);
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (
    url.protocol !== "http:" ||
    !loopback ||
    url.port === "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new Error("Invalid native origin");
  }
  return new URL("/api/auth/sign-in/email-otp", url.origin).toString();
}

function authPath(authUrl: string, path: string): string {
  return `${centralAuthBase(authUrl)}${path}`;
}

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;
let lastRequestId: string | undefined;

export function lastFirstRunRequestId(): string | undefined {
  return lastRequestId;
}

function recordRequestId(candidate: string | null | undefined): string {
  if (candidate && REQUEST_ID_RE.test(candidate)) {
    lastRequestId = candidate;
    return candidate;
  }
  const generated = randomUUID();
  lastRequestId = generated;
  return generated;
}

async function postJson(
  fetchImpl: FirstRunFetch,
  url: string,
  body: unknown,
  headers: Record<string, string>,
): Promise<FirstRunResponse> {
  const requestId = recordRequestId(headers["x-request-id"]);
  const response = await fetchImpl(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/json", "x-request-id": requestId, ...headers },
    body: JSON.stringify(body),
  });
  const echoed = response.headers.get("x-request-id");
  if (echoed && REQUEST_ID_RE.test(echoed)) lastRequestId = echoed;
  return response;
}

/** The setup renderer only receives a fixed result, never an auth response or token. */
export async function firstRunResponse(response: FirstRunResponse): Promise<FirstRunResult> {
  const bytes = await response.arrayBuffer().catch(() => null);
  if (response.ok) return "ok";
  const status = response.status;
  if (!bytes?.byteLength) return classifyHttpFailure(status);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    if (error instanceof SyntaxError) return classifyHttpFailure(status);
    throw error;
  }
  const code = errorCode(body);
  if ((status === 401 || status === 403) && code === EMAIL_NOT_INVITED) return "access-denied";
  if (status === 409 && code === REMOTE_DEVICE_CONFLICT) return code;
  if (status === 403 && (code === REMOTE_DEVICE_REVOKED || code === "EMAIL_VERIFICATION_REQUIRED"))
    return code;
  if (status === 401 && code === IDENTITY_EXCHANGE_REJECTED) return code;
  return classifyHttpFailure(status);
}

export async function sendFirstRunCode(
  fetchImpl: FirstRunFetch,
  mailbox: CentralMailbox,
  email: string,
): Promise<FirstRunResult> {
  const address = parseFirstRunEmail(email);
  try {
    const response = await postJson(
      fetchImpl,
      authPath(mailbox.authUrl, "/email-otp/send-verification-otp"),
      { email: address, type: "sign-in" },
      { origin: mailbox.origin },
    );
    return await firstRunResponse(response);
  } catch (error) {
    return classifyNetworkFailure(error);
  }
}

/**
 * Proves the code against the central issuer, then ends that session.
 * The token is not returned.
 */
export async function proveCentralMailbox(
  fetchImpl: FirstRunFetch,
  mailbox: CentralMailbox,
  staged: FirstRunCode,
): Promise<FirstRunResult> {
  const code = parseFirstRunCode(staged.email, staged.code);
  try {
    const response = await postJson(
      fetchImpl,
      authPath(mailbox.authUrl, "/sign-in/email-otp"),
      { email: code.email, otp: code.code },
      { origin: mailbox.origin },
    );
    const token = response.headers.get("set-auth-token");
    const result = await firstRunResponse(response);
    if (result !== "ok") return result;
    if (!token) return "rejected";
    const signedOut = await postJson(
      fetchImpl,
      authPath(mailbox.authUrl, "/sign-out"),
      {},
      { origin: mailbox.origin, authorization: `Bearer ${token}` },
    );
    return (await firstRunResponse(signedOut)) === "ok" ? "ok" : "rejected";
  } catch (error) {
    return classifyNetworkFailure(error);
  }
}

/** Posts the one-time code to the loopback host. The caller uses the window session. */
export function localSignInRequest(
  origin: string,
  staged: FirstRunCode,
): { url: string; init: RequestInit } {
  const code = parseFirstRunCode(staged.email, staged.code);
  const url = new URL(origin);
  const requestId = recordRequestId(undefined);
  return {
    url: localSignInUrl(origin),
    init: {
      method: "POST",
      credentials: "include",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "content-type": "application/json",
        "x-request-id": requestId,
        origin: url.origin,
      },
      body: JSON.stringify({ email: code.email, otp: code.code }),
    },
  };
}
