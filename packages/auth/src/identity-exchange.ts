import { createHash, randomBytes } from "node:crypto";
import {
  EMAIL_INVITE_UNAVAILABLE,
  EMAIL_NOT_INVITED,
  IDENTITY_EXCHANGE_REJECTED,
  IDENTITY_EXCHANGE_UNAVAILABLE,
  REMOTE_DEVICE_CONFLICT,
  REMOTE_DEVICE_REVOKED,
} from "@rakazo/contracts";
import { bestEffort, getLogger, outgoingCorrelationHeaders } from "@rakazo/logging";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { sessionForAuthHook } from "./account-security.js";
import { inviteUnavailable, notInvited, sessionNotInvited } from "./email-allowlist.js";
import type { IdentityExchangeConfig } from "./identity-exchange-config.js";
import { remoteDevicePublicKey } from "./remote-device-key.js";
import { consumeRemoteEnterTicket, verifyRemoteEnterTicket } from "./remote-enter-ticket.js";

export type { IdentityExchangeConfig } from "./identity-exchange-config.js";
export { parseIdentityExchangeConfig } from "./identity-exchange-config.js";

const AGE = 60;
const CLOCK_SKEW_SECONDS = 30;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const denied = () =>
  new APIError("UNAUTHORIZED", {
    code: IDENTITY_EXCHANGE_REJECTED,
    message: "Identity exchange rejected",
  });
const unavailable = () =>
  new APIError("SERVICE_UNAVAILABLE", {
    code: IDENTITY_EXCHANGE_UNAVAILABLE,
    message: "Sign-in is temporarily unavailable. Try again shortly.",
  });
const verifiedEmailRequired = () =>
  new APIError("FORBIDDEN", {
    code: "EMAIL_VERIFICATION_REQUIRED",
    message: "Email verification required",
  });
const deviceConflict = () =>
  new APIError("CONFLICT", {
    code: REMOTE_DEVICE_CONFLICT,
    message: "This device belongs to another account",
  });
const deviceRevoked = () =>
  new APIError("FORBIDDEN", {
    code: REMOTE_DEVICE_REVOKED,
    message: "This device was revoked",
  });

function stringField(body: unknown, key: string): string {
  const value = optionalField(body, key);
  if (!value) throw denied();
  return value;
}

function optionalField(body: unknown, key: string): string | undefined {
  if (!body || typeof body !== "object" || !(key in body)) return undefined;
  const value: unknown = Reflect.get(body, key);
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value || value.length > 4096) throw denied();
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function issueIdentityProof(
  config: Extract<IdentityExchangeConfig, { kind: "issuer" }>,
  source: { id: string; email: string; emailVerified: boolean },
  binding: { device: string; nonce: string },
) {
  if (!source.emailVerified) throw verifiedEmailRequired();
  const { importPKCS8, SignJWT } = await import("jose");
  // Center the 60s window around server time so existing 0.5.0 desktop clients
  // (which run jwtVerify with maxTokenAge=60 and zero clockTolerance) tolerate +/-30s PC clock skew.
  const issuedAt = Math.floor(Date.now() / 1000) - CLOCK_SKEW_SECONDS;
  return new SignJWT({ email: source.email, device: binding.device, nonce: binding.nonce })
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .setSubject(source.id)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + AGE)
    .sign(await importPKCS8(config.privateKey, "EdDSA"));
}

function classifyJoseFailure(error: { code?: string; claim?: string; reason?: string }): string {
  if (error.code === "ERR_JWT_EXPIRED") return "clock_skew_or_expired";
  if (error.code === "ERR_JWT_CLAIM_VALIDATION_FAILED") {
    if (error.claim === "iat" || error.claim === "exp" || error.claim === "nbf") {
      return "clock_skew";
    }
    return "claim_invalid";
  }
  if (error.code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED") return "signature_invalid";
  return "proof_invalid";
}

export async function verifyIdentityProof(
  config: Extract<IdentityExchangeConfig, { kind: "local" }>,
  proof: string,
  nonce: string,
) {
  const { errors, importSPKI, jwtVerify } = await import("jose");
  const key = await importSPKI(config.publicKey, "EdDSA");
  const { payload } = await jwtVerify(proof, key, {
    algorithms: ["EdDSA"],
    issuer: config.issuer,
    audience: config.audience,
    maxTokenAge: AGE,
    clockTolerance: CLOCK_SKEW_SECONDS,
    requiredClaims: ["sub", "iat", "exp"],
  }).catch((error: unknown) => {
    if (error instanceof errors.JOSEError) {
      getLogger().warn("auth.identity_proof.rejected", {
        "auth.step": "identity_proof",
        "auth.reason": classifyJoseFailure(
          error as { code?: string; claim?: string; reason?: string },
        ),
        "auth.jose_code": error.code,
      });
      throw denied();
    }
    throw error;
  });
  if (
    payload.device !== config.deviceId ||
    payload.nonce !== nonce ||
    typeof payload.sub !== "string" ||
    !payload.sub ||
    typeof payload.email !== "string" ||
    !payload.email ||
    typeof payload.exp !== "number" ||
    typeof payload.iat !== "number" ||
    payload.exp - payload.iat > AGE
  )
    throw denied();
  return { subject: payload.sub, email: payload.email, expiresAt: payload.exp * 1000 };
}

export async function consumeIdentityProof(
  config: Extract<IdentityExchangeConfig, { kind: "local" }>,
  proof: string,
  nonce: string,
  adapter: { consumeVerificationValue(identifier: string): Promise<{ value: string } | null> },
) {
  const identity = await verifyIdentityProof(config, proof, nonce);
  const challenge = await adapter.consumeVerificationValue(`identity-exchange:${hash(nonce)}`);
  if (!challenge || challenge.value !== config.deviceId) throw denied();
  return identity;
}

export interface RemoteDeviceEnrollment {
  enrollRemoteDevice?: (input: {
    accountId: string;
    deviceId: string;
    publicKey: string;
  }) => Promise<{ kind: "enrolled" | "conflict" | "revoked" }>;
  /**
   * Host decides who may have a session. Absent keeps the enrolled owner lookup.
   * The result is that subject's own user. It must not be the machine owner for
   * a different subject.
   */
  resolveRemoteEnter?: (input: {
    accountId: string;
    subject?: string;
    email?: string;
    inviteToken?: string;
    createUser: (email: string) => Promise<string | null>;
  }) => Promise<string | null>;
  /**
   * The host carried this account over from an earlier release that had no identity binding,
   * so the issuer's proof of the same email may claim it once.
   */
  legacyAccountsClaimable?: boolean;
}

type CentralAuthPath =
  | "/email-otp/send-verification-otp"
  | "/sign-in/email-otp"
  | "/identity/issue"
  | "/remote-device"
  | "/sign-out";

/** Translate only expected codes on the endpoints that can return them. */
function centralAuthError(path: CentralAuthPath, status: number, code: unknown): APIError {
  if (path === "/sign-out") return denied();
  const otp = path === "/sign-in/email-otp";
  const send = path === "/email-otp/send-verification-otp";
  const enrollment = path === "/remote-device";
  const authenticated = path === "/identity/issue" || enrollment;
  if (status === 503 && code === EMAIL_INVITE_UNAVAILABLE) return inviteUnavailable();
  if (status === 403 && code === EMAIL_NOT_INVITED) return notInvited();
  if (authenticated && status === 401 && code === EMAIL_NOT_INVITED) return sessionNotInvited();
  if (!send && status === 403 && code === "EMAIL_VERIFICATION_REQUIRED")
    return verifiedEmailRequired();
  if (enrollment && status === 409 && code === REMOTE_DEVICE_CONFLICT) return deviceConflict();
  if (enrollment && status === 403 && code === REMOTE_DEVICE_REVOKED) return deviceRevoked();
  if (status === 429)
    return new APIError("TOO_MANY_REQUESTS", {
      code: "TOO_MANY_REQUESTS",
      message: "Too many attempts. Try again later.",
    });
  if (send && status === 503 && code === "EMAIL_DELIVERY_UNAVAILABLE")
    return new APIError("SERVICE_UNAVAILABLE", {
      code: "EMAIL_DELIVERY_UNAVAILABLE",
      message: "Could not send the sign-in code. Try again shortly.",
    });
  if ((send || otp) && status === 400 && code === "INVALID_EMAIL")
    return new APIError("BAD_REQUEST", { code, message: "Enter a valid email" });
  if (otp && status === 400 && code === "INVALID_OTP")
    return new APIError("BAD_REQUEST", { code, message: "Invalid code" });
  if (otp && status === 400 && code === "OTP_EXPIRED")
    return new APIError("BAD_REQUEST", { code, message: "Request a new code" });
  if (otp && status === 403 && code === "TOO_MANY_ATTEMPTS")
    return new APIError("FORBIDDEN", { code, message: "Too many attempts" });
  if (otp && status === 403 && (code === "ACCOUNT_DEACTIVATED" || code === "REGISTRATION_CLOSED"))
    return new APIError("FORBIDDEN", {
      code,
      message:
        code === "ACCOUNT_DEACTIVATED" ? "This account is deactivated" : "Registration is closed",
    });
  return status >= 500 ? unavailable() : denied();
}

/** The central service returns proof and sessions only to this server-side caller. */
function centralAuth(local: Extract<IdentityExchangeConfig, { kind: "local" }>) {
  const central = new URL(local.centralAuthUrl);
  if (
    central.protocol !== "https:" ||
    central.username ||
    central.password ||
    central.search ||
    central.hash
  )
    throw new Error("Identity service requires an HTTPS auth URL");
  async function request(
    path: CentralAuthPath,
    body: unknown,
    token?: string,
    extraHeaders: Record<string, string> = {},
  ) {
    const response = await fetch(`${local.centralAuthUrl.replace(/\/$/, "")}${path}`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: {
        ...outgoingCorrelationHeaders(),
        "content-type": "application/json",
        origin: local.centralOrigin,
        ...extraHeaders,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }).catch((error: unknown) => {
      // A rejected fetch, including a timeout, has no response to translate.
      if (
        error instanceof TypeError ||
        (error instanceof DOMException && error.name === "TimeoutError")
      )
        throw unavailable();
      throw error;
    });
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      const code = isRecord(payload) ? payload.code : undefined;
      getLogger().warn("auth.central_exchange.rejected", {
        "auth.step": path,
        "http.status": response.status,
        "auth.code": typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code) ? code : "unknown",
      });
      throw centralAuthError(path, response.status, code);
    }
    return response;
  }
  return request;
}

/** Confirms identity on a computer whose accounts are verified by the central service. */
export interface IdentityCodeRelay {
  /** Has the central service email a one-time code to this address. */
  send(email: string, locale?: string): Promise<void>;
  /** Whether the code proves the central identity this computer's user is bound to. */
  verify(
    input: { userId: string; email: string; code: string },
    adapter: {
      createVerificationValue(data: {
        identifier: string;
        value: string;
        expiresAt: Date;
      }): Promise<unknown>;
      consumeVerificationValue(identifier: string): Promise<{ value: string } | null>;
      deleteVerificationByIdentifier(identifier: string): Promise<unknown>;
      findAccounts(userId: string): Promise<{ providerId: string; accountId: string }[]>;
    },
  ): Promise<boolean>;
}

/**
 * Step-up codes for a computer that signs in through the central service: the central service
 * sends and checks the code, then proves which identity it belongs to, as at sign-in.
 */
export function identityCodeRelay(
  config: Extract<IdentityExchangeConfig, { kind: "local" }>,
): IdentityCodeRelay {
  const request = centralAuth(config);
  return {
    async send(email, locale) {
      const response = await request(
        "/email-otp/send-verification-otp",
        { email, type: "sign-in" },
        undefined,
        locale === "vi" || locale === "en" ? { "x-rakazo-locale": locale } : {},
      );
      await response.body?.cancel();
    },
    async verify({ userId, email, code }, adapter) {
      const response = await request("/sign-in/email-otp", { email, otp: code });
      const token = response.headers.get("set-auth-token");
      await response.body?.cancel();
      if (!token) throw denied();
      const nonce = randomBytes(32).toString("base64url");
      const identifier = `identity-exchange:${hash(nonce)}`;
      try {
        await adapter.createVerificationValue({
          identifier,
          value: config.deviceId,
          expiresAt: new Date(Date.now() + AGE * 1000),
        });
        const issued: unknown = await (
          await request("/identity/issue", { device: config.deviceId, nonce }, token)
        ).json();
        const identity = await consumeIdentityProof(
          config,
          stringField(issued, "proof"),
          nonce,
          adapter,
        );
        const accountId = hash(JSON.stringify([config.issuer, identity.subject]));
        return (await adapter.findAccounts(userId)).some(
          (account) =>
            account.providerId === "verified-identity" && account.accountId === accountId,
        );
      } finally {
        await bestEffort(
          "remove a used identity exchange nonce",
          adapter.deleteVerificationByIdentifier(identifier),
        );
        // The central session exists only to prove this code.
        await bestEffort(
          "sign out the central session used to confirm identity",
          request("/sign-out", {}, token).then((signedOut) => signedOut.body?.cancel()),
        );
      }
    },
  };
}

/** The local OTP caller keeps central credentials server-side and returns only a local session. */
export function identityExchange(
  config: IdentityExchangeConfig,
  hooks?: RemoteDeviceEnrollment,
): BetterAuthPlugin {
  if (config.kind === "issuer")
    return {
      id: "identity-exchange",
      endpoints: {
        issueIdentity: createAuthEndpoint("/identity/issue", { method: "POST" }, async (ctx) => {
          const source = await sessionForAuthHook(ctx, { disableRefresh: true });
          if (!source) throw denied();
          const proof = await issueIdentityProof(config, source.user, {
            device: stringField(ctx.body, "device"),
            nonce: stringField(ctx.body, "nonce"),
          });
          ctx.setHeader("cache-control", "no-store");
          return ctx.json({ proof });
        }),
        enrollRemoteDevice: createAuthEndpoint(
          "/remote-device",
          { method: "POST" },
          async (ctx) => {
            const source = await sessionForAuthHook(ctx, { disableRefresh: true });
            if (!source) throw denied();
            if (!source.user.emailVerified) throw verifiedEmailRequired();
            const enrolled = await hooks?.enrollRemoteDevice?.({
              accountId: source.user.id,
              deviceId: stringField(ctx.body, "device"),
              publicKey: stringField(ctx.body, "publicKey"),
            });
            if (enrolled?.kind === "conflict") throw deviceConflict();
            if (enrolled?.kind === "revoked") throw deviceRevoked();
            ctx.setHeader("cache-control", "no-store");
            return ctx.json({ ok: true });
          },
        ),
      },
    };
  const local = config;
  const request = centralAuth(local);
  return {
    id: "identity-exchange",
    endpoints: {
      identitySendCode: createAuthEndpoint(
        "/email-otp/send-verification-otp",
        { method: "POST" },
        async (ctx) => {
          const email = stringField(ctx.body, "email");
          const locale = ctx.headers?.get("x-rakazo-locale");
          const response = await request(
            "/email-otp/send-verification-otp",
            { email, type: "sign-in" },
            undefined,
            locale === "vi" || locale === "en" ? { "x-rakazo-locale": locale } : {},
          );
          await response.body?.cancel();
          return ctx.json({ success: true });
        },
      ),
      identitySignIn: createAuthEndpoint("/sign-in/email-otp", { method: "POST" }, async (ctx) => {
        const response = await request("/sign-in/email-otp", {
          email: stringField(ctx.body, "email"),
          otp: stringField(ctx.body, "otp"),
        });
        // signedBearer emits the authenticated session as a signed response header.
        const token = response.headers.get("set-auth-token");
        await response.body?.cancel();
        if (!token) throw denied();
        const nonce = randomBytes(32).toString("base64url");
        const identifier = `identity-exchange:${hash(nonce)}`;
        try {
          await ctx.context.internalAdapter.createVerificationValue({
            identifier,
            value: config.deviceId,
            expiresAt: new Date(Date.now() + AGE * 1000),
          });
          const issued: unknown = await (
            await request("/identity/issue", { device: config.deviceId, nonce }, token)
          ).json();
          const identity = await consumeIdentityProof(
            config,
            stringField(issued, "proof"),
            nonce,
            ctx.context.internalAdapter,
          );
          if (config.devicePrivateKey) {
            await request(
              "/remote-device",
              {
                device: config.deviceId,
                publicKey: remoteDevicePublicKey(config.devicePrivateKey),
              },
              token,
            );
          }
          const accountId = hash(JSON.stringify([config.issuer, identity.subject]));
          const account = await ctx.context.internalAdapter.findAccountByKey({
            providerId: "verified-identity",
            accountId,
          });
          let user = account
            ? await ctx.context.internalAdapter.findUserById(account.userId)
            : null;
          if (!account) {
            const existing = await ctx.context.internalAdapter.findUserByEmail(identity.email, {
              includeAccounts: true,
            });
            const binding = {
              id: `identity:${accountId}`,
              providerId: "verified-identity",
              accountId,
              scope: identity.subject,
            };
            if (existing) {
              // A copied session proves local ownership. Otherwise only an account carried over
              // from 0.3.9, which predates identity binding, may be claimed by the proof alone.
              const current = await sessionForAuthHook(ctx);
              const owned =
                (current?.user.id === existing.user.id && existing.user.emailVerified) ||
                hooks?.legacyAccountsClaimable === true;
              if (
                !owned ||
                ("deactivatedAt" in existing.user && existing.user.deactivatedAt) ||
                existing.accounts.some((linked) => linked.providerId === "verified-identity")
              )
                throw denied();
              const linked = await ctx.context.internalAdapter.linkAccount({
                ...binding,
                userId: existing.user.id,
              });
              if (!linked) throw denied();
              user = existing.user;
            } else {
              // Both rows commit together. The stable account primary key makes
              // concurrent provisioning first-writer-wins without pinning an extra connection.
              const created = await ctx.context.internalAdapter.createOAuthUser(
                {
                  email: identity.email,
                  emailVerified: true,
                  name: identity.email.split("@")[0] || "User",
                },
                binding,
              );
              user = created.user;
            }
          }
          if (!user) throw denied();
          if ("deactivatedAt" in user && user.deactivatedAt)
            throw new APIError("FORBIDDEN", {
              code: "ACCOUNT_DEACTIVATED",
              message: "This account is deactivated",
            });
          const session = await ctx.context.internalAdapter.createSession(user.id);
          if (!session) throw denied();
          await setSessionCookie(ctx, { session, user });
          ctx.setHeader("cache-control", "no-store");
          return ctx.json({ user, token: session.token });
        } finally {
          await bestEffort(
            "remove a used identity exchange nonce",
            ctx.context.internalAdapter.deleteVerificationByIdentifier(identifier),
          );
          // The central OTP session exists only to authorize this exchange.
          await bestEffort(
            "sign out the central session used for local sign-in",
            request("/sign-out", {}, token).then((signedOut) => signedOut.body?.cancel()),
          );
        }
      }),
      remoteEnter: createAuthEndpoint("/remote-enter", { method: "POST" }, async (ctx) => {
        let identity: { subject: string; nonce: string; email?: string };
        try {
          identity = await verifyRemoteEnterTicket(local, stringField(ctx.body, "ticket"));
        } catch {
          throw denied();
        }
        if (!consumeRemoteEnterTicket(identity.nonce)) throw denied();
        const accountId = hash(JSON.stringify([local.issuer, identity.subject]));
        const inviteToken = optionalField(ctx.body, "invite");
        let userId: string | null = null;
        if (hooks?.resolveRemoteEnter) {
          try {
            userId = await hooks.resolveRemoteEnter({
              accountId,
              subject: identity.subject,
              email: identity.email,
              inviteToken,
              createUser: async (email) => {
                if (await ctx.context.internalAdapter.findUserByEmail(email)) return null;
                const created = await ctx.context.internalAdapter.createOAuthUser(
                  {
                    email,
                    emailVerified: true,
                    name: email.split("@")[0] || "User",
                  },
                  {
                    id: `identity:${accountId}`,
                    providerId: "verified-identity",
                    accountId,
                    scope: identity.subject,
                  },
                );
                return created?.user?.id ?? null;
              },
            });
          } catch {
            throw denied();
          }
        } else {
          const account = await ctx.context.internalAdapter.findAccountByKey({
            providerId: "verified-identity",
            accountId,
          });
          userId = account?.userId ?? null;
        }
        const user = userId ? await ctx.context.internalAdapter.findUserById(userId) : null;
        if (!user || ("deactivatedAt" in user && user.deactivatedAt)) throw denied();
        const session = await ctx.context.internalAdapter.createSession(user.id);
        if (!session) throw denied();
        await setSessionCookie(ctx, { session, user });
        ctx.setHeader("cache-control", "no-store");
        return ctx.json({ ok: true });
      }),
    },
  };
}
