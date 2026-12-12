import { createHmac, generateKeyPairSync } from "node:crypto";
import type { TransactionalEmailProvider } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { FREE_FOR_EVERYONE, lookupEdition } from "./email-allowlist.js";
import {
  authRateLimitOptions,
  buildTrustedOrigins,
  createAuth,
  isBlockedAuthPath,
  passwordResetEmail,
  signInCodeEmail,
} from "./index.js";

describe("auth policy", () => {
  it("closes organization and API key plugin routes", () => {
    for (const path of [
      "/api-key/create",
      "/api-key/verify",
      "/api-key/update",
      "/api-key/list",
      "/organization/delete",
      "/organization/update",
      "/organization/leave",
      "/organization/create",
      "/organization/invite-member",
      "/organization/cancel-invitation",
      "/organization/set-active",
      "/organization/list",
      "/organization/create-team",
      "/organization/some-future-route",
    ]) {
      expect(isBlockedAuthPath(path), path).toBe(true);
    }
  });

  it("keeps the account routes the apps call", () => {
    for (const path of [
      "/sign-up/email",
      "/sign-in/email",
      "/sign-out",
      "/get-session",
      "/change-password",
      "/request-password-reset",
      "/reset-password",
      "/delete-user",
    ]) {
      expect(isBlockedAuthPath(path), path).toBe(false);
    }
  });

  it.each(["sign-in/email", "sign-up/email"])("logs internal failures from %s", async (path) => {
    const error = new Error("database unavailable");
    const log = vi.fn();
    const auth = createAuth(
      {
        user: {
          findFirst: vi.fn().mockRejectedValue(error),
          findMany: vi.fn().mockRejectedValue(error),
          count: vi.fn().mockRejectedValue(error),
          create: vi.fn().mockRejectedValue(error),
        },
      } as never,
      {
        secret: "offline-auth-secret-at-least-32-characters",
        baseURL: "https://api.example.test",
        webOrigin: "https://app.example.test",
        signupsEnabled: "true",
        signupAllowlist: "",
        logger: { level: "error", log },
      },
    );
    const response = await auth.handler(
      new Request(`https://api.example.test/api/auth/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://app.example.test" },
        body: JSON.stringify({
          email: "test@example.test",
          password: "test-password-123",
          name: "Test",
        }),
      }),
    );
    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledWith("error", expect.any(String), error);
  });

  it("disables organization deletion inside Better Auth as well", async () => {
    const auth = createAuth({} as never, {
      secret: "test-secret-that-is-long-enough-for-better-auth",
      baseURL: "http://127.0.0.1:3100",
      webOrigin: "http://127.0.0.1:5173",
      signupsEnabled: undefined,
      signupAllowlist: undefined,
    });

    const res = await auth.handler(
      new Request("http://127.0.0.1:3100/api/auth/organization/delete", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://127.0.0.1:5173" },
        body: JSON.stringify({ organizationId: "space-1" }),
      }),
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "ORGANIZATION_DELETION_DISABLED" });
  });
});

describe("authRateLimitOptions", () => {
  it("caps credential routes at 10 attempts per 15 minutes in a shared table", () => {
    expect(authRateLimitOptions("production")).toEqual({
      enabled: true,
      storage: "database",
      customRules: {
        "/request-account-deletion": { window: 600, max: 3 },
        "/request-identity-code": { window: 600, max: 3 },
        "/confirm-identity": { window: 15 * 60, max: 10 },
        "/sign-in/email": { window: 15 * 60, max: 10 },
        "/sign-up/email": { window: 15 * 60, max: 10 },
        "/request-password-reset": { window: 15 * 60, max: 10 },
        "/email-otp/send-verification-otp": { window: 15 * 60, max: 1000 },
        "/sign-in/email-otp": { window: 15 * 60, max: 1000 },
        "/passkey/verify-authentication": { window: 15 * 60, max: 10 },
        "/passkey/verify-registration": { window: 15 * 60, max: 10 },
        "/passkey/generate-authenticate-options": { window: 60, max: 30 },
      },
    });
  });

  it("stays off outside production so the test suite can sign in", () => {
    expect(authRateLimitOptions("test").enabled).toBe(false);
  });

  it("lets an operator override the NODE_ENV default", () => {
    expect(authRateLimitOptions("development", "true").enabled).toBe(true);
    expect(authRateLimitOptions("production", "false").enabled).toBe(false);
  });
});

describe("buildTrustedOrigins", () => {
  it("adds the localhost twin for a 127.0.0.1 web origin", () => {
    expect(
      buildTrustedOrigins({ origins: ["http://127.0.0.1:5173", "http://127.0.0.1:5173"] }),
    ).toEqual(expect.arrayContaining(["http://127.0.0.1:5173", "http://localhost:5173"]));
  });

  it("keeps extraOrigins and does not twin non-loopback hosts", () => {
    expect(
      buildTrustedOrigins({
        origins: ["https://app.example.test", "https://api.example.test"],
        extraOrigins: ["https://extra.example.test"],
      }),
    ).toEqual([
      "https://app.example.test",
      "https://api.example.test",
      "https://extra.example.test",
    ]);
  });

  // The list Better Auth received before both callers shared one builder.
  function previousAuthOrigins(env: {
    webOrigin: string;
    baseURL: string;
    extraOrigins?: string[];
  }) {
    const configured = [env.webOrigin, env.baseURL, ...(env.extraOrigins ?? [])];
    const twins = [env.webOrigin, env.baseURL].flatMap(previousLoopbackTwins);
    return [...new Set([...configured, ...twins])];
  }

  function previousLoopbackTwins(origin: string): string[] {
    try {
      const url = new URL(origin);
      if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) return [];
      const twins: string[] = [];
      for (const host of ["localhost", "127.0.0.1"]) {
        if (host === url.hostname) continue;
        const twin = new URL(origin);
        twin.hostname = host;
        twins.push(twin.origin);
      }
      return twins;
    } catch {
      return [];
    }
  }

  const mobile = [
    "rakazo://",
    "http://localhost:8081",
    "http://127.0.0.1:8081",
    "http://localhost:19006",
    "http://127.0.0.1:19006",
  ];

  it.each([
    { webOrigin: "https://app.example.test", baseURL: "https://app.example.test" },
    {
      webOrigin: "https://app.example.test",
      baseURL: "https://auth.example.test/",
      extraOrigins: mobile,
    },
    { webOrigin: "http://127.0.0.1:5173", baseURL: "http://127.0.0.1:5173", extraOrigins: mobile },
    { webOrigin: "http://localhost:5173/", baseURL: "http://[::1]:3100", extraOrigins: [] },
    { webOrigin: "http://localhost:5173", baseURL: "not a url", extraOrigins: mobile },
  ])("gives Better Auth the same list as before for $webOrigin and $baseURL", (env) => {
    expect(
      buildTrustedOrigins({
        origins: [env.webOrigin, env.baseURL],
        extraOrigins: env.extraOrigins,
      }),
    ).toEqual(previousAuthOrigins(env));
  });
});

describe("passwordResetEmail", () => {
  it("keeps the reset URL in text and escapes user-controlled HTML", async () => {
    const message = await passwordResetEmail(
      { id: "user-1", email: "ada@example.test", name: '<Ada & "team">' },
      "https://rakazo.test/reset-password?token=secret&next=1",
    );

    expect(message).toMatchObject({
      to: "ada@example.test",
      subject: "Reset your VNBot password",
    });
    expect(message.text).toContain("https://rakazo.test/reset-password?token=secret&next=1");
    expect(message.html).toContain("&lt;Ada &amp; &quot;team&quot;&gt;");
    expect(message.html).toContain("token=secret&amp;next=1");
    expect(message.html).not.toContain('<Ada & "team">');
  });
});

describe("signInCodeEmail", () => {
  it("puts the code in plain text and HTML without links", async () => {
    const message = await signInCodeEmail("ada@example.test", "042517");
    expect(message).toMatchObject({
      to: "ada@example.test",
      subject: "Mã đăng nhập VNBot của bạn",
    });
    expect(message.text).toContain("042517");
    expect(message.html).toContain("042517");
    expect(message.text).not.toMatch(/https?:/);
    expect(message.html).not.toContain("<a ");
  });
});

describe("stored account names", () => {
  const auth = createAuth({} as never, {
    secret: "offline-auth-secret-at-least-32-characters",
    baseURL: "https://api.example.test",
    webOrigin: "https://app.example.test",
    signupsEnabled: "true",
    signupAllowlist: "",
  });
  it.each(["", " ", "__TestTok1__", "550e8400-e29b-41d4-a716-446655440000"])(
    "normalizes unusable names on creation and updates: %s",
    async (name) => {
      const hooks = auth.options.databaseHooks!.user!;
      expect(
        await hooks.create!.before!({ name, email: "demo@example.com" } as never),
      ).toMatchObject({ data: { name: "" } });
      expect(await hooks.update!.before!({ name })).toMatchObject({ data: { name: "" } });
    },
  );
  it("preserves real names and does not change names during unrelated updates", async () => {
    const hook = auth.options.databaseHooks!.user!.update!.before!;
    expect(await hook({ name: " 李雷 " })).toMatchObject({ data: { name: "李雷" } });
    const result = await hook({ emailVerified: true });
    expect(result).toEqual({ data: { emailVerified: true } });
  });
});

it("preserves readable numbered account names on writes", async () => {
  const auth = createAuth({} as never, {
    secret: "offline-auth-secret-at-least-32-characters",
    baseURL: "https://api.example.test",
    webOrigin: "https://app.example.test",
    signupsEnabled: "true",
    signupAllowlist: "",
  });
  expect(
    await auth.options.databaseHooks!.user!.create!.before!({
      name: "CustomerSupportBot2026",
      email: "demo@example.com",
    } as never),
  ).toMatchObject({ data: { name: "CustomerSupportBot2026" } });
});

describe("bearer sessions", () => {
  const secret = "offline-auth-secret-at-least-32-characters";
  const token = "fakeSessionToken0123456789abcdef";

  function authWithSessionLookups() {
    const lookups: unknown[] = [];
    const model = new Proxy(
      {},
      {
        get: () =>
          vi.fn(async (query: unknown) => {
            lookups.push(query);
            return null;
          }),
      },
    );
    const prisma = new Proxy({}, { get: (_target, name) => (name === "then" ? undefined : model) });
    const auth = createAuth(prisma as never, {
      secret,
      baseURL: "https://api.example.test",
      webOrigin: "https://app.example.test",
      signupsEnabled: "true",
      signupAllowlist: "",
    });
    return { auth, lookups };
  }

  function signed(value: string, key = secret) {
    return `${value}.${createHmac("sha256", key).update(value).digest("base64")}`;
  }

  it.each([
    ["a raw session token", token],
    ["a token signed with another key", signed(token, "another-secret-of-at-least-32-chars")],
  ])("never looks up a session for %s", async (_label, bearer) => {
    const { auth, lookups } = authWithSessionLookups();
    const session = await auth.api.getSession({
      headers: new Headers({ authorization: `Bearer ${bearer}` }),
    });
    expect(session).toBeNull();
    expect(JSON.stringify(lookups)).not.toContain(token);
  });

  it.each([
    ["raw", signed(token)],
    ["URL-encoded", encodeURIComponent(signed(token))],
  ])("looks up the session for a %s signed token", async (_label, bearer) => {
    const { auth, lookups } = authWithSessionLookups();
    await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${bearer}` }) });
    expect(JSON.stringify(lookups)).toContain(token);
  });
});

describe("email invite list", () => {
  const secret = "offline-auth-secret-at-least-32-characters";
  const sent: string[] = [];

  function prismaFor(kind: "absent" | "listed" | "unavailable") {
    const created: unknown[] = [];
    return {
      created,
      client: {
        $queryRaw: vi.fn(async () => {
          if (kind === "unavailable") throw new Error("database unavailable");
          return [{ bypass: "off", key: null, login: "rakazo_app" }];
        }),
        authEmailAllowlist: {
          findUnique: vi.fn(async (_query: { where: { email: string } }) =>
            kind === "listed" ? { email: "ada@example.test", edition: "team" } : null,
          ),
          create: vi.fn(async (input: unknown) => {
            created.push(input);
            return input;
          }),
        },
        user: {
          findMany: vi.fn(async () => []),
          findFirst: vi.fn<() => { id: string; email: string; emailVerified: boolean } | null>(
            () => null,
          ),
        },
        session: {
          findFirst: vi.fn<
            () => {
              id: string;
              token: string;
              userId: string;
              expiresAt: Date;
              updatedAt: Date;
              createdAt: Date;
            } | null
          >(() => null),
          findMany: vi.fn(async () => []),
          deleteMany: vi.fn(async () => ({ count: 1 })),
        },
        spaceMember: { findFirst: vi.fn(async () => ({ userId: "user-1" })) },
        verification: {
          findFirst: vi.fn(async () => null),
          findMany: vi.fn(async () => []),
          create: vi.fn(async ({ data }) => data),
          deleteMany: vi.fn(async () => ({ count: 0 })),
        },
      },
    };
  }

  function authFor(
    kind: "absent" | "listed" | "unavailable",
    emailAllowlist = true,
    options: Partial<
      Pick<
        Parameters<typeof createAuth>[1],
        "identityExchange" | "signupsEnabled" | "signupAllowlist" | "admitsSignup"
      >
    > & { sendError?: Error } = {},
  ) {
    sent.length = 0;
    const prisma = prismaFor(kind);
    const { sendError, ...policy } = options;
    const auth = createAuth(prisma.client as never, {
      secret,
      baseURL: "https://api.example.test",
      webOrigin: "https://app.example.test",
      signupsEnabled: "true",
      signupAllowlist: "",
      ...policy,
      emailAllowlist,
      email: {
        describe: () => ({
          id: "memory",
          contractVersion: "test",
          adapterVersion: "test",
          capabilities: { transactional: true },
        }),
        send: async (message) => {
          if (sendError) throw sendError;
          sent.push(Array.isArray(message.to) ? message.to.join(",") : message.to);
        },
      } satisfies TransactionalEmailProvider,
    });
    return { auth, prisma };
  }

  async function post(
    auth: ReturnType<typeof createAuth>,
    path: string,
    body: unknown,
    authorization?: string,
  ) {
    return auth.handler(
      new Request(`https://api.example.test/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://app.example.test",
          ...(authorization ? { authorization } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it("admits arbitrary OTP requests as free while preserving exact Team entries", async () => {
    const { auth, prisma } = authFor("absent");
    const rows = new Map([
      [FREE_FOR_EVERYONE, "free"],
      ["team@example.test", "team"],
    ]);
    prisma.client.authEmailAllowlist.findUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) => {
        const edition = rows.get(email);
        return edition ? { email, edition } : null;
      },
    );
    const send = (email: string) =>
      post(auth, "/email-otp/send-verification-otp", { email, type: "sign-in" });
    expect((await send("anyone@example.test")).status).toBe(200);
    expect((await send("team@example.test")).status).toBe(200);
    expect(sent).toEqual(["anyone@example.test", "team@example.test"]);
    expect(await lookupEdition(prisma.client as never, "anyone@example.test")).toBe("free");
    expect(await lookupEdition(prisma.client as never, "team@example.test")).toBe("team");

    rows.delete(FREE_FOR_EVERYONE);
    expect((await send("anyone@example.test")).status).toBe(403);
    expect(await lookupEdition(prisma.client as never, "anyone@example.test")).toBeNull();
    expect(await lookupEdition(prisma.client as never, "team@example.test")).toBe("team");
  });

  it("returns a retryable error when the SMTP transport rejects an OTP", async () => {
    const { auth } = authFor("listed", true, {
      sendError: new Error("SMTP 535 fake-secret@example.test"),
    });
    const response = await post(auth, "/email-otp/send-verification-otp", {
      email: "ada@example.test",
      type: "sign-in",
    });
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({ code: "EMAIL_DELIVERY_UNAVAILABLE" });
    expect(body).not.toContain("fake-secret@example.test");
    expect(sent).toEqual([]);
  });

  it.each([
    ["absent", 403, "EMAIL_NOT_INVITED"],
    ["unavailable", 503, "EMAIL_INVITE_UNAVAILABLE"],
  ] as const)(
    "distinguishes a %s invite list before sending or verifying OTP",
    async (kind, status, code) => {
      const { auth } = authFor(kind);
      for (const [path, input] of [
        ["/email-otp/send-verification-otp", { type: "sign-in" }],
        ["/sign-in/email-otp", { otp: "123456" }],
      ] as const) {
        const response = await post(auth, path, { email: "Ada@Example.test", ...input });
        expect(response.status).toBe(status);
        expect(await response.json()).toMatchObject({ code });
      }
      expect(sent).toEqual([]);
    },
  );

  it.each([
    ["absent", 401, "EMAIL_NOT_INVITED", 1],
    ["unavailable", 503, "EMAIL_INVITE_UNAVAILABLE", 0],
  ] as const)(
    "denies verified issuer actions on a %s invite list and revokes only a removed invite",
    async (kind, status, code, deletions) => {
      const key = generateKeyPairSync("ed25519").privateKey;
      const { auth, prisma } = authFor(kind, true, {
        identityExchange: {
          kind: "issuer",
          issuer: "https://api.example.test",
          audience: "test",
          privateKey: key.export({ format: "pem", type: "pkcs8" }).toString(),
        },
      });
      const token = "fakeSessionToken0123456789abcdef";
      prisma.client.user.findFirst.mockReturnValue({
        id: "user-1",
        email: "ada@example.test",
        emailVerified: true,
      });
      prisma.client.session.findFirst.mockReturnValue({
        id: "session-1",
        token,
        userId: "user-1",
        expiresAt: new Date(Date.now() + 60_000),
        updatedAt: new Date(),
        createdAt: new Date(),
      });
      const signature = createHmac("sha256", secret).update(token).digest("base64");
      for (const path of ["/identity/issue", "/remote-device"]) {
        prisma.client.session.deleteMany.mockClear();
        const response = await post(
          auth,
          path,
          { device: "fake-device", nonce: "fake-nonce", publicKey: "fake-key" },
          `Bearer ${token}.${signature}`,
        );
        expect(response.status).toBe(status);
        expect(await response.json()).toMatchObject({ code });
        expect(prisma.client.session.deleteMany).toHaveBeenCalledTimes(deletions);
      }
    },
  );

  it.each([
    { signupsEnabled: "false" },
    { signupAllowlist: "@approved.example.test" },
    { admitsSignup: () => false },
  ])("keeps signup policy private and sends OTP to an existing account (%o)", async (policy) => {
    const { auth, prisma } = authFor("absent", false, policy);
    const requestCode = (email: string) =>
      post(auth, "/email-otp/send-verification-otp", { email, type: "sign-in" });
    const unknownEmail = "new@example.test";
    const denied = await requestCode(unknownEmail);
    expect(denied.status).toBe(200);
    expect(await denied.json()).toEqual({ success: true });
    expect(sent).toEqual([]);
    const verify = await post(auth, "/sign-in/email-otp", { email: unknownEmail, otp: "123456" });
    expect(verify.status).toBe(400);
    expect(await verify.json()).toMatchObject({ code: "INVALID_OTP" });

    const existing = "ada@example.test";
    prisma.client.user.findFirst.mockReturnValue({
      id: "user-1",
      email: existing,
      emailVerified: true,
    });
    const allowed = await requestCode(existing);
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ success: true });
    expect(sent).toEqual([existing]);
  });

  it("does not let an empty signup env list admit an address the invite table omitted", async () => {
    const { auth, prisma } = authFor("absent");
    const response = await post(auth, "/sign-up/email", {
      email: "ada@example.test",
      password: "test-password-123",
      name: "Ada",
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EMAIL_NOT_INVITED" });
    expect(prisma.created).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("leaves sign-in admission unchanged when the invite list is off", async () => {
    const { auth } = authFor("absent", false);
    const response = await post(auth, "/email-otp/send-verification-otp", {
      email: "ada@example.test",
      type: "sign-in",
    });
    const body = (await response.json().catch(() => ({}))) as { code?: string };
    expect(body.code).not.toBe("EMAIL_NOT_INVITED");
  });

  it("blocks account and session creation unless the address is listed", async () => {
    const denied = authFor("absent");
    await expect(
      denied.auth.options.databaseHooks!.user!.create!.before!({
        name: "Ada",
        email: "ada@example.test",
      } as never),
    ).rejects.toMatchObject({ status: "FORBIDDEN", body: { code: "EMAIL_NOT_INVITED" } });
    expect(denied.prisma.created).toEqual([]);
    const sessionHook = denied.auth.options.databaseHooks!.session!.create!.before!;
    await expect(
      sessionHook(
        { userId: "user-1" } as never,
        {
          path: "/sign-in/email",
          context: {
            internalAdapter: {
              findUserById: async () => ({
                id: "user-1",
                email: "ada@example.test",
                emailVerified: true,
              }),
            },
          },
        } as never,
      ),
    ).rejects.toMatchObject({ body: { code: "EMAIL_NOT_INVITED" } });

    const admitted = authFor("listed");
    await expect(
      admitted.auth.options.databaseHooks!.user!.create!.before!({
        name: "Ada",
        email: "ada@example.test",
      } as never),
    ).resolves.toMatchObject({ data: { email: "ada@example.test", name: "Ada" } });
    await expect(
      admitted.auth.options.databaseHooks!.session!.create!.before!(
        { userId: "user-1" } as never,
        {
          path: "/sign-in/email",
          context: {
            internalAdapter: {
              findUserById: async () => ({
                id: "user-1",
                email: "ada@example.test",
                emailVerified: true,
              }),
            },
          },
        } as never,
      ),
    ).resolves.toBeUndefined();
    expect(admitted.prisma.created).toEqual([]);
  });
});
