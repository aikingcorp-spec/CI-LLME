import { generateKeyPairSync, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { EmailEmulator } from "@rakazo/adapters";
import {
  addAllowlistEmail,
  createAuth,
  FREE_FOR_EVERYONE,
  issueRemoteEnterTicket,
  lookupEdition,
  removeAllowlistEmail,
} from "@rakazo/auth";
import { createRemoteDeviceKey } from "@rakazo/auth/remote-device-key";
import { unavailableRemoteAccessProvider } from "@rakazo/core";
import { LOCAL_SIGNUP_COOKIE, localSignupKey } from "@rakazo/core/node/local-signup";
import {
  createDb,
  createPool,
  createSpaceInvite,
  deployMigrations,
  enrollRemoteDeviceKey,
  listRemoteHosts,
  provisionRuntimeRole,
  recordRemoteHostMember,
  remoteDeviceKeyFor,
  removeSpaceMember,
  revokeRemoteHostMember,
  runAsSystem,
} from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { localSignupAdmitter } from "./computers/local-settings.js";
import { loadEnv } from "./env.js";
import { actSignedRemoteHost } from "./remote-registry-server.js";
import { admitRemoteVisitor } from "./remote-visitor.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;

it.skipIf(!databaseUrl || !migrationUrl).each(["on", "team"] as const)(
  "signs in a fresh Free desktop and revokes tunnel access with AUTH_EMAIL_ALLOWLIST=%s",
  { timeout: 90_000 },
  async (mode) => {
    if (!databaseUrl || !migrationUrl) throw new Error("Both fixture database URLs are required");
    const suffix = randomUUID().replaceAll("-", "");
    const dbName = `auth_free_local_${suffix}`;
    const freeEmail = `free-${suffix}@example.test`;
    const teamEmail = `team-${suffix}@example.test`;
    const issuerOrigin = mode === "on" ? "https://app.vnbot.run" : "https://issuer.example.test";
    const localOrigin = "http://127.0.0.1:5173";
    const audience = "test-desktop";
    const stackToken = "ab".repeat(32);
    const appCookie = `${LOCAL_SIGNUP_COOKIE}=${localSignupKey(stackToken)}`;
    const inDb = (base: string) => new URL(`/${dbName}`, base).href;
    const localMigrationUrl = inDb(migrationUrl);
    const localDatabaseUrl = inDb(databaseUrl);
    const admin = createPool(migrationUrl);
    const central = createDb(databaseUrl);
    const local = createDb(localDatabaseUrl);
    const mailbox = new EmailEmulator();
    const keys = generateKeyPairSync("ed25519");
    const issuerConfig = {
      kind: "issuer",
      issuer: issuerOrigin,
      audience,
      privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    } as const;
    const env = loadEnv({
      DATABASE_URL: databaseUrl,
      NODE_ENV: "test",
      AUTH_EMAIL_ALLOWLIST: mode,
      SIGNUPS_ENABLED: mode === "on" ? "false" : "true",
      SIGNUP_ALLOWLIST: mode === "on" ? "@legacy.example.test" : undefined,
      RAKAZO_IDENTITY_EXCHANGE: JSON.stringify(issuerConfig),
    });
    expect(env.emailAllowlist).toBe("team");
    const issuer = createAuth(central.prisma, {
      secret: "offline-free-issuer-auth-test-key-over-32-characters",
      baseURL: issuerOrigin,
      webOrigin: issuerOrigin,
      emailAllowlist: env.emailAllowlist,
      signupsEnabled: env.signupsEnabled,
      signupAllowlist: env.signupAllowlist,
      requireVerifiedEmail: true,
      identityExchange: env.identityExchange,
      enrollRemoteDevice: (input) => enrollRemoteDeviceKey(central.prisma, input),
      email: mailbox,
    });
    const ownerDevice = `owner-${suffix}`;
    const device = createRemoteDeviceKey();
    const desktop = createAuth(local.prisma, {
      secret: "offline-free-local-auth-test-key-over-32-characters",
      baseURL: localOrigin,
      webOrigin: localOrigin,
      signupsEnabled: "true",
      signupAllowlist: undefined,
      admitsSignup: localSignupAdmitter(stackToken),
      identityExchange: {
        kind: "local",
        issuer: issuerOrigin,
        centralOrigin: issuerOrigin,
        centralAuthUrl: `${issuerOrigin}/api/auth`,
        audience,
        deviceId: ownerDevice,
        publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
        devicePrivateKey: device.privateKey,
      },
      resolveRemoteEnter: (input) => admitRemoteVisitor(local.prisma, input),
    });
    const post = (
      auth: ReturnType<typeof createAuth>,
      origin: string,
      path: string,
      body: object,
      cookie?: string,
    ) =>
      auth.handler(
        new Request(`${origin}/api/auth${path}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin,
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify(body),
        }),
      );
    const sendCode = async (email: string) => {
      const sent = await post(issuer, issuerOrigin, "/email-otp/send-verification-otp", {
        email,
        type: "sign-in",
      });
      expect(sent.status).toBe(200);
      const message = mailbox.sent.at(-1);
      expect(message?.to).toBe(email);
      const otp = message?.text?.match(/\b[0-9]{6}\b/)?.[0];
      if (!otp) throw new Error("The fixture mailbox did not receive a sign-in code");
      return { email, otp };
    };
    const provision = vi.fn(async () => ({ objectId: "test-tunnel" }));
    const release = vi.fn(async () => {});
    const sendDeviceAction = (
      accountId: string,
      deviceId: string,
      email: string,
      request: { action: string; enabled?: boolean; confirmed?: boolean } = { action: "present" },
    ) =>
      actSignedRemoteHost({
        prisma: central.prisma,
        provider: { provision, release },
        tokens: new Map([["test-tunnel", "test-connector"]]),
        signed: { accountId, deviceId, request },
        editionFor: () => lookupEdition(central.prisma, email, "team-only"),
      });
    await admin.query(`CREATE DATABASE "${dbName}"`);
    try {
      await deployMigrations({
        migrationUrl: localMigrationUrl,
        dbPackageDir: fileURLToPath(new URL("../../../packages/db", import.meta.url)),
      });
      expect(await provisionRuntimeRole(localMigrationUrl, localDatabaseUrl)).toEqual({});
      vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
        const request = new Request(url, init);
        expect(new URL(url).origin).toBe(issuerOrigin);
        return issuer.handler(request);
      });
      await runAsSystem("check the Free fixture has no invite row", async () => {
        expect(
          await central.prisma.authEmailAllowlist.findMany({
            where: { email: { in: [freeEmail, FREE_FOR_EVERYONE] } },
          }),
        ).toEqual([]);
      });
      if (mode === "on") {
        const noPasswordSignup = await post(issuer, issuerOrigin, "/sign-up/email", {
          email: freeEmail,
          name: "Private signup policy fixture",
          password: "fixture-user-password",
        });
        expect(noPasswordSignup.status).toBe(400);
        expect(await noPasswordSignup.json()).toMatchObject({ code: "REGISTRATION_CLOSED" });
      }
      const freeCode = await sendCode(freeEmail);
      // The managed loopback stack still requires the app window's cookie for first signup.
      const missingCookie = await post(desktop, localOrigin, "/sign-in/email-otp", freeCode);
      expect(missingCookie.status).toBe(400);
      expect(await missingCookie.json()).toMatchObject({ code: "INVALID_OTP" });
      const signedIn = await post(desktop, localOrigin, "/sign-in/email-otp", freeCode, appCookie);
      expect(signedIn.status, await signedIn.clone().text()).toBe(200);
      const localCookie = signedIn.headers.get("set-cookie")?.split(";")[0];
      if (!localCookie) throw new Error("Expected a local session cookie");
      const localSession = await desktop.api.getSession({
        headers: new Headers({ cookie: localCookie }),
      });
      expect(localSession?.user).toMatchObject({ email: freeEmail, emailVerified: true });
      if (!localSession) throw new Error("Expected a verified local session");
      const owner = await remoteDeviceKeyFor(central.prisma, ownerDevice);
      if (!owner) throw new Error("Expected the issuer to bind the verified Free device");
      expect(owner).toMatchObject({ publicKey: device.publicKey, revokedAt: null });
      expect(await lookupEdition(central.prisma, freeEmail, "team-only")).toBe("free");
      expect((await sendDeviceAction(owner.accountId, ownerDevice, freeEmail)).body).toMatchObject({
        portal: { edition: "free", devices: [] },
      });
      const enable = { action: "set", enabled: true, confirmed: true };
      const refused = await sendDeviceAction(owner.accountId, ownerDevice, freeEmail, enable);
      expect(refused.body).toMatchObject({ kind: "conflict", changed: false });
      expect(refused.connectorToken).toBeUndefined();
      expect(provision).not.toHaveBeenCalled();
      expect((await post(desktop, localOrigin, "/sign-out", {}, localCookie)).status).toBe(200);
      expect(
        await desktop.api.getSession({ headers: new Headers({ cookie: localCookie }) }),
      ).toBeNull();
      const repeat = await post(
        desktop,
        localOrigin,
        "/sign-in/email-otp",
        await sendCode(freeEmail),
      );
      expect(repeat.status).toBe(200);
      expect(await repeat.json()).toMatchObject({ user: { id: localSession.user.id } });

      await runAsSystem("approve the tunnel fixture account", () =>
        addAllowlistEmail(central.prisma, teamEmail),
      );
      const teamSignIn = await post(
        issuer,
        issuerOrigin,
        "/sign-in/email-otp",
        await sendCode(teamEmail),
      );
      expect(teamSignIn.status).toBe(200);
      const teamToken = teamSignIn.headers.get("set-auth-token");
      if (!teamToken) throw new Error("Expected an issuer session");
      const teamSession = await issuer.api.getSession({
        headers: new Headers({ authorization: `Bearer ${teamToken}` }),
      });
      if (!teamSession) throw new Error("Expected a verified issuer account");
      const teamId = teamSession.user.id;
      expect(await lookupEdition(central.prisma, teamEmail, "team-only")).toBe("team");
      const teamDevice = `team-host-${suffix}`;
      expect((await sendDeviceAction(teamId, teamDevice, teamEmail)).body).toMatchObject({
        portal: { edition: "team", devices: [{ deviceId: teamDevice }] },
      });
      expect(provision).not.toHaveBeenCalled();
      const enabled = await sendDeviceAction(teamId, teamDevice, teamEmail, enable);
      expect(enabled.body).toMatchObject({ kind: "enabled", changed: true });
      expect(enabled.connectorToken).toBe("test-connector");

      // A local host checks Space membership even for a fresh ticket from its pinned issuer.
      const ownerSpace = await runAsSystem("find the fixture host's Space", () =>
        local.prisma.spaceMember.findFirstOrThrow({ where: { userId: localSession.user.id } }),
      );
      const spaceOwner = { spaceId: ownerSpace.spaceId, userId: localSession.user.id };
      const { token: invite } = await runAsSystem("create a host Space invite", () =>
        createSpaceInvite(local.prisma, spaceOwner),
      );
      const guestTicket = () =>
        issueRemoteEnterTicket(issuerConfig, {
          subject: teamId,
          device: ownerDevice,
          email: teamEmail,
        });
      const guest = await post(desktop, localOrigin, "/remote-enter", {
        ticket: await guestTicket(),
        invite,
      });
      expect(guest.status, await guest.clone().text()).toBe(200);
      const guestCookie = guest.headers.get("set-cookie")?.split(";")[0];
      if (!guestCookie) throw new Error("Expected a guest session cookie");
      const guestSession = await desktop.api.getSession({
        headers: new Headers({ cookie: guestCookie }),
      });
      if (!guestSession) throw new Error("Expected the invited guest");
      expect(guestSession.user.id).not.toBe(localSession.user.id);
      // Separately, the central registry stops listing a Team host after it revokes a member.
      await recordRemoteHostMember(central.prisma, {
        deviceId: teamDevice,
        invitedBy: teamId,
        accountId: owner.accountId,
      });
      const access = unavailableRemoteAccessProvider();
      const guestPortal = () =>
        listRemoteHosts(central.prisma, access, {
          accountId: owner.accountId,
          now: new Date(),
          includeOwned: false,
        });
      expect((await guestPortal()).devices.map((entry) => entry.deviceId)).toContain(teamDevice);
      await revokeRemoteHostMember(central.prisma, {
        deviceId: teamDevice,
        accountId: owner.accountId,
      });
      expect((await guestPortal()).devices).toEqual([]);
      await runAsSystem("remove the guest from the Space", () =>
        removeSpaceMember(local.prisma, { ...spaceOwner, memberUserId: guestSession.user.id }),
      );
      expect(
        (await post(desktop, localOrigin, "/remote-enter", { ticket: await guestTicket() })).status,
      ).toBe(401);
      await runAsSystem("withdraw the test owner's tunnel access", () =>
        removeAllowlistEmail(central.prisma, teamEmail, "team-only"),
      );
      const withdrawn = await sendDeviceAction(teamId, teamDevice, teamEmail);
      expect(withdrawn.body).toMatchObject({ portal: { edition: "free", devices: [] } });
      expect(withdrawn.connectorToken).toBeUndefined();
      expect(release).toHaveBeenCalledWith({ objectId: "test-tunnel" });
      expect(
        (
          await issuer.api.getSession({
            headers: new Headers({ authorization: `Bearer ${teamToken}` }),
          })
        )?.user.id,
      ).toBe(teamId);
    } finally {
      vi.unstubAllGlobals();
      await runAsSystem("remove the tunnel fixture invite", () =>
        removeAllowlistEmail(central.prisma, teamEmail, "team-only"),
      );
      await local.prisma.$disconnect();
      await local.pool.end();
      await central.prisma.$disconnect();
      await central.pool.end();
      await admin.query(`DROP DATABASE "${dbName}"`);
      await admin.end();
    }
  },
);
