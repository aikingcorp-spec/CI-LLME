import { createHmac, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunSandbox, FakeSandboxProvider } from "@rakazo/adapters";
import { LOCAL_COMPUTER_HOST_PATH, LOCAL_SETTINGS_TOKEN_HEADER } from "@rakazo/contracts";
import { LOCAL_SIGNUP_COOKIE, localSignupKey } from "@rakazo/core/node/local-signup";
import { asSystem, bootstrapUserSpace, runAsSystem } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../../../../packages/testkit/src/index.js";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const origin = "http://127.0.0.1:5173";
const osToken = "ab".repeat(32);
const bridgeToken = "cd".repeat(32);
const authSecret = "native-host-choice-test-secret-32-characters";

it.skipIf(!databaseUrl).each([
  { sandboxProvider: "docker", nativeToken: true, bridge: true, expected: true },
  { sandboxProvider: "docker", nativeToken: false, bridge: false, expected: false },
  { sandboxProvider: "local-vm", nativeToken: true, bridge: false, expected: true },
  { sandboxProvider: "fake", nativeToken: true, bridge: true, expected: false },
  { sandboxProvider: "none", nativeToken: true, bridge: true, expected: true },
  { sandboxProvider: "none", nativeToken: true, bridge: false, expected: false },
  { sandboxProvider: "none", nativeToken: false, bridge: true, expected: false },
  { sandboxProvider: "e2b", nativeToken: true, bridge: true, expected: false },
])("derives native host choice from the configured bridge and actor (%j)", async (fixture) => {
  vi.stubEnv("SANDBOX_HOST_URL", fixture.bridge ? "http://127.0.0.1:45175" : "");
  vi.stubEnv("SANDBOX_HOST_TOKEN", fixture.bridge ? bridgeToken : "");
  const dataDir = await mkdtemp(join(tmpdir(), "vnbot-host-choice-"));
  const email = `host-choice-${randomUUID()}@example.test`;
  const userIds: string[] = [];
  const organizationIds: string[] = [];
  const handles = await createApp({
    databaseUrl: databaseUrl!,
    dataDir,
    sandboxProvider: fixture.sandboxProvider,
    sandbox: new FakeSandboxProvider(),
    sandboxFallbackReason: fixture.sandboxProvider === "none" ? "runtime-stopped" : undefined,
    desktopStackToken: fixture.nativeToken ? osToken : undefined,
    authSecret,
    agentRuntime: "scripted",
    wakeupDriver: "memory",
    signupsEnabled: "true",
    signupAllowlist: "",
    webOrigin: origin,
    authUrl: origin,
  });
  const system = asSystem(handles.prisma);
  async function profile(cookie: string, spaceId?: string, canChoose = fixture.expected) {
    for (const procedure of ["me", "bootstrap"]) {
      const response = await handles.app.request(`/rpc/${procedure}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin,
          ...(spaceId ? { "x-rakazo-space-id": spaceId } : {}),
        },
        body: JSON.stringify({ json: {} }),
      });
      expect(response.status).toBe(200);
      const payload = await response.json();
      expect(JSON.stringify(payload)).not.toContain(bridgeToken);
      expect(JSON.stringify(payload)).not.toContain(osToken);
      const me = procedure === "me" ? payload.json : payload.json.me;
      expect(me.canChooseHostComputer).toBe(canChoose);
      yieldProfile.push(me);
    }
  }
  const yieldProfile: Array<{ sandboxProvider: string; computerHost: string | null }> = [];
  try {
    const signup = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        ...(fixture.nativeToken
          ? { cookie: `${LOCAL_SIGNUP_COOKIE}=${localSignupKey(osToken)}` }
          : {}),
      },
      body: JSON.stringify({ email, password: "test-password-123", name: "Host tester" }),
    });
    expect(signup.status).toBeLessThan(400);
    const cookie = sessionCookieHeader(signup);
    const user = await system.user.findUniqueOrThrow({ where: { email } });
    userIds.push(user.id);
    await system.user.update({ where: { id: user.id }, data: { emailVerified: true } });
    const ownSpaces = await system.space.findMany({
      where: { createdByUserId: user.id },
      select: { id: true, organizationId: true },
    });
    organizationIds.push(...ownSpaces.map((s) => s.organizationId));
    await profile(cookie);
    if (fixture.sandboxProvider === "docker" && fixture.nativeToken) {
      // A06/A18: an existing isolated Team computer keeps its home across sign-in.
      const { id: spaceId, organizationId } = ownSpaces[0]!;
      await system.deploymentSettings.update({
        where: { id: "default" },
        data: { computerHost: "docker" },
      });
      const computer = await system.computer.create({
        data: {
          spaceId,
          userId: user.id,
          scope: "team",
          scopeKey: "team:" + spaceId + ":" + user.id,
          homeKey: randomUUID(),
          kind: "docker",
          homeRevision: "team-files",
        },
      });
      for (const role of ["member", "guest"]) {
        const id = randomUUID();
        userIds.push(id);
        await system.user.create({
          data: { id, email: id + "@example.test", name: "Team account", emailVerified: true },
        });
        await system.member.create({
          data: { id: randomUUID(), organizationId, userId: id, role, createdAt: new Date() },
        });
        await system.spaceMember.upsert({
          where: { spaceId_userId: { spaceId, userId: id } },
          update: { role },
          create: {
            id: randomUUID(),
            organizationId,
            spaceId,
            userId: id,
            role,
            createdAt: new Date(),
          },
        });
        const token = randomUUID();
        await system.session.create({
          data: { id: token, token, userId: id, expiresAt: new Date(Date.now() + 3600000) },
        });
        const signed =
          token + "." + createHmac("sha256", authSecret).update(token).digest("base64");
        yieldProfile.length = 0;
        await profile("better-auth.session_token=" + encodeURIComponent(signed), spaceId, false);
        expect(yieldProfile).toEqual(
          Array(2).fill(expect.objectContaining({ computerHost: null, sandboxProvider: "docker" })),
        );
      }
      expect(await system.computer.findUniqueOrThrow({ where: { id: computer.id } })).toMatchObject(
        { homeKey: computer.homeKey, homeRevision: "team-files" },
      );
    }
    if (fixture.sandboxProvider === "none" && fixture.bridge && fixture.nativeToken) {
      const selectHost = async (computerHost: "this-mac" | "docker", status = 200) => {
        const response = await handles.app.request(LOCAL_COMPUTER_HOST_PATH, {
          method: "POST",
          headers: { [LOCAL_SETTINGS_TOKEN_HEADER]: osToken },
          body: JSON.stringify({ computerHost }),
        });
        expect(response.status).toBe(status);
      };
      await system.deploymentSettings.update({
        where: { id: "default" },
        data: { computerHost: null },
      });
      const onChoiceRequested = vi.fn(async () => {});
      const sandbox = await createRunSandbox("none", {
        prisma: handles.prisma,
        hostComputerUrl: "http://127.0.0.1:45175",
        hostComputerToken: bridgeToken,
        onChoiceRequested,
        unavailableReason: "runtime-stopped",
      });
      const context = {
        userId: user.id,
        spaceId: ownSpaces[0]!.id,
        operationId: "test",
        traceId: "test",
        signal: new AbortController().signal,
      };
      await expect(sandbox.assertProvisionAllowed!("home", context)).rejects.toThrow(
        "Chọn nơi bot làm việc",
      );
      expect(onChoiceRequested).toHaveBeenCalledWith(context.userId);
      yieldProfile.length = 0;
      await profile(cookie);
      expect(yieldProfile).toEqual(
        Array(2).fill(
          expect.objectContaining({
            computerHost: null,
            computerHostRequested: true,
            sandboxFallbackReason: "runtime-stopped",
          }),
        ),
      );
      await selectHost("this-mac");
      yieldProfile.length = 0;
      await profile(cookie);
      expect(yieldProfile).toEqual([
        expect.objectContaining({ sandboxProvider: "desktop", computerHost: "this-mac" }),
        expect.objectContaining({ sandboxProvider: "desktop", computerHost: "this-mac" }),
      ]);
      const guestId = randomUUID();
      userIds.push(guestId);
      await system.user.create({
        data: { id: guestId, email: `${guestId}@example.test`, emailVerified: true, name: "Guest" },
      });
      const guestSpace = await runAsSystem(
        "seed own personal Space for native access refusal",
        () => bootstrapUserSpace(handles.prisma, { id: guestId }),
      );
      const guestOrganization = await system.space.findUniqueOrThrow({
        where: { id: guestSpace.spaceId },
        select: { organizationId: true },
      });
      organizationIds.push(guestOrganization.organizationId);
      const token = randomUUID();
      await system.session.create({
        data: { id: token, token, userId: guestId, expiresAt: new Date(Date.now() + 3600000) },
      });
      const signed = token + "." + createHmac("sha256", authSecret).update(token).digest("base64");
      await expect(
        sandbox.assertProvisionAllowed!("home", { ...context, userId: guestId }),
      ).rejects.toThrow("nhờ chủ máy");
      const guestCookie = "better-auth.session_token=" + encodeURIComponent(signed);
      await system.deploymentSettings.update({
        where: { id: "default" },
        data: { computerModeNoticeOwnerId: user.id },
      });
      const dismiss = (session: string) =>
        handles.app.request("/rpc/dismissComputerModeNotice", {
          method: "POST",
          headers: { "content-type": "application/json", origin, cookie: session },
          body: JSON.stringify({ json: {} }),
        });
      expect((await dismiss(guestCookie)).status).toBe(403);
      yieldProfile.length = 0;
      await profile(cookie);
      expect(yieldProfile).toEqual(
        Array(2).fill(expect.objectContaining({ computerModeNoticePending: true })),
      );
      expect((await dismiss(cookie)).status).toBe(200);
      yieldProfile.length = 0;
      await profile(cookie);
      for (const me of yieldProfile) expect(me).not.toHaveProperty("computerModeNoticePending");
      for (const procedure of ["me", "bootstrap"]) {
        const response = await handles.app.request(`/rpc/${procedure}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin, cookie: guestCookie },
          body: JSON.stringify({ json: {} }),
        });
        expect(response.status).toBe(200);
        const payload = await response.json();
        const me = procedure === "me" ? payload.json : payload.json.me;
        expect(me).toMatchObject({
          canChooseHostComputer: false,
          memberComputerDisabled: true,
          sandboxProvider: "none",
          computerHost: null,
        });
      }
      const botId = randomUUID();
      const original = await system.computer.create({
        data: {
          spaceId: ownSpaces[0]!.id,
          userId: user.id,
          scope: "dedicated",
          scopeKey: "bot:" + botId,
          homeKey: botId,
          kind: "desktop",
          homeRevision: "original-files",
        },
      });
      await system.bot.create({
        data: {
          id: botId,
          name: "Test",
          color: "blue",
          userId: user.id,
          spaceId: ownSpaces[0]!.id,
          computerId: original.id,
          thread: { create: { spaceId: ownSpaces[0]!.id, userId: user.id } },
        },
      });
      const linkedComputer = async () =>
        (await system.bot.findUniqueOrThrow({ where: { id: botId }, include: { computer: true } }))
          .computer!;
      await system.computer.update({ where: { id: original.id }, data: { state: "booting" } });
      await selectHost("docker", 409);
      expect((await linkedComputer()).id).toBe(original.id);
      await system.computer.update({ where: { id: original.id }, data: { state: "stopped" } });
      await selectHost("docker");
      await expect(sandbox.assertProvisionAllowed!("home", context)).rejects.toThrow(
        "đã thử khởi động Docker",
      );
      const isolated = await linkedComputer();
      expect(isolated.id).not.toBe(original.id);
      expect(isolated.homeKey).not.toBe(original.homeKey);
      expect(isolated.homeRevision).toBe("empty");
      await selectHost("this-mac");
      expect(await linkedComputer()).toMatchObject({
        id: original.id,
        homeRevision: "original-files",
      });
      await selectHost("docker");
      expect((await linkedComputer()).id).toBe(isolated.id);
      yieldProfile.length = 0;
      await profile(cookie);
      expect(yieldProfile.every((me) => me.sandboxProvider === "none")).toBe(true);
    }
  } finally {
    try {
      await system.organization.deleteMany({ where: { id: { in: organizationIds } } });
      await system.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await handles.stop();
      await rm(dataDir, { recursive: true, force: true });
      vi.unstubAllEnvs();
    }
  }
});
