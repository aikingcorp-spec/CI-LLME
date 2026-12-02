import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ComposioConnector,
  FakeComposioClient,
  SepayBillingProvider,
  skillReadFromTool,
} from "@rakazo/adapters";
import type {
  Bot,
  BotFile,
  BotSharePreview,
  BotSharePreviewItem,
  BotShareSnapshot,
  BotShareSummary,
  CreateBotShareOutput,
  ImportBotShareOutput,
} from "@rakazo/contracts";
import { buildSkillMd } from "@rakazo/core";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import type { PrismaClient } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../index.js";
import { asSystem } from "../system-db.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };

const hasDb = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const describeIntegration = hasDb ? describe : describe.skip;

function tokenFromShareUrl(url: string): string {
  return decodeURIComponent(new URL(url).pathname.split("/").pop()!);
}

describeIntegration("bot share links (postgres)", () => {
  let app: App;
  let db: PrismaClient;
  let stop: () => Promise<void>;
  const composio = new ComposioConnector({ client: new FakeComposioClient() });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const dataDir = mkdtempSync(path.join(tmpdir(), "vnbot-bot-shares-"));

  beforeAll(async () => {
    vi.stubEnv("COMMERCE_DEMO", "1");
    const { createApp } = await import("@rakazo/api/app");
    const handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      composio,
      billing: new SepayBillingProvider({
        bankCode: "TEST",
        bankName: "Test",
        accountNumber: "000",
        accountHolder: "Fixture",
      }),
    });
    app = handles.app;
    db = asSystem(handles.prisma);
    stop = handles.stop;
  });

  afterAll(async () => {
    await stop?.();
    vi.unstubAllEnvs();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("snapshots only instructions, skills, and paused routines without secrets, connections, memory, or chat history", async () => {
    const ownerCookie = await fundedSignup(`share-owner-${stamp}@example.test`);
    const recipientCookie = await fundedSignup(`share-recip-${stamp}@example.test`);
    const owner = await ownerOf(ownerCookie);
    const recipient = await ownerOf(recipientCookie);

    const sourceBot = await rpc<Bot>(app, ownerCookie, "bots/create", {
      name: "Chuyen gia ban hang",
      description: "Tu van khach hang B2B",
      instructions: "Luon hoi ro nhu cau truoc khi bao gia.",
    });

    const skillContent = buildSkillMd({
      name: "Sales Discovery",
      description: "Checklist khai thac nhu cau",
      body: "1. Hoi ngan sach.\n2. Hoi tien do.",
    });
    await rpc(app, ownerCookie, "agentSkills/create", { content: skillContent });
    await rpc(app, ownerCookie, "routines/create", {
      botId: sourceBot.id,
      name: "Bao cao sang",
      prompt: "Tong hop pipeline voi @Sales Discovery",
      crons: ["0 8 * * 1-5"],
      timezone: "Asia/Ho_Chi_Minh",
      active: true,
    });

    // Attach private owner data that must NEVER cross the share boundary.
    await rpc(app, ownerCookie, "agentSecrets/put", {
      name: "OWNER_SECRET_TOKEN",
      value: "super-secret-value-999",
    });
    await composio.begin(
      { provider: "gmail", redirectUrl: "http://127.0.0.1.invalid/callback" },
      {
        operationId: "bot-share-test",
        traceId: "bot-share-test",
        ...owner,
        signal: new AbortController().signal,
      },
    );
    await db.memoryDocument.create({
      data: {
        spaceId: owner.spaceId,
        userId: owner.userId,
        scope: "bot",
        botId: sourceBot.id,
        path: "private-notes.md",
        content: "PRIVATE_MEMORY_DO_NOT_LEAK",
      },
    });
    await db.message.create({
      data: {
        threadId: sourceBot.threadId,
        seq: 1,
        role: "user",
        blocks: [{ kind: "text", text: "PRIVATE_CHAT_HISTORY_DO_NOT_LEAK" }],
      },
    });

    const file = await rpc<{ format: string; snapshot: BotShareSnapshot }>(
      app,
      ownerCookie,
      "botShares/exportFile",
      { botId: sourceBot.id },
    );
    expect(file.format).toBe("vnbot.bot");
    expect(file.snapshot.skills[0]?.content).toBe(skillContent);
    expect(JSON.stringify(file)).not.toContain("super-secret-value-999");
    const fileCookie = await signup(app, "file-" + stamp + "@example.test");
    const copy = await rpc<Bot>(app, fileCookie, "botShares/importFile", {
      file,
      importKey: "fixture-file-import",
    });
    expect(copy.id).not.toBe(sourceBot.id);
    expect(await rpc(app, fileCookie, "botShares/exportFile", { botId: copy.id })).toEqual(file);
    expect(
      await db.routine.findMany({ where: { botId: copy.id }, select: { active: true } }),
    ).toEqual([{ active: false }]);
    const created = await rpc<CreateBotShareOutput>(app, ownerCookie, "botShares/create", {
      botId: sourceBot.id,
      maxRecipients: 2,
    });
    const token = tokenFromShareUrl(created.url);
    const { organizationId } = await db.space.findUniqueOrThrow({ where: { id: owner.spaceId } });
    await db.billingAccount.update({ where: { organizationId }, data: { status: "trialing" } });
    expect(
      (await raw(app, ownerCookie, "botShares/create", { botId: sourceBot.id, maxRecipients: 1 }))
        .status,
    ).toBe(403);
    const noPlan = await signup(app, "unpaid-" + stamp + "@example.test");
    expect(await rpc(app, noPlan, "botShares/preview", { token })).toMatchObject({
      requiresPlan: true,
    });
    expect((await raw(app, noPlan, "botShares/import", { token })).status).toBe(403);

    // Mutate the source bot after creation to prove the link holds a frozen snapshot.
    await rpc(app, ownerCookie, "bots/update", {
      botId: sourceBot.id,
      name: "Changed Name After Share",
      instructions: "Changed instructions after share.",
    });

    // Another user cannot list the owner's share links.
    const foreignList = await raw(app, recipientCookie, "botShares/list", { botId: sourceBot.id });
    expect(foreignList.status).toBeGreaterThanOrEqual(400);

    const preview = await rpc<BotSharePreview>(app, recipientCookie, "botShares/preview", {
      token,
    });
    expect(preview.title).toBe("Chuyen gia ban hang");
    expect(preview.items[0]!.name).toBe("Chuyen gia ban hang");
    expect(preview.items[0]!.instructions).toBe("Luon hoi ro nhu cau truoc khi bao gia.");
    expect(JSON.stringify(preview)).not.toContain("super-secret-value-999");
    expect(JSON.stringify(preview)).not.toContain("PRIVATE_MEMORY_DO_NOT_LEAK");
    expect(JSON.stringify(preview)).not.toContain("PRIVATE_CHAT_HISTORY_DO_NOT_LEAK");

    const imported = await rpc<ImportBotShareOutput>(app, recipientCookie, "botShares/import", {
      token,
    });
    expect(imported.created).toBe(true);
    expect(imported.bot.name).toBe("Chuyen gia ban hang");
    expect(imported.bot.instructions).toBe("Luon hoi ro nhu cau truoc khi bao gia.");

    const recipientRoutines = await db.routine.findMany({ where: { botId: imported.bot.id } });
    expect(recipientRoutines).toHaveLength(1);
    expect(recipientRoutines[0]!.active).toBe(false);
    expect(recipientRoutines[0]!.nextRunAt).toBeNull();

    const recipientSkills = await db.agentSkill.findMany({ where: recipient });
    expect(recipientSkills.map((s) => s.name)).toContain("Sales Discovery");

    // Verify no owner secrets, memories, connections, or chat messages leaked.
    expect(await db.agentSecret.count({ where: { spaceId: recipient.spaceId } })).toBe(0);
    expect(await db.connection.count({ where: recipient })).toBe(0);
    const recipientMemories = await db.memoryDocument.findMany({ where: recipient });
    expect(JSON.stringify(recipientMemories)).not.toContain("PRIVATE_MEMORY_DO_NOT_LEAK");
    const recipientMessages = await db.message.findMany({
      where: { threadId: imported.bot.threadId },
    });
    expect(JSON.stringify(recipientMessages)).not.toContain("PRIVATE_CHAT_HISTORY_DO_NOT_LEAK");

    // Idempotent repeat returns the exact same bot without taking another slot.
    const repeated = await rpc<ImportBotShareOutput>(app, recipientCookie, "botShares/import", {
      token,
    });
    expect(repeated.created).toBe(false);
    expect(repeated.bot.id).toBe(imported.bot.id);

    const listed = await rpc<BotShareSummary[]>(app, ownerCookie, "botShares/list", {
      botId: sourceBot.id,
    });
    expect(listed[0]!.claimedCount).toBe(1);
    expect(listed[0]!.maxRecipients).toBe(2);
  });

  it("allows exactly one recipient to win a concurrent race for the last slot", async () => {
    const ownerCookie = await fundedSignup(`race-owner-${stamp}@example.test`);
    const recipACookie = await fundedSignup(`race-a-${stamp}@example.test`);
    const recipBCookie = await fundedSignup(`race-b-${stamp}@example.test`);
    const recipA = await ownerOf(recipACookie);
    const recipB = await ownerOf(recipBCookie);

    const sourceBot = await rpc<Bot>(app, ownerCookie, "bots/create", {
      name: "Race Bot",
      description: "Only one slot",
      instructions: "Test concurrency.",
    });
    const created = await rpc<CreateBotShareOutput>(app, ownerCookie, "botShares/create", {
      botId: sourceBot.id,
      maxRecipients: 1,
    });
    const token = tokenFromShareUrl(created.url);

    const [resA, resB] = await Promise.all([
      raw(app, recipACookie, "botShares/import", { token }),
      raw(app, recipBCookie, "botShares/import", { token }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const failedBody = JSON.stringify(await (resA.status === 409 ? resA : resB).json());
    expect(failedBody).toContain("BOT_SHARE_FULL");

    const totalImportedBots =
      (await db.bot.count({ where: recipA })) + (await db.bot.count({ where: recipB }));
    expect(totalImportedBots).toBe(1);

    const link = await db.botShareLink.findUniqueOrThrow({ where: { id: created.share.id } });
    expect(link.importedCount).toBe(1);
  });

  it("enforces email allowlist, expiry, and revocation without creating a bot", async () => {
    const ownerCookie = await fundedSignup(`guard-owner-${stamp}@example.test`);
    const allowedEmail = `guard-allowed-${stamp}@example.test`;
    const blockedEmail = `guard-blocked-${stamp}@example.test`;
    const allowedCookie = await fundedSignup(allowedEmail);
    const blockedCookie = await fundedSignup(blockedEmail);
    const blocked = await ownerOf(blockedCookie);

    const sourceBot = await rpc<Bot>(app, ownerCookie, "bots/create", {
      name: "Guarded Bot",
      description: "Restricted access",
      instructions: "Check access.",
    });

    // Email allowlist
    const allowlistShare = await rpc<CreateBotShareOutput>(app, ownerCookie, "botShares/create", {
      botId: sourceBot.id,
      maxRecipients: 2,
      allowedEmails: [allowedEmail],
    });
    const allowlistToken = tokenFromShareUrl(allowlistShare.url);

    const blockedRes = await raw(app, blockedCookie, "botShares/import", { token: allowlistToken });
    expect(blockedRes.status).toBe(403);
    expect(JSON.stringify(await blockedRes.json())).toContain("BOT_SHARE_EMAIL_NOT_ALLOWED");
    expect(await db.bot.count({ where: blocked })).toBe(0);

    expect(
      (await raw(app, allowedCookie, "botShares/preview", { token: allowlistToken })).status,
    ).toBe(403);
    expect(
      (await raw(app, allowedCookie, "botShares/import", { token: allowlistToken })).status,
    ).toBe(403);
    await db.user.update({ where: { email: allowedEmail }, data: { emailVerified: true } });
    const allowedRes = await rpc<ImportBotShareOutput>(app, allowedCookie, "botShares/import", {
      token: allowlistToken,
    });
    expect(allowedRes.created).toBe(true);

    await rpc(app, ownerCookie, "botShares/revoke", { shareId: allowlistShare.share.id });
    expect(
      (await raw(app, allowedCookie, "botShares/preview", { token: allowlistToken })).status,
    ).toBe(409);
    expect(await db.bot.findUnique({ where: { id: allowedRes.bot.id } })).toBeTruthy();

    // Expiry
    const expiringShare = await rpc<CreateBotShareOutput>(app, ownerCookie, "botShares/create", {
      botId: sourceBot.id,
      maxRecipients: 2,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await db.botShareLink.update({
      where: { id: expiringShare.share.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expiredRes = await raw(app, blockedCookie, "botShares/import", {
      token: tokenFromShareUrl(expiringShare.url),
    });
    expect(expiredRes.status).toBe(409);
    expect(JSON.stringify(await expiredRes.json())).toContain("BOT_SHARE_EXPIRED");
    expect(await db.bot.count({ where: blocked })).toBe(0);

    // Revoke
    const revocableShare = await rpc<CreateBotShareOutput>(app, ownerCookie, "botShares/create", {
      botId: sourceBot.id,
      maxRecipients: 2,
    });
    const revoked = await rpc<BotShareSummary>(app, ownerCookie, "botShares/revoke", {
      shareId: revocableShare.share.id,
    });
    expect(revoked.status).toBe("revoked");

    const revokedRes = await raw(app, blockedCookie, "botShares/import", {
      token: tokenFromShareUrl(revocableShare.url),
    });
    expect(revokedRes.status).toBe(409);
    expect(JSON.stringify(await revokedRes.json())).toContain("BOT_SHARE_REVOKED");
    expect(await db.bot.count({ where: blocked })).toBe(0);
  });

  it("shares linked craft and references across three organizations by file and link", async () => {
    const sender = await fundedSignup("package-owner-" + stamp + "@example.test");
    const permitted = await fundedSignup("package-paid-" + stamp + "@example.test");
    const limited = await fundedSignup("package-trial-" + stamp + "@example.test");
    const [a, b, c] = await Promise.all([ownerOf(sender), ownerOf(permitted), ownerOf(limited)]);
    const orgs = await db.space.findMany({
      where: { id: { in: [a.spaceId, b.spaceId, c.spaceId] } },
      select: { organizationId: true },
    });
    expect(new Set(orgs.map((o) => o.organizationId)).size).toBe(3);
    async function trial(spaceId: string) {
      const { organizationId } = await db.space.findUniqueOrThrow({ where: { id: spaceId } });
      await db.billingAccount.update({
        where: { organizationId },
        data: { status: "trialing", trialEndsAt: new Date(Date.now() + 86400000) },
      });
    }
    await trial(c.spaceId);
    vi.stubEnv("COMMERCE_DEMO", "1");
    vi.stubEnv("VNBOT_BOT_CATALOG_URL", "https://catalog.invalid/share-roles");
    vi.stubEnv(
      "VNBOT_PRIVATE_CATALOG_FILE",
      fileURLToPath(
        new URL("../../../../docs/examples/kho-bot/demo-content.json", import.meta.url),
      ),
    );
    const originalFetch = fetch;
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
      String(url).startsWith("https://catalog.invalid/")
        ? Promise.resolve(Response.json(bundled))
        : originalFetch(url, init),
    );
    try {
      const { bot } = await rpc<{ bot: Bot }>(app, sender, "bots/createFromTemplate", {
        templateId: "demo-doi-chieu",
        version: 3,
      });
      const name = "Doi chieu";
      const copy = await rpc<{ skillId: string }>(app, sender, "bots/copyOfficialSkill", {
        botId: bot.id,
        name,
      });
      const edited = "Owner edited this comparison method";
      await rpc(app, sender, "agentSkills/update", { skillId: copy.skillId, body: edited });
      const ownName = "Owner notes";
      const ownContent = buildSkillMd({
        name: ownName,
        description: "Original craft",
        body: "Share my original notes",
      });
      const own = await rpc<{ id: string }>(app, sender, "agentSkills/create", {
        content: ownContent,
      });
      await rpc(app, sender, "agentSkills/setDestination", {
        botId: bot.id,
        skillId: own.id,
        destination: "bot",
      });
      async function plugin(actor: typeof a, body: string) {
        const install = await db.capabilityInstall.create({
          data: {
            ...actor,
            kind: "plugin",
            name: "Example",
            source: "https://private.invalid/example",
            version: "1",
            config: {},
          },
        });
        return db.agentSkill.create({
          data: {
            ...actor,
            installId: install.id,
            source: "plugin",
            name: "Plugin note",
            description: "Plugin",
            content: body,
          },
        });
      }
      const fromPlugin = await plugin(a, "private plugin body");
      await db.botSkill.create({ data: { botId: bot.id, skillId: fromPlugin.id } });
      await plugin(b, "recipient plugin body");
      const share = await rpc<CreateBotShareOutput>(app, sender, "botShares/create", {
        botId: bot.id,
        maxRecipients: 2,
      });
      const token = tokenFromShareUrl(share.url);
      await trial(a.spaceId);
      const file = await rpc<BotFile>(app, sender, "botShares/exportFile", { botId: bot.id });
      expect(file.snapshot.version).toBe(2);
      expect(JSON.stringify(file)).toContain(edited);
      expect(JSON.stringify(file)).not.toContain(bot.instructions);
      expect(JSON.stringify(file)).not.toContain("private plugin body");
      expect(JSON.stringify(file)).not.toContain("private.invalid");
      expect((await skillReadFromTool(db, { ...a, botId: bot.id }, { name })).content).toContain(
        edited,
      );
      for (const [cookie, actor, hasAccess] of [
        [limited, c, false],
        [permitted, b, true],
      ] as const) {
        const link = await rpc<BotSharePreview>(app, cookie, "botShares/preview", { token });
        const view = await rpc<BotSharePreviewItem>(app, cookie, "botShares/previewFile", { file });
        expect(view).toEqual(link.items[0]);
        expect(view.skills.some((s) => s.content.includes(edited))).toBe(hasAccess);
        expect(view.skills.some((s) => s.content === ownContent)).toBe(true);
        if (!hasAccess) expect(view.needs?.join(" ")).toContain("Có trong gói Starter");
        const byLink = await rpc<ImportBotShareOutput>(app, cookie, "botShares/import", { token });
        const byFile = await rpc<Bot>(app, cookie, "botShares/importFile", {
          file,
          importKey: "package-file-import",
        });
        for (const current of [byLink.bot, byFile]) {
          const read = (skill: string) =>
            skillReadFromTool(db, { ...actor, botId: current.id }, { name: skill });
          expect((await read(ownName)).content).toBe(ownContent);
          expect((await read(name)).content ?? "").toEqual(
            hasAccess ? expect.stringContaining(edited) : "",
          );
          expect((await read("Plugin note")).content ?? "").toBe(
            hasAccess ? "recipient plugin body" : "",
          );
          expect(await db.capabilityInstall.count({ where: { botId: current.id } })).toBe(
            hasAccess ? 1 : 0,
          );
          expect(await db.routine.count({ where: { botId: current.id, active: true } })).toBe(0);
        }
      }
      if (file.snapshot.version !== 2 || !file.snapshot.official) throw Error("Missing package");
      const forged = structuredClone(file);
      if (forged.snapshot.version === 2) {
        forged.snapshot.official!.access = "free";
        for (const s of forged.snapshot.skills) if (s.basedOn) s.basedOn.access = "free";
      }
      expect(
        JSON.stringify(await rpc(app, limited, "botShares/previewFile", { file: forged })),
      ).not.toContain(edited);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  async function fundedSignup(email: string) {
    const cookie = await signup(app, email);
    const { userId } = await ownerOf(cookie);
    const { organizationId } = await db.member.findFirstOrThrow({
      where: { userId, role: "owner" },
    });
    await db.billingAccount.upsert({
      where: { organizationId },
      create: {
        organizationId,
        customerId: organizationId,
        prepaid: true,
        status: "active",
        byokTier: "standard",
      },
      update: { status: "active" },
    });
    return cookie;
  }

  async function ownerOf(cookie: string) {
    const me = await rpc<{ userId: string; spaceId: string }>(app, cookie, "me");
    return { userId: me.userId, spaceId: me.spaceId };
  }
});

async function signup(app: App, email: string): Promise<string> {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "password1234", name: email.split("@")[0] }),
  });
  if (!response.ok) throw new Error(`signup failed (${response.status}): ${await response.text()}`);
  return sessionCookieHeader(response);
}

async function raw(app: App, cookie: string, procedure: string, input?: unknown) {
  return app.request(`/rpc/${procedure}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ json: input ?? {} }),
  });
}

async function rpc<T>(app: App, cookie: string, procedure: string, input?: unknown): Promise<T> {
  const response = await raw(app, cookie, procedure, input);
  const text = await response.text();
  if (!response.ok) throw new Error(`${procedure} failed (${response.status}): ${text}`);
  return (JSON.parse(text) as { json: T }).json;
}
