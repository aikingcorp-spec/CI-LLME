import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BillingEmulator,
  ComposioConnector,
  FakeComposioClient,
  runSkillCatalog,
  skillReadFromTool,
} from "@rakazo/adapters";
import type { Bot, BotTemplateListing, MessageBlock } from "@rakazo/contracts";
import { BOT_TEMPLATE_CHANGED } from "@rakazo/contracts";
import { buildSkillMd, findBotTemplate } from "@rakazo/core";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import type { PrismaClient } from "@rakazo/db";
import { createDb, installedOfficialPackage } from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../index.js";
import { asSystem } from "../system-db.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };
type Created = { bot: Bot; created: boolean };

const hasDb = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const describeIntegration = hasDb ? describe : describe.skip;

const briefing = findBotTemplate("morning-briefing")!;
const triage = findBotTemplate("inbox-triage")!;

describeIntegration("bot templates", () => {
  let app: App;
  let db: PrismaClient;
  let stop: () => Promise<void>;
  const composio = new ComposioConnector({ client: new FakeComposioClient() });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const dataDir = mkdtempSync(path.join(tmpdir(), "rakazo-bot-templates-"));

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
    });
    app = handles.app;
    db = asSystem(handles.prisma);
    stop = handles.stop;
  });

  let entries = [briefing, triage].map((template) => ({
    ...template,
    category: "Công việc",
    requiredPlan: "free",
  }));
  beforeEach(() => {
    entries = [briefing, triage].map((template) => ({
      ...template,
      category: "Công việc",
      requiredPlan: "free",
    }));
    vi.stubEnv("VNBOT_BOT_CATALOG_URL", "https://catalog.invalid/" + Math.random());
    const nativeFetch = fetch;
    vi.stubGlobal("fetch", (url: RequestInfo | URL, options?: RequestInit) =>
      String(url).startsWith("https://catalog.invalid/")
        ? Promise.resolve(Response.json({ version: 1, templates: entries }))
        : nativeFetch(url, options),
    );
  });
  it("imports an employee from its catalog id through confirmation RPC and gates premium content", async () => {
    const cookie = await signup(app, `employee-${stamp}@example.test`);
    const owner = await ownerOf(cookie);
    const localFetch = fetch;
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
      String(url).startsWith("https://catalog.invalid/")
        ? Promise.resolve(Response.json(bundled))
        : localFetch(url, init),
    );
    const listings = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    const role = listings.find((t) => t.id === "demo-lich-thu")!;
    const input = { templateId: role.id, version: role.version };
    const { bot } = await rpc<Created>(app, cookie, "bots/createFromTemplate", input);
    expect(bot.name).toBe(role.name);
    expect(bot.avatarSet).toBe("vnbot");
    expect((await rpc<Created>(app, cookie, "bots/createFromTemplate", input)).bot.id).toBe(bot.id);
    expect(
      (await rpc<BotTemplateListing[]>(app, cookie, "bots/templates")).find((t) => t.id === role.id)
        ?.botId,
    ).toBe(bot.id);
    expect(
      (await installedOfficialPackage(db, owner.spaceId, bot.id))?.template.skills,
    ).toHaveLength(role.skills.length);
    expect(await db.capabilityInstall.count({ where: { botId: bot.id } })).toBe(1);
    expect(await db.memoryDocument.findMany({ where: { botId: bot.id, scope: "bot" } })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ content: role.setupKnowledge![0]!.content }),
      ]),
    );
    expect(await db.routine.findMany({ where: { botId: bot.id } })).toEqual([
      expect.objectContaining({ active: false }),
    ]);
    const locked = listings.find((t) => t.id === "demo-doi-chieu")!;
    const premiumInput = { templateId: locked.id, version: locked.version };
    expect(locked.locked).toBe(true);
    expect((await raw(app, cookie, "bots/createFromTemplate", premiumInput)).status).toBe(403);
    const space = await db.space.findUniqueOrThrow({ where: { id: owner.spaceId } });
    await db.$executeRaw`INSERT INTO catalog_content_gifts ("organizationId","packageRef",owns,updates) VALUES (${space.organizationId},${locked.id},true,'forever')`;
    vi.stubEnv("COMMERCE_DEMO", "1");
    vi.stubEnv(
      "VNBOT_PRIVATE_CATALOG_FILE",
      fileURLToPath(
        new URL("../../../../docs/examples/kho-bot/demo-content.json", import.meta.url),
      ),
    );
    const gift = await rpc<Created>(app, cookie, "bots/createFromTemplate", premiumInput);
    expect(gift.bot.name).toBe(locked.name);
    expect(await db.routine.findFirst({ where: { botId: gift.bot.id } })).toMatchObject({
      active: false,
    });
  });

  it("C02 refuses a locked import even through direct RPC", async () => {
    entries[0]!.requiredPlan = "pro";
    const cookie = await signup(app, `lock-${stamp}@example.test`);
    expect(
      (await raw(app, cookie, "bots/createFromTemplate", { templateId: briefing.id, version: 1 }))
        .status,
    ).toBe(403);
  });
  it("C02 opens the Starter catalog and refuses the Team template", async () => {
    const cookie = await signup(app, `starter-${stamp}@example.test`);
    const owner = await ownerOf(cookie);
    const { organizationId } = await db.space.findUniqueOrThrow({ where: { id: owner.spaceId } });
    await db.billingAccount.create({
      data: {
        organizationId,
        customerId: `catalog-${stamp}`,
        prepaid: true,
        byokTier: "standard",
        status: "active",
        currentPeriodEndsAt: new Date(Date.now() + 86_400_000),
      },
    });
    entries[0]!.requiredPlan = "pro";
    entries[1]!.requiredPlan = "standard";
    const { createApp } = await import("@rakazo/api/app");
    const billed = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      composio,
      billing: new BillingEmulator(),
    });
    try {
      const catalog = await rpc<BotTemplateListing[]>(billed.app, cookie, "bots/templates");
      expect(catalog.map((item) => item.locked)).toEqual([true, false]);
      expect(
        (
          await raw(billed.app, cookie, "bots/createFromTemplate", {
            templateId: briefing.id,
            version: 1,
          })
        ).status,
      ).toBe(403);
      expect(
        (await raw(app, cookie, "bots/createFromTemplate", { templateId: triage.id, version: 1 }))
          .status,
      ).toBe(403);
    } finally {
      await billed.stop();
    }
  });
  it("C03 previews a newer version and updates only after confirmation", async () => {
    const cookie = await signup(app, `upgrade-${stamp}@example.test`);
    const { bot } = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: briefing.id,
      version: 1,
    });
    const owner = await ownerOf(cookie);
    const server = await db.mcpServer.create({
      data: {
        ...owner,
        slug: "calendar",
        name: "Lịch",
        transport: "http",
        endpoint: "https://calendar.invalid",
      },
    });
    const connection = await db.botMcpServer.create({
      data: { ...owner, botId: bot.id, serverId: server.id },
    });
    expect(
      (await rpc<Bot[]>(app, cookie, "bots/list")).find((item) => item.id === bot.id)?.fromTemplate,
    ).toBe(true);
    await db.memoryDocument.create({
      data: {
        ...owner,
        botId: bot.id,
        scope: "bot",
        path: "lich-hop.md",
        content: "Ghi nhớ giờ họp của tôi.",
      },
    });
    const pinned = await db.bot.update({
      where: { id: bot.id },
      data: { modelProvider: "fixture", modelId: "pinned" },
    });
    await db.routine.updateMany({
      where: { botId: bot.id },
      data: { crons: ["15 8 * * *"], timezone: "Asia/Ho_Chi_Minh", active: true },
    });
    const routines = await db.routine.findMany({ where: { botId: bot.id } });
    const memory = await db.memoryDocument.findMany({ where: { botId: bot.id } });
    const messages = await db.message.findMany({ where: { threadId: bot.threadId! } });
    entries[0] = {
      ...entries[0]!,
      version: 2,
      instructions: "Hướng dẫn mới",
      skills: [{ ...briefing.skills[0]!, body: "Nội dung mới" }],
      routines: [{ ...briefing.routines[0]!, name: "Lịch mới" }],
    };
    vi.stubEnv("VNBOT_BOT_CATALOG_URL", "https://catalog.invalid/upgrade");
    const catalog = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(catalog[0]?.previous).toMatchObject({ version: 1, instructions: briefing.instructions });
    expect((await db.bot.findUniqueOrThrow({ where: { id: bot.id } })).instructions).toBe(
      briefing.instructions,
    );
    await rpc(app, cookie, "bots/updateFromTemplate", {
      botId: bot.id,
      templateId: briefing.id,
      version: 2,
      instructions: "replace",
    });
    expect((await db.bot.findUniqueOrThrow({ where: { id: bot.id } })).instructions).toBe(
      "Hướng dẫn mới",
    );
    expect(
      (await db.bot.findUniqueOrThrow({ where: { id: bot.id } })).templateSnapshot,
    ).toMatchObject({ id: briefing.id, version: 2 });
    await rpc(app, cookie, "bots/updateFromTemplate", {
      botId: bot.id,
      templateId: briefing.id,
      version: 2,
    });
    expect(await db.routine.findMany({ where: { botId: bot.id } })).toEqual(routines);
    expect(
      (await installedOfficialPackage(db, owner.spaceId, bot.id))?.template.skills[0]?.body,
    ).toBe("Nội dung mới");
    expect(await db.bot.findUniqueOrThrow({ where: { id: bot.id } })).toMatchObject({
      computerId: pinned.computerId,
      modelProvider: "fixture",
      modelId: "pinned",
    });
    entries[0] = { ...entries[0]!, version: 3, instructions: "Third instructions" };
    vi.stubEnv("VNBOT_BOT_CATALOG_URL", "https://catalog.invalid/upgrade-again");
    await rpc(app, cookie, "bots/updateFromTemplate", {
      templateId: briefing.id,
      version: 3,
      botId: bot.id,
      instructions: "keep",
    });
    expect(await db.bot.findUniqueOrThrow({ where: { id: bot.id } })).toMatchObject({
      instructions: "Hướng dẫn mới",
      templateSnapshot: { version: 3 },
    });
    expect(await db.botMcpServer.findUnique({ where: { id: connection.id } })).toEqual(connection);
    expect(await db.memoryDocument.findMany({ where: { botId: bot.id } })).toEqual(memory);
    expect(await db.message.findMany({ where: { threadId: bot.threadId! } })).toEqual(messages);
  });

  afterAll(async () => {
    await stop?.();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("creates the bot, its skill and a paused routine, and asks only for missing apps", async () => {
    const cookie = await signup(app, `template-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    // Gmail is already connected, so only the calendar is asked for.
    await composio.begin(
      { provider: "gmail", redirectUrl: "http://127.0.0.1.invalid/callback" },
      {
        operationId: "template-test",
        traceId: "template-test",
        ...owner,
        signal: new AbortController().signal,
      },
    );

    const before = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(before.find((item) => item.id === briefing.id)).toMatchObject({
      ...briefing,
      botId: null,
    });

    const { bot, created } = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: briefing.id,
      version: briefing.version,
    });
    expect(created).toBe(true);
    expect([bot.name, bot.description, bot.instructions]).toEqual([
      briefing.name,
      briefing.description,
      briefing.instructions,
    ]);

    const official = await installedOfficialPackage(db, owner.spaceId, bot.id);
    expect(official?.template.skills).toEqual(briefing.skills);
    expect(await db.agentSkill.count({ where: owner })).toBe(0);
    const routines = await db.routine.findMany({ where: { botId: bot.id } });
    expect(routines.map((row) => [row.name, row.prompt, row.crons, row.active])).toEqual([
      ["Morning briefing", briefing.routines[0]!.prompt, ["30 7 * * 1-5"], false],
    ]);
    expect(routines[0]!.nextRunAt).toBeNull();
    // Nothing runs for the user: no intro, and no routine until they turn it on.
    expect(await db.run.count({ where: { botId: bot.id } })).toBe(0);

    const messages = await db.message.findMany({
      where: { threadId: bot.threadId! },
      orderBy: { createdAt: "asc" },
    });
    const blocks = messages.flatMap((message) => message.blocks as MessageBlock[]);
    expect(blocks.map((block) => block.kind)).toEqual(["app_connect", "import_setup"]);
    expect(blocks[0]).toMatchObject({ kind: "app_connect", name: "Google Calendar" });
    expect(blocks[1]).toEqual({
      kind: "import_setup",
      items: [{ kind: "routine", routineId: routines[0]!.id, name: "Morning briefing" }],
    });

    const after = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(after.find((item) => item.id === briefing.id)?.botId).toBe(bot.id);
    expect(await db.agentImport.findMany({ where: owner, select: { source: true } })).toEqual([
      { source: "template" },
    ]);
  });

  it("returns the existing bot on a repeat, even from an older preview, until it is deleted", async () => {
    const cookie = await signup(app, `template-repeat-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    const input = { templateId: triage.id, version: triage.version };

    const stale = await raw(app, cookie, "bots/createFromTemplate", { ...input, version: 999 });
    expect(stale.status).toBe(412);
    expect(JSON.stringify(await stale.json())).toContain(BOT_TEMPLATE_CHANGED);
    expect(await db.bot.count({ where: owner })).toBe(0);

    const results = await Promise.all([
      rpc<Created>(app, cookie, "bots/createFromTemplate", input),
      rpc<Created>(app, cookie, "bots/createFromTemplate", input),
    ]);
    expect(results[0]!.bot.id).toBe(results[1]!.bot.id);
    const again = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      ...input,
      version: 999,
    });
    expect([again.bot.id, again.created]).toEqual([results[0]!.bot.id, false]);
    expect(await db.bot.count({ where: owner })).toBe(1);
    expect(await db.routine.count({ where: owner })).toBe(1);

    // An archived bot no longer counts: the listing offers Create, which makes a new bot.
    await rpc(app, cookie, "bots/archive", { botId: again.bot.id });
    const listed = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(listed.find((item) => item.id === triage.id)?.botId).toBeNull();
    // A refused create keeps the archived bot's record, so restoring it brings it back as Open.
    expect(
      (await raw(app, cookie, "bots/createFromTemplate", { ...input, version: 999 })).status,
    ).toBe(412);
    await rpc(app, cookie, "bots/restore", { botId: again.bot.id });
    const restored = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(restored.find((item) => item.id === triage.id)?.botId).toBe(again.bot.id);
    await rpc(app, cookie, "bots/archive", { botId: again.bot.id });
    const replacement = await rpc<Created>(app, cookie, "bots/createFromTemplate", input);
    expect(replacement.created).toBe(true);
    expect(replacement.bot.id).not.toBe(again.bot.id);
    const repeated = await rpc<Created>(app, cookie, "bots/createFromTemplate", input);
    expect([repeated.bot.id, repeated.created]).toEqual([replacement.bot.id, false]);

    await rpc(app, cookie, "bots/remove", { botId: replacement.bot.id });
    const fresh = await rpc<Created>(app, cookie, "bots/createFromTemplate", input);
    expect(fresh.created).toBe(true);
    expect(fresh.bot.id).not.toBe(replacement.bot.id);
    // Each new copy reuses the unchanged skill the first one added instead of adding another.
    const skills = await db.agentSkill.findMany({ where: owner, select: { name: true } });
    expect(skills).toEqual([]);
    const routine = await db.routine.findFirstOrThrow({ where: { botId: fresh.bot.id } });
    expect(routine.prompt).toBe("Triage my new email with @Inbox triage.");
  });

  it("keeps an official skill separate from a personal skill with the same name", async () => {
    const cookie = await signup(app, `template-clash-${stamp}@rakazo.test`);
    entries[1] = { ...entries[1]!, instructions: "Use @Inbox triage." };
    const existing = buildSkillMd({ name: "Inbox triage", description: "Mine", body: "Mine." });
    await rpc(app, cookie, "agentSkills/create", { content: existing });
    // The name the preview showed in the user's language is the one the bot gets.
    const { bot } = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: triage.id,
      version: triage.version,
      name: "Posteingang sortieren",
    });
    expect((await db.bot.findUniqueOrThrow({ where: { id: bot.id } })).instructions).toBe(
      "Use @Inbox triage.",
    );
    expect(bot.name).toBe("Posteingang sortieren");
    const owner = await ownerOf(cookie);
    const skills = await db.agentSkill.findMany({ where: owner, orderBy: { name: "asc" } });
    expect(skills.map((row) => row.name)).toEqual(["Inbox triage"]);
    expect(skills[0]!.content).toBe(existing);
    const scope = { botId: bot.id, spaceId: owner.spaceId, chatUserId: owner.userId };
    expect((await runSkillCatalog(db, scope)).find((s) => s.name === "Inbox triage")).toMatchObject(
      { catalogSource: "bot-official", readOnly: true },
    );
    expect(
      await skillReadFromTool(db, { ...owner, botId: bot.id }, { name: "Inbox triage" }),
    ).toMatchObject({ source: "official", readOnly: true });
    const mine = await rpc<{ skillId: string }>(app, cookie, "bots/copyOfficialSkill", {
      botId: bot.id,
      name: "Inbox triage",
    });
    expect(await db.agentSkill.findUnique({ where: { id: mine.skillId } })).toMatchObject({
      source: "user",
      basedOn: { ref: triage.id },
    });
    expect((await runSkillCatalog(db, scope)).find((s) => s.name === "Inbox triage")).toMatchObject(
      { catalogSource: "bot-own", id: mine.skillId },
    );
    const routine = await db.routine.findFirstOrThrow({ where: { botId: bot.id } });
    expect(routine.prompt).toBe("Triage my new email with @Inbox triage.");

    // Made again after the first copy goes, it reuses the renamed, unchanged skill.
    await rpc(app, cookie, "bots/remove", { botId: bot.id });
    const again = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: triage.id,
      version: triage.version,
    });
    expect((await db.bot.findUniqueOrThrow({ where: { id: again.bot.id } })).instructions).toBe(
      "Use @Inbox triage.",
    );
    const after = await db.agentSkill.findMany({ where: owner, orderBy: { name: "asc" } });
    expect(after.map((row) => row.name)).toEqual(["Inbox triage", "Inbox triage"]);
    expect(await db.capabilityInstall.findFirst({ where: { botId: bot.id } })).toBeNull();
    const next = await db.routine.findFirstOrThrow({ where: { botId: again.bot.id } });
    expect(next.prompt).toBe("Triage my new email with @Inbox triage.");
  });

  it("writes nothing when the last write fails", async () => {
    const cookie = await signup(app, `template-rollback-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    const count = async () => ({
      bots: await db.bot.count({ where: owner }),
      routines: await db.routine.count({ where: owner }),
      skills: await db.agentSkill.count({ where: owner }),
      packages: await db.capabilityInstall.count({ where: owner }),
      imports: await db.agentImport.count({ where: owner }),
    });
    const before = await count();
    const ownerDb = createDb(process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL!);
    await ownerDb.prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION bot_template_test_fail() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'injected failure'; END $$ LANGUAGE plpgsql`);
    await ownerDb.prisma.$executeRawUnsafe(
      `CREATE TRIGGER bot_template_test_fail BEFORE INSERT ON agent_imports
       FOR EACH ROW EXECUTE FUNCTION bot_template_test_fail()`,
    );
    try {
      const response = await raw(app, cookie, "bots/createFromTemplate", {
        templateId: briefing.id,
        version: briefing.version,
      });
      expect(response.status).toBeGreaterThanOrEqual(400);
    } finally {
      await ownerDb.prisma.$executeRawUnsafe(
        "DROP TRIGGER IF EXISTS bot_template_test_fail ON agent_imports",
      );
      await ownerDb.prisma.$disconnect();
    }
    expect(await count()).toEqual(before);
  });

  async function ownerOf(cookie: string) {
    const me = await rpc<{ userId: string; spaceId: string }>(app, cookie, "me");
    return { spaceId: me.spaceId, userId: me.userId };
  }
});

async function signup(app: App, email: string) {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1:5173" },
    body: JSON.stringify({ email, password: "test-password-123", name: "Template User" }),
  });
  expect(response.status).toBeLessThan(400);
  return sessionCookieHeader(response);
}

async function rpc<T>(app: App, cookie: string, proc: string, body: unknown = {}): Promise<T> {
  const res = await raw(app, cookie, proc, body);
  const text = await res.text();
  const parsed = JSON.parse(text) as { json?: T; error?: { message?: string } };
  if (res.status >= 400 || parsed.error) {
    throw new Error(`${proc} ${res.status}: ${parsed.error?.message ?? text}`);
  }
  return parsed.json as T;
}

async function raw(app: App, cookie: string, proc: string, body: unknown) {
  return app.request(`/rpc/${proc}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: "http://127.0.0.1:5173" },
    body: JSON.stringify({ json: body }),
  });
}
