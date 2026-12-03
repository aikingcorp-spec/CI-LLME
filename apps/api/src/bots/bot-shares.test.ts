import { createRouterClient } from "@orpc/server";
import type { Actor, Bot } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { botSharesChangesScope } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import type { AgentImportServices } from "./agent-import.js";
import {
  botSharePlan,
  buildBotShareSnapshot,
  createBotShare,
  hashBotShareToken,
  importBotShare,
  listBotShares,
  previewBotShare,
  revokeBotShare,
} from "./bot-shares.js";

const ownerActor: Actor = {
  spaceId: "space-owner",
  userId: "user-owner",
  email: "owner@example.test",
  isDeploymentOwner: true,
};

const recipientA: Actor = {
  spaceId: "space-a",
  userId: "user-a",
  email: "alice@example.test",
  isDeploymentOwner: false,
};

const recipientB: Actor = {
  spaceId: "space-b",
  userId: "user-b",
  email: "bob@example.test",
  isDeploymentOwner: false,
};

function makeBot(id: string, spaceId: string, name: string, overrides?: Partial<Bot>): Bot {
  const now = new Date().toISOString();
  return {
    id,
    spaceId,
    name,
    title: "",
    description: "Sales helper",
    instructions: "Always qualify leads.",
    color: "#2A92FE",
    avatarSet: "vnbot",
    notifyOnFinish: true,
    pinned: false,
    sectionId: null,
    archivedAt: null,
    unread: false,
    parentBotId: null,
    memoryScope: null,
    threadId: `thread-${id}`,
    preview: "",
    status: "idle",
    runErrorId: null,
    computerMode: "team",
    updatedAt: now,
    createdAt: now,
    voiceId: null,
    autoSpeak: false,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    teamChatAmbientEnabled: false,
    teamChatRules: "",
    fleetManagement: true,
    replyMode: "chat",
    disabledBuiltinTools: [],
    webhookConfigured: false,
    spawnKey: null,
    ...overrides,
  };
}

type StoredLink = {
  id: string;
  spaceId: string;
  ownerUserId: string;
  tokenHash: string;
  title: string;
  maxRecipients: number;
  importedCount: number;
  allowedEmails: string[];
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  ownerUser: { name: string | null; email: string };
  items: { id: string; sourceBotId: string | null; position: number; snapshot: unknown }[];
};

type StoredClaim = {
  id: string;
  shareLinkId: string;
  recipientUserId: string;
  recipientSpaceId: string | null;
  importedBotIds: string[];
};

function createFakeBotShareStore() {
  const links = new Map<string, StoredLink>();
  const claims = new Map<string, StoredClaim>();
  const bots = new Map<string, { id: string; spaceId: string; userId: string; bot: Bot }>();
  const agentImports = new Map<
    string,
    { spaceId: string; userId: string; importKey: string; botId: string; requestDigest: string }
  >();
  let nextLinkId = 1;
  let nextBotId = 1;

  const ownerBot = {
    id: "bot-owner-1",
    spaceId: ownerActor.spaceId,
    userId: ownerActor.userId,
    name: "Sales Coach",
    description: "Helps qualify leads",
    instructions: "Ask 3 discovery questions before pitching.",
    color: "#2A92FE",
    avatarSet: "vnbot",
    archivedAt: null,
    webhookSecretId: "secret-should-never-leak",
    modelProvider: "openai",
    modelId: "gpt-5",
  };

  const ownerSkills = [
    {
      source: "user",
      botLinks: [],
      id: "skill-1",
      name: "Lead Intake",
      description: "Qualify inbound leads",
      content: "---\nname: Lead Intake\ndescription: Qualify inbound leads\n---\nAsk budget.",
    },
    {
      source: "user",
      botLinks: [],
      id: "skill-2",
      name: "Family Budget",
      description: "Owner's own finances, unrelated to this bot",
      content: "---\nname: Family Budget\n---\nprivate-skill-should-stay-home",
    },
  ];

  const ownerRoutines = [
    {
      name: "Morning brief",
      prompt: "Run @Lead Intake summary",
      crons: ["0 8 * * 1-5"],
      timezone: "Asia/Ho_Chi_Minh",
      webhookEnabled: true,
      emailSenders: ["private@example.test"],
    },
    {
      name: "Webhook only",
      prompt: "Triggered by private webhook",
      crons: [],
      timezone: "UTC",
      webhookEnabled: true,
    },
  ];

  const createdRoutines: Array<{ botId: string; active: boolean; nextRunAt: Date | null }> = [];
  const createdSkills: Array<{ spaceId: string; name: string }> = [];

  const claimKey = (shareLinkId: string, recipientUserId: string) =>
    `${shareLinkId}:${recipientUserId}`;

  const txClient = {
    $executeRaw: vi.fn(async () => 0),
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("current_setting(")) {
        return [{ bypass: "off", key: "", login: "app" }];
      }
      if (sql.includes("set_config(")) {
        return [];
      }
      if (sql.includes('UPDATE "bot_share_links"')) {
        const linkId = String(values[0]);
        const link = links.get(linkId);
        if (
          !link ||
          link.revokedAt !== null ||
          (link.expiresAt !== null && link.expiresAt.getTime() <= Date.now()) ||
          link.importedCount >= link.maxRecipients
        ) {
          return [];
        }
        link.importedCount += 1;
        link.updatedAt = new Date();
        return [{ id: link.id }];
      }
      return [];
    }),
    botShareLink: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; tokenHash?: string } }) => {
        if (where.id) return links.get(where.id) ?? null;
        if (where.tokenHash) {
          return [...links.values()].find((l) => l.tokenHash === where.tokenHash) ?? null;
        }
        return null;
      }),
    },
    botShareClaim: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: {
            shareLinkId_recipientUserId: { shareLinkId: string; recipientUserId: string };
          };
        }) => {
          const { shareLinkId, recipientUserId } = where.shareLinkId_recipientUserId;
          return claims.get(claimKey(shareLinkId, recipientUserId)) ?? null;
        },
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            shareLinkId: string;
            recipientUserId: string;
            recipientSpaceId: string | null;
            importedBotIds: string[];
          };
        }) => {
          const key = claimKey(data.shareLinkId, data.recipientUserId);
          if (claims.has(key)) {
            const err = new Error("unique") as Error & { code: string };
            err.code = "P2002";
            throw err;
          }
          const row: StoredClaim = { id: `claim-${claims.size + 1}`, ...data };
          claims.set(key, row);
          return row;
        },
      ),
    },
    memoryDocument: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: "mem-1", revision: 1 })),
    },
    memoryRevision: { create: vi.fn(async () => ({})) },
    botSkill: { create: vi.fn(async () => ({})), createMany: vi.fn(async () => ({ count: 0 })) },
    agentSkill: {
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: { spaceId: string; name: string } }) => {
        createdSkills.push({ spaceId: data.spaceId, name: data.name });
        return { id: `created-skill-${createdSkills.length}`, name: data.name };
      }),
    },
    mcpServer: { findMany: vi.fn(async () => []) },
    thread: {
      findFirstOrThrow: vi.fn(async ({ where }: { where: { botId: string } }) => ({
        id: `thread-${where.botId}`,
      })),
      update: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        nextMessageSeq: 1,
        nextEventSeq: 1,
        spaceId: "space-a",
      })),
    },
    routine: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: { botId: string; name: string; active: boolean; nextRunAt: Date | null };
        }) => {
          createdRoutines.push({
            botId: data.botId,
            active: data.active,
            nextRunAt: data.nextRunAt,
          });
          return { id: `routine-${createdRoutines.length}`, name: data.name };
        },
      ),
    },
    message: { create: vi.fn(async () => ({ id: "msg-1" })) },
    event: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ seq: 1 })),
    },
    agentImport: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            spaceId: string;
            userId: string;
            importKey: string;
            botId: string;
            requestDigest: string;
          };
        }) => {
          agentImports.set(`${data.spaceId}:${data.userId}:${data.importKey}`, data);
          return data;
        },
      ),
    },
  };

  const prisma = {
    bot: {
      findFirst: vi.fn(
        async ({ where }: { where: { id?: string; spaceId?: string; userId?: string } }) => {
          if (where.id === ownerBot.id && (!where.spaceId || where.spaceId === ownerBot.spaceId)) {
            if (where.userId && where.userId !== ownerBot.userId) return null;
            return ownerBot;
          }
          if (where.id) {
            const imported = bots.get(where.id);
            if (!imported) return null;
            if (where.userId && imported.userId !== where.userId) return null;
            if (where.spaceId && imported.spaceId !== where.spaceId) return null;
            return imported.bot;
          }
          return null;
        },
      ),
    },
    agentSkill: {
      findMany: vi.fn(async ({ where }: { where: { AND?: Array<{ id?: { in?: string[] } }> } }) => {
        if (where.AND) return [];
        // The owner rows only serve the source snapshot.

        return ownerSkills;
      }),
    },
    routine: {
      findMany: vi.fn(async () => ownerRoutines),
    },
    user: {
      findUnique: vi.fn(async () => ({
        timezone: "Asia/Ho_Chi_Minh",
        email: recipientA.email,
        emailVerified: true,
      })),
    },
    agentImport: {
      findFirst: vi.fn(
        async ({ where }: { where: { spaceId: string; userId: string; importKey: string } }) =>
          agentImports.get(`${where.spaceId}:${where.userId}:${where.importKey}`) ?? null,
      ),
    },
    botShareLink: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            spaceId: string;
            ownerUserId: string;
            tokenHash: string;
            title: string;
            maxRecipients: number;
            allowedEmails: string[];
            expiresAt: Date | null;
            items: {
              create: { sourceBotId: string | null; position: number; snapshot: unknown }[];
            };
          };
        }) => {
          const now = new Date();
          const row: StoredLink = {
            id: `share-${nextLinkId++}`,
            spaceId: data.spaceId,
            ownerUserId: data.ownerUserId,
            tokenHash: data.tokenHash,
            title: data.title,
            maxRecipients: data.maxRecipients,
            importedCount: 0,
            allowedEmails: data.allowedEmails,
            expiresAt: data.expiresAt,
            revokedAt: null,
            createdAt: now,
            updatedAt: now,
            ownerUser: { name: "Expert Owner", email: ownerActor.email },
            items: data.items.create.map((item, idx) => ({
              id: `item-${nextLinkId}-${idx}`,
              ...item,
            })),
          };
          links.set(row.id, row);
          return row;
        },
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: {
            spaceId: string;
            ownerUserId: string;
            items: { some: { sourceBotId: string } };
          };
        }) =>
          [...links.values()]
            .filter(
              (l) =>
                l.spaceId === where.spaceId &&
                l.ownerUserId === where.ownerUserId &&
                l.items.some((item) => item.sourceBotId === where.items.some.sourceBotId),
            )
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      ),
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; spaceId: string; ownerUserId: string } }) => {
          const found = links.get(where.id);
          if (!found) return null;
          if (found.spaceId !== where.spaceId || found.ownerUserId !== where.ownerUserId) {
            return null;
          }
          return found;
        },
      ),
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { id?: string; tokenHash?: string };
          include?: { claims?: { where?: { recipientUserId?: string } } };
        }) => {
          const found = where.id
            ? (links.get(where.id) ?? null)
            : ([...links.values()].find((l) => l.tokenHash === where.tokenHash) ?? null);
          if (!found) return null;
          const recipientUserId = include?.claims?.where?.recipientUserId;
          const matchedClaims = recipientUserId
            ? [...claims.values()].filter(
                (c) => c.shareLinkId === found.id && c.recipientUserId === recipientUserId,
              )
            : [];
          return { ...found, claims: matchedClaims };
        },
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: { revokedAt?: Date } }) => {
          const found = links.get(where.id)!;
          if (data.revokedAt !== undefined) found.revokedAt = data.revokedAt;
          found.updatedAt = new Date();
          return found;
        },
      ),
    },
    botShareClaim: txClient.botShareClaim,
  } as unknown as PrismaClient;

  const publishSpaceChange = vi.fn(async () => {});
  const events = { publishSpaceChange };

  const services: AgentImportServices = {
    prisma,
    hasModelConnection: async () => false,
    mcpCredentialValues: async () => null,
    connectedProviders: async () => new Set(),
    validateBotModel: async () => null,
    stdioAllowed: async () => () => false,
    prepareModelKey: async () => undefined,
    writeModelKey: async () => null,
    afterModelKey: () => {},
    prepareMcpServer: async () => null,
    insertMcpServer: async () => {
      throw new Error("unexpected");
    },
    routineTriggers: { email: false, messageProviders: [] },
    assertRoutineSchedule: () => {},
    routineNextRunAt: () => null,
    routineRowData: (actor, input, nextRunAt) => ({
      spaceId: actor.spaceId,
      userId: actor.userId,
      botId: input.botId,
      name: input.name,
      prompt: input.prompt,
      crons: input.crons,
      timezone: input.timezone,
      active: input.active,
      nextRunAt,
    }),
    announceRoutine: async () => {},
    createBot: async (actor, input) => {
      const id = `imported-bot-${nextBotId++}`;
      const bot = makeBot(id, actor.spaceId, input.name, {
        description: input.description,
        instructions: input.instructions,
        color: input.color ?? "#2A92FE",
        avatarSet: input.avatarSet ?? "vnbot",
      });
      await input.seed(txClient as unknown as Parameters<typeof input.seed>[0], id);
      bots.set(id, { id, spaceId: actor.spaceId, userId: actor.userId, bot });
      return bot;
    },
    findBot: async (actor, botId) => {
      const entry = bots.get(botId);
      if (!entry || entry.userId !== actor.userId || entry.spaceId !== actor.spaceId) return null;
      return entry.bot;
    },
    notifyThread: async () => {},
  };

  return {
    prisma,
    events,
    publishSpaceChange,
    services,
    links,
    bots,
    createdRoutines,
    createdSkills,
  };
}

function tokenFromUrl(url: string): string {
  return decodeURIComponent(new URL(url).pathname.split("/").pop()!);
}

describe("bot-shares service", () => {
  it("captures an allowlisted snapshot without secrets or non-scheduled triggers and hashes the token", async () => {
    const store = createFakeBotShareStore();
    const created = await createBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      { botId: "bot-owner-1", maxRecipients: 3 },
      "https://app.vnbot.test",
    );

    const token = tokenFromUrl(created.url);
    expect(token.length).toBeGreaterThanOrEqual(40);
    const storedLink = store.links.get(created.share.id)!;
    expect(storedLink.tokenHash).toBe(hashBotShareToken(token));
    expect(storedLink.tokenHash).not.toBe(token);

    const snapshot = storedLink.items[0]!.snapshot as Record<string, unknown>;
    expect(Object.keys(snapshot).sort()).toEqual([
      "avatarSet",
      "color",
      "description",
      "instructions",
      "name",
      "routines",
      "skills",
      "version",
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("secret-should-never-leak");
    expect(JSON.stringify(snapshot)).not.toContain("private@example.test");
    expect(JSON.stringify(snapshot)).not.toContain("Webhook only");
    expect(JSON.stringify(snapshot)).not.toContain("private-skill-should-stay-home");
    expect(store.publishSpaceChange).toHaveBeenCalledWith(
      botSharesChangesScope(ownerActor.userId),
      "botShares",
    );
  });

  it("blocks non-owners from listing or revoking share links", async () => {
    const store = createFakeBotShareStore();
    const created = await createBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      { botId: "bot-owner-1", maxRecipients: 2 },
      "https://app.vnbot.test",
    );

    await expect(
      listBotShares(store.prisma, { ...recipientA, spaceId: ownerActor.spaceId }, "bot-owner-1"),
    ).rejects.toMatchObject({ kind: "FORBIDDEN" });

    await expect(
      revokeBotShare({ prisma: store.prisma, events: store.events }, recipientA, created.share.id),
    ).rejects.toMatchObject({ code: "BOT_SHARE_NOT_FOUND" });
  });

  it("previews and imports a bot with paused routines, idempotent re-import, and owner realtime signal", async () => {
    const store = createFakeBotShareStore();
    const created = await createBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      { botId: "bot-owner-1", maxRecipients: 2 },
      "https://app.vnbot.test",
    );
    const token = tokenFromUrl(created.url);

    const preview = await previewBotShare(store.prisma, recipientA, token);
    expect(preview.sharedByName).toBe("Expert Owner");
    expect(preview.alreadyImportedBotId).toBeNull();
    expect(preview.items[0]!.skills).toEqual([
      {
        name: "Lead Intake",
        description: "Qualify inbound leads",
        content: "---\nname: Lead Intake\ndescription: Qualify inbound leads\n---\nAsk budget.",
      },
    ]);
    expect(preview.items[0]!.routines).toHaveLength(1);

    store.publishSpaceChange.mockClear();
    const first = await importBotShare(
      { prisma: store.prisma, events: store.events },
      store.services,
      recipientA,
      token,
    );
    expect(first.created).toBe(true);
    expect(first.bot.name).toBe("Sales Coach");
    expect(store.createdRoutines).toEqual([
      { botId: first.bot.id, active: false, nextRunAt: null },
    ]);
    expect(store.links.get(created.share.id)!.importedCount).toBe(1);
    expect(store.publishSpaceChange).toHaveBeenCalledExactlyOnceWith(
      botSharesChangesScope(ownerActor.userId),
      "botShares",
    );

    // Idempotent repeat returns the existing bot and does not consume a second slot.
    const second = await importBotShare(
      { prisma: store.prisma, events: store.events },
      store.services,
      recipientA,
      token,
    );
    expect(second.created).toBe(false);
    expect(second.bot.id).toBe(first.bot.id);
    expect(store.links.get(created.share.id)!.importedCount).toBe(1);

    const previewAfter = await previewBotShare(store.prisma, recipientA, token);
    expect(previewAfter.alreadyImportedBotId).toBe(first.bot.id);
    expect(previewAfter.alreadyImportedSpaceId).toBe(recipientA.spaceId);
  });

  it("enforces maxRecipients atomically when two recipients race for the last slot", async () => {
    const store = createFakeBotShareStore();
    const created = await createBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      { botId: "bot-owner-1", maxRecipients: 1 },
      "https://app.vnbot.test",
    );
    const token = tokenFromUrl(created.url);

    const settled = await Promise.allSettled([
      importBotShare(
        { prisma: store.prisma, events: store.events },
        store.services,
        recipientA,
        token,
      ),
      importBotShare(
        { prisma: store.prisma, events: store.events },
        store.services,
        recipientB,
        token,
      ),
    ]);

    const fulfilled = settled.filter((r) => r.status === "fulfilled");
    const rejected = settled.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "BOT_SHARE_FULL" });
    expect(store.links.get(created.share.id)!.importedCount).toBe(1);
    expect(store.bots.size).toBe(1);
  });

  it("enforces email allowlist, expiry, and revocation with distinct error codes and zero bots created", async () => {
    const store = createFakeBotShareStore();

    // Allowlist
    const restricted = await createBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      { botId: "bot-owner-1", maxRecipients: 2, allowedEmails: ["alice@example.test"] },
      "https://app.vnbot.test",
    );
    const restrictedToken = tokenFromUrl(restricted.url);
    await expect(previewBotShare(store.prisma, recipientB, restrictedToken)).rejects.toMatchObject({
      code: "BOT_SHARE_EMAIL_NOT_ALLOWED",
    });
    await expect(
      importBotShare(
        { prisma: store.prisma, events: store.events },
        store.services,
        recipientB,
        restrictedToken,
      ),
    ).rejects.toMatchObject({ code: "BOT_SHARE_EMAIL_NOT_ALLOWED" });
    expect(store.bots.size).toBe(0);

    // Expiry
    const expiring = await createBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      {
        botId: "bot-owner-1",
        maxRecipients: 2,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      "https://app.vnbot.test",
    );
    store.links.get(expiring.share.id)!.expiresAt = new Date(Date.now() - 1000);
    const expiringToken = tokenFromUrl(expiring.url);
    await expect(
      importBotShare(
        { prisma: store.prisma, events: store.events },
        store.services,
        recipientA,
        expiringToken,
      ),
    ).rejects.toMatchObject({ code: "BOT_SHARE_EXPIRED" });
    expect(store.bots.size).toBe(0);

    // Revoke
    const revocable = await createBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      { botId: "bot-owner-1", maxRecipients: 2 },
      "https://app.vnbot.test",
    );
    const revoked = await revokeBotShare(
      { prisma: store.prisma, events: store.events },
      ownerActor,
      revocable.share.id,
    );
    expect(revoked.status).toBe("revoked");
    await expect(
      importBotShare(
        { prisma: store.prisma, events: store.events },
        store.services,
        recipientA,
        tokenFromUrl(revocable.url),
      ),
    ).rejects.toMatchObject({ code: "BOT_SHARE_REVOKED" });
    expect(store.bots.size).toBe(0);
  });

  it("exposes botShares procedures through the oRPC router", async () => {
    const store = createFakeBotShareStore();
    const router = createRouter({
      prisma: store.prisma,
      events: store.events,
      localDeviceId: "fixture",
      remoteRegistry: { list: async () => ({ portal: { edition: "team" } }) },
      env: { webOrigin: "https://app.vnbot.test" },
    } as unknown as RouterDeps);

    const ownerClient = createRouterClient(router, { context: { actor: ownerActor } });
    const created = await ownerClient.botShares.create({
      botId: "bot-owner-1",
      maxRecipients: 5,
      allowedEmails: ["alice@example.test"],
    });
    expect(created.url).toMatch(/^https:\/\/app\.vnbot\.test\/share\/bot\//);

    const listed = await ownerClient.botShares.list({ botId: "bot-owner-1" });
    expect(listed).toHaveLength(1);
    expect(listed[0]!.status).toBe("active");

    const recipientClient = createRouterClient(router, { context: { actor: recipientA } });
    const preview = await recipientClient.botShares.preview({
      token: tokenFromUrl(created.url),
    });
    expect(preview.title).toBe("Sales Coach");
  });

  it("builds a clean botSharePlan with paused routines and no secrets or memory", () => {
    const snapshot = buildBotShareSnapshot({
      bot: {
        name: "Ops Bot",
        description: "Ops helper",
        instructions: "Check dashboards.",
        color: "#00C972",
        avatarSet: "vnbot",
      },
      skills: [
        { name: "Triage", description: "Sort alerts", content: "---\nname: Triage\n---\nGo" },
      ],
      routines: [
        {
          name: "Daily",
          prompt: "Use @Triage",
          crons: ["0 9 * * *"],
          timezone: "Asia/Ho_Chi_Minh",
        },
      ],
    });
    const built = botSharePlan(snapshot, "UTC");
    expect(built.plan.source).toBe("bot_share");
    expect(built.plan.memory).toEqual([]);
    expect(built.plan.apiKeys).toEqual([]);
    expect(built.plan.mcpServers).toEqual([]);
    expect(built.routineInputs.get("routine-0")?.active).toBe(false);
  });
});
