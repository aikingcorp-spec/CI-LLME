import { createHash, randomBytes } from "node:crypto";
import type {
  Actor,
  AgentImportPlan,
  Bot,
  BotShareErrorCode,
  BotSharePreview,
  BotShareSnapshot,
  BotShareStatus,
  BotShareSummary,
  CreateBotShareInput,
  CreateBotShareOutput,
  CreateRoutineInput as CreateRoutineInputType,
  ImportBotShareOutput,
  SpaceChangeKind,
} from "@rakazo/contracts";
import {
  BOT_SHARE_IMPORT_KEY_PREFIX,
  BOT_SHARE_MAX_ROUTINES,
  BOT_SHARE_MAX_SKILLS,
  BotAvatarValueSchema,
  BotShareSnapshotSchema,
  CreateRoutineInput,
  resolveBotAvatarSet,
} from "@rakazo/contracts";
import {
  ClientError,
  displayName,
  extractRoutineSkillMentions,
  renameRoutineSkillMentions,
  renameSkillMd,
} from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import {
  availableInSpace,
  botSharesChangesScope,
  isUniqueViolation,
  readJsonColumn,
  runAsSystem,
  runAsSystemInTransaction,
  runAsTenant,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { AgentImportServices, Built } from "./agent-import.js";
import { requestDigest, savedTimeZone, writeImportedBot } from "./agent-import.js";

const DEFAULT_SNAPSHOT_COLOR = "#2A92FE";

export class BotShareError extends ClientError {
  constructor(
    kind: "NOT_FOUND" | "FORBIDDEN" | "CONFLICT" | "BAD_REQUEST",
    code: BotShareErrorCode,
    message: string,
  ) {
    super(kind, message, code);
    this.name = "BotShareError";
  }
}

export function botShareNotFoundError() {
  return new BotShareError("NOT_FOUND", "BOT_SHARE_NOT_FOUND", "Share link not found.");
}

export function botShareRevokedError() {
  return new BotShareError("CONFLICT", "BOT_SHARE_REVOKED", "Link này đã bị thu hồi.");
}

export function botShareExpiredError() {
  return new BotShareError("CONFLICT", "BOT_SHARE_EXPIRED", "This share link has expired.");
}

export function botShareFullError() {
  return new BotShareError("CONFLICT", "BOT_SHARE_FULL", "Link này đã hết lượt nhận.");
}

export function botShareEmailNotAllowedError() {
  return new BotShareError(
    "FORBIDDEN",
    "BOT_SHARE_EMAIL_NOT_ALLOWED",
    "Your email address is not allowed to use this share link.",
  );
}

export function botShareAlreadyClaimedError() {
  return new BotShareError(
    "CONFLICT",
    "BOT_SHARE_ALREADY_CLAIMED",
    "You have already imported this share link.",
  );
}

/** Internal transaction abort signal when a concurrent claim already succeeded for the same user. */
class AlreadyClaimedSignal extends Error {
  constructor(
    readonly importedBotIds: string[],
    readonly recipientSpaceId: string | null,
  ) {
    super("already claimed");
    this.name = "AlreadyClaimedSignal";
  }
}

export type BotShareEvents = {
  publishSpaceChange?: (spaceId: string, kind: SpaceChangeKind) => Promise<void>;
};

export type BotShareDeps = {
  prisma: PrismaClient;
  events: BotShareEvents;
};

export function generateBotShareToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashBotShareToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function botShareUrl(webOrigin: string, token: string): string {
  return `${webOrigin.replace(/\/+$/, "")}/share/bot/${encodeURIComponent(token)}`;
}

export function botShareImportKey(shareLinkId: string): string {
  return `${BOT_SHARE_IMPORT_KEY_PREFIX}${shareLinkId}`;
}

export function botShareStatus(
  link: {
    revokedAt: Date | null;
    expiresAt: Date | null;
    importedCount: number;
    maxRecipients: number;
  },
  now = new Date(),
): BotShareStatus {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return "expired";
  if (link.importedCount >= link.maxRecipients) return "full";
  return "active";
}

function toSummary(
  link: {
    id: string;
    title: string;
    maxRecipients: number;
    importedCount: number;
    allowedEmails: string[];
    expiresAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
    items: { sourceBotId: string | null }[];
  },
  now = new Date(),
): BotShareSummary {
  return {
    id: link.id,
    title: link.title,
    botIds: link.items
      .map((item) => item.sourceBotId)
      .filter((id): id is string => typeof id === "string"),
    maxRecipients: link.maxRecipients,
    claimedCount: link.importedCount,
    allowedEmails: link.allowedEmails,
    expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
    revokedAt: link.revokedAt ? link.revokedAt.toISOString() : null,
    status: botShareStatus(link, now),
    createdAt: link.createdAt.toISOString(),
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isEmailAllowed(allowedEmails: readonly string[], recipientEmail: string): boolean {
  if (allowedEmails.length === 0) return true;
  const normalized = normalizeEmail(recipientEmail);
  return allowedEmails.some((allowed) => normalizeEmail(allowed) === normalized);
}

async function verifyRecipient(
  prisma: Pick<PrismaClient, "user">,
  actor: Actor,
  allowed: string[],
) {
  if (!allowed.length) return;
  const user = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: { email: true, emailVerified: true },
  });
  if (!user || !isEmailAllowed(allowed, user.email)) throw botShareEmailNotAllowedError();
  if (!user.emailVerified)
    throw new BotShareError(
      "FORBIDDEN",
      "BOT_SHARE_EMAIL_UNVERIFIED",
      "Bạn cần xác minh email để nhận bot từ link này.",
    );
}

function assertShareAccessibleForClaim(
  link: {
    revokedAt: Date | null;
    expiresAt: Date | null;
    allowedEmails: string[];
    importedCount: number;
    maxRecipients: number;
  },
  recipientEmail: string,
  now = new Date(),
): void {
  if (link.revokedAt) throw botShareRevokedError();
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) throw botShareExpiredError();
  if (!isEmailAllowed(link.allowedEmails, recipientEmail)) throw botShareEmailNotAllowedError();
  if (link.importedCount >= link.maxRecipients) throw botShareFullError();
}

function parseSnapshot(item: { id: string; snapshot: unknown }): BotShareSnapshot {
  return readJsonColumn(
    BotShareSnapshotSchema,
    item.snapshot,
    { table: "bot_share_items", column: "snapshot", id: item.id },
    "reject",
  );
}

function signalBotSharesChanged(events: BotShareEvents, ownerUserId: string): Promise<void> {
  return bestEffort(
    "signal bot share change",
    events.publishSpaceChange?.(botSharesChangesScope(ownerUserId), "botShares"),
  ).then(() => undefined);
}

/**
 * Builds a strict, allowlisted bot snapshot containing only portable instructions, appearance,
 * owned user skills, and scheduled routines. Secrets, Vault items, connections, credentials,
 * API keys, memory, chat history, files, MCP servers, and computer state are never read.
 */
export function buildBotShareSnapshot(input: {
  bot: {
    name: string;
    description: string;
    instructions: string;
    color: string;
    avatarSet: string | null;
  };
  skills: { name: string; description: string; content: string }[];
  routines: { name: string; prompt: string; crons: string[]; timezone: string }[];
}): BotShareSnapshot {
  const parsedColor = BotAvatarValueSchema.safeParse(input.bot.color);
  return BotShareSnapshotSchema.parse({
    version: 1,
    name: input.bot.name,
    description: input.bot.description,
    instructions: input.bot.instructions,
    color: parsedColor.success ? parsedColor.data : DEFAULT_SNAPSHOT_COLOR,
    avatarSet: resolveBotAvatarSet(input.bot.avatarSet),
    skills: input.skills.slice(0, BOT_SHARE_MAX_SKILLS).map((skill) => ({
      name: skill.name,
      description: skill.description,
      content: skill.content,
    })),
    routines: input.routines
      .filter((routine) => routine.crons.length > 0)
      .slice(0, BOT_SHARE_MAX_ROUTINES)
      .map((routine) => ({
        name: routine.name,
        prompt: routine.prompt,
        crons: routine.crons,
        timezone: routine.timezone || "UTC",
      })),
  });
}

/** Builds an agent-import plan from a bot share snapshot: instructions, skills, paused routines. */
export function botSharePlan(snapshot: BotShareSnapshot, recipientTimezone: string): Built {
  const routineInputs = new Map<string, CreateRoutineInputType>();
  const routines = snapshot.routines.map((routine, index) => {
    const id = `routine-${index}`;
    const timezone = routine.timezone || recipientTimezone;
    routineInputs.set(
      id,
      CreateRoutineInput.parse({
        // Replaced by the new bot's id when the routine is written.
        botId: "pending",
        name: routine.name,
        prompt: routine.prompt,
        crons: routine.crons,
        timezone,
        active: false,
      }),
    );
    return {
      id,
      title: routine.name,
      content: `${routine.crons.join(", ")} (${timezone})\n\n${routine.prompt}`,
      warnings: [],
      status: { kind: "needs_setup" as const, needs: [{ kind: "turn_on" as const }] },
    };
  });
  const instructions = snapshot.instructions.trim()
    ? [
        {
          id: "instructions",
          title: snapshot.name,
          content: snapshot.instructions,
          role: "working" as const,
          stock: false,
          mentions: [],
        },
      ]
    : [];
  const plan: AgentImportPlan = {
    source: "bot_share",
    suggestedName: snapshot.name,
    suggestedDescription: snapshot.description,
    instructions,
    memory: [],
    skills: snapshot.skills.map((skill, index) => ({
      id: `skill-${index}`,
      title: skill.name,
      name: skill.name,
      description: skill.description,
      content: skill.content,
      warnings: [],
      status: { kind: "ready" },
    })),
    model: null,
    mcpServers: [],
    routines,
    apiKeys: [],
    leftovers: [],
    skipped: [],
  };
  return {
    plan,
    settings: null,
    routineInputs,
    mcpConfigs: new Map(),
    connectedKeyIds: new Set(),
  };
}

export async function listBotShares(
  prisma: PrismaClient,
  actor: Actor,
  botId: string,
): Promise<BotShareSummary[]> {
  const bot = await prisma.bot.findFirst({
    where: { id: botId, spaceId: actor.spaceId, archivedAt: null },
    select: { id: true, userId: true },
  });
  if (!bot) throw new ClientError("NOT_FOUND", "Bot not found.");
  if (bot.userId !== actor.userId) {
    throw new ClientError("FORBIDDEN", "Only the bot owner can manage share links.");
  }
  const rows = await prisma.botShareLink.findMany({
    where: {
      spaceId: actor.spaceId,
      ownerUserId: actor.userId,
      items: { some: { sourceBotId: bot.id } },
    },
    include: {
      items: { select: { sourceBotId: true }, orderBy: { position: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });
  const now = new Date();
  return rows.map((row) => toSummary(row, now));
}

export async function portableBotSnapshot(
  prisma: PrismaClient,
  actor: Actor,
  input: Pick<CreateBotShareInput, "botId" | "skillIds">,
) {
  const bot = await prisma.bot.findFirst({
    where: { id: input.botId, spaceId: actor.spaceId, archivedAt: null },
    select: {
      id: true,
      userId: true,
      name: true,
      description: true,
      instructions: true,
      color: true,
      avatarSet: true,
    },
  });
  if (!bot) throw new ClientError("NOT_FOUND", "Bot not found.");
  if (bot.userId !== actor.userId) {
    throw new ClientError("FORBIDDEN", "Only the bot owner can share this bot.");
  }

  const routines = await prisma.routine.findMany({
    where: {
      botId: bot.id,
      spaceId: actor.spaceId,
      userId: actor.userId,
    },
    select: { name: true, prompt: true, crons: true, timezone: true },
    orderBy: { createdAt: "asc" },
    take: BOT_SHARE_MAX_ROUTINES,
  });

  // Skills belong to the owner, not the bot, so without an explicit pick only the skills this
  // bot's instructions or shared routines name with `@` travel: the owner's other skills stay home.
  const candidates =
    input.skillIds !== undefined && input.skillIds.length === 0
      ? []
      : await prisma.agentSkill.findMany({
          where: {
            AND: [
              availableInSpace(actor),
              { source: "user", userId: actor.userId },
              ...(input.skillIds !== undefined ? [{ id: { in: input.skillIds } }] : []),
            ],
          },
          select: { name: true, description: true, content: true },
          orderBy: { createdAt: "asc" },
        });
  const mentioned =
    input.skillIds !== undefined || candidates.length === 0
      ? null
      : new Set(
          [bot.instructions, ...routines.filter((r) => r.crons.length > 0).map((r) => r.prompt)]
            .flatMap((text) =>
              extractRoutineSkillMentions(
                text,
                candidates.map((skill) => skill.name),
              ),
            )
            .map((name) => name.toLowerCase()),
        );
  const skills = (
    mentioned ? candidates.filter((skill) => mentioned.has(skill.name.toLowerCase())) : candidates
  ).slice(0, BOT_SHARE_MAX_SKILLS);

  return buildBotShareSnapshot({ bot, skills, routines });
}

export async function createBotShare(
  deps: BotShareDeps,
  actor: Actor,
  input: CreateBotShareInput,
  webOrigin: string,
): Promise<CreateBotShareOutput> {
  const now = new Date();
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime())) {
    throw new ClientError("BAD_REQUEST", "Expiry date must be in the future.");
  }

  const allowedEmails = [...new Set((input.allowedEmails ?? []).map(normalizeEmail))];

  const snapshot = await portableBotSnapshot(deps.prisma, actor, input);
  const token = generateBotShareToken();
  const tokenHash = hashBotShareToken(token);

  const created = await deps.prisma.botShareLink.create({
    data: {
      spaceId: actor.spaceId,
      ownerUserId: actor.userId,
      tokenHash,
      title: snapshot.name,
      maxRecipients: input.maxRecipients,
      allowedEmails,
      expiresAt,
      items: {
        create: [
          {
            sourceBotId: input.botId,
            position: 0,
            snapshot: snapshot as unknown as Prisma.InputJsonValue,
          },
        ],
      },
    },
    include: {
      items: { select: { sourceBotId: true }, orderBy: { position: "asc" } },
    },
  });

  await signalBotSharesChanged(deps.events, actor.userId);
  return {
    share: toSummary(created, now),
    url: botShareUrl(webOrigin, token),
  };
}

export async function revokeBotShare(
  deps: BotShareDeps,
  actor: Actor,
  shareId: string,
): Promise<BotShareSummary> {
  const existing = await deps.prisma.botShareLink.findFirst({
    where: { id: shareId, spaceId: actor.spaceId, ownerUserId: actor.userId },
    include: {
      items: { select: { sourceBotId: true }, orderBy: { position: "asc" } },
    },
  });
  if (!existing) throw botShareNotFoundError();
  if (existing.revokedAt) return toSummary(existing);

  const updated = await deps.prisma.botShareLink.update({
    where: { id: existing.id },
    data: { revokedAt: new Date() },
    include: {
      items: { select: { sourceBotId: true }, orderBy: { position: "asc" } },
    },
  });
  await signalBotSharesChanged(deps.events, actor.userId);
  return toSummary(updated);
}

export async function previewBotShare(
  prisma: PrismaClient,
  actor: Actor,
  token: string,
): Promise<BotSharePreview> {
  const tokenHash = hashBotShareToken(token);
  const loaded = await runAsSystem("bot share preview", async () => {
    const link = await prisma.botShareLink.findUnique({
      where: { tokenHash },
      include: {
        ownerUser: { select: { name: true, email: true } },
        items: { orderBy: { position: "asc" } },
        claims: {
          where: { recipientUserId: actor.userId },
          take: 1,
          select: { id: true, importedBotIds: true, recipientSpaceId: true },
        },
      },
    });
    if (!link || link.items.length === 0) throw botShareNotFoundError();

    if (link.revokedAt) throw botShareRevokedError();
    const existingClaim = link.claims[0];
    let alreadyImportedBotId: string | null = null;
    let alreadyImportedSpaceId: string | null = null;

    if (existingClaim?.importedBotIds[0]) {
      const existingBot = await prisma.bot.findFirst({
        where: {
          id: existingClaim.importedBotIds[0],
          userId: actor.userId,
          archivedAt: null,
        },
        select: { id: true, spaceId: true },
      });
      if (existingBot) {
        alreadyImportedBotId = existingBot.id;
        alreadyImportedSpaceId = existingBot.spaceId;
      }
    }

    if (!alreadyImportedBotId) {
      if (existingClaim) throw botShareAlreadyClaimedError();
      assertShareAccessibleForClaim(link, actor.email);
      await verifyRecipient(prisma, actor, link.allowedEmails);
    }

    return { link, alreadyImportedBotId, alreadyImportedSpaceId };
  });

  const { link, alreadyImportedBotId, alreadyImportedSpaceId } = loaded;
  const snapshots = link.items.map(parseSnapshot);
  const ownerFallback = link.ownerUser.email.split("@")[0] ?? "VNBot";

  return {
    shareId: link.id,
    title: link.title,
    sharedByName: displayName(link.ownerUser.name, ownerFallback),
    maxRecipients: link.maxRecipients,
    claimedCount: link.importedCount,
    expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
    items: snapshots.map((snapshot) => ({
      name: snapshot.name,
      description: snapshot.description,
      instructions: snapshot.instructions,
      color: snapshot.color,
      avatarSet: snapshot.avatarSet,
      skills: snapshot.skills,
      routines: snapshot.routines.map((routine) => ({
        name: routine.name,
        prompt: routine.prompt,
        crons: routine.crons,
        timezone: routine.timezone,
      })),
    })),
    alreadyImportedBotId,
    alreadyImportedSpaceId,
  };
}

async function loadClaimedBot<PreparedKey>(
  services: AgentImportServices<PreparedKey>,
  actor: Actor,
  importedBotIds: readonly string[],
  recipientSpaceId: string | null,
): Promise<Bot> {
  const botId = importedBotIds[0];
  if (!botId) throw botShareAlreadyClaimedError();
  const targetSpaceId = recipientSpaceId ?? actor.spaceId;
  const targetActor =
    targetSpaceId === actor.spaceId ? actor : { ...actor, spaceId: targetSpaceId };
  const bot =
    targetSpaceId === actor.spaceId
      ? await services.findBot(targetActor, botId)
      : await runAsTenant({ spaceId: targetSpaceId, userId: actor.userId }, () =>
          services.findBot(targetActor, botId),
        );
  if (!bot || bot.archivedAt) throw botShareAlreadyClaimedError();
  return bot;
}

export async function importBotShare<PreparedKey>(
  deps: BotShareDeps,
  services: AgentImportServices<PreparedKey>,
  actor: Actor,
  token: string,
  signal?: AbortSignal,
): Promise<ImportBotShareOutput> {
  const tokenHash = hashBotShareToken(token);
  const loaded = await runAsSystem("bot share import lookup", async () => {
    const link = await deps.prisma.botShareLink.findUnique({
      where: { tokenHash },
      include: {
        items: { orderBy: { position: "asc" } },
        claims: {
          where: { recipientUserId: actor.userId },
          take: 1,
          select: { id: true, importedBotIds: true, recipientSpaceId: true },
        },
      },
    });
    if (!link || link.items.length === 0) throw botShareNotFoundError();
    return link;
  });

  if (loaded.revokedAt) throw botShareRevokedError();
  const existingClaim = loaded.claims[0];
  if (existingClaim) {
    const bot = await loadClaimedBot(
      services,
      actor,
      existingClaim.importedBotIds,
      existingClaim.recipientSpaceId,
    );
    return { bot, bots: [bot], created: false };
  }

  assertShareAccessibleForClaim(loaded, actor.email);
  await verifyRecipient(deps.prisma, actor, loaded.allowedEmails);

  const primaryItem = loaded.items[0]!;
  const snapshot = parseSnapshot(primaryItem);
  const key = botShareImportKey(loaded.id);
  const digest = requestDigest({ shareLinkId: loaded.id });

  const request = snapshotImportRequest(services, actor, snapshot, key, digest);
  request.beforeWrite = async (tx, botId) => {
    await runAsSystemInTransaction(tx, "bot share claim", async () => {
      const existing = await tx.botShareClaim.findUnique({
        where: {
          shareLinkId_recipientUserId: {
            shareLinkId: loaded.id,
            recipientUserId: actor.userId,
          },
        },
        select: { id: true, importedBotIds: true, recipientSpaceId: true },
      });
      if (existing) {
        throw new AlreadyClaimedSignal(existing.importedBotIds, existing.recipientSpaceId);
      }

      // Re-verify allowlist on the live row before atomically claiming a slot.
      const currentLink = await tx.botShareLink.findUnique({
        where: { id: loaded.id },
        select: { allowedEmails: true },
      });
      if (!currentLink) throw botShareNotFoundError();
      await verifyRecipient(tx, actor, currentLink.allowedEmails);

      const updated = await tx.$queryRaw<Array<{ id: string }>>`
          UPDATE "bot_share_links"
          SET "importedCount" = "importedCount" + 1, "updatedAt" = NOW()
          WHERE "id" = ${loaded.id}
            AND "revokedAt" IS NULL
            AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
            AND "importedCount" < "maxRecipients"
          RETURNING "id"
        `;
      if (updated.length === 0) {
        const latest = await tx.botShareLink.findUnique({
          where: { id: loaded.id },
          select: { revokedAt: true, expiresAt: true },
        });
        if (!latest) throw botShareNotFoundError();
        if (latest.revokedAt) throw botShareRevokedError();
        if (latest.expiresAt && latest.expiresAt.getTime() <= Date.now()) {
          throw botShareExpiredError();
        }
        throw botShareFullError();
      }

      await tx.botShareClaim.create({
        data: {
          shareLinkId: loaded.id,
          recipientUserId: actor.userId,
          recipientSpaceId: actor.spaceId,
          importedBotIds: [botId],
        },
      });
    });
  };

  let written: { bot: Bot; created: boolean };
  try {
    written = await writeImportedBot(services, actor, request, signal);
  } catch (error) {
    if (error instanceof AlreadyClaimedSignal) {
      const bot = await loadClaimedBot(
        services,
        actor,
        error.importedBotIds,
        error.recipientSpaceId,
      );
      return { bot, bots: [bot], created: false };
    }
    if (isUniqueViolation(error)) {
      const claim = await runAsSystem("bot share duplicate claim lookup", () =>
        deps.prisma.botShareClaim.findUnique({
          where: {
            shareLinkId_recipientUserId: {
              shareLinkId: loaded.id,
              recipientUserId: actor.userId,
            },
          },
          select: { importedBotIds: true, recipientSpaceId: true },
        }),
      );
      if (claim) {
        const bot = await loadClaimedBot(
          services,
          actor,
          claim.importedBotIds,
          claim.recipientSpaceId,
        );
        return { bot, bots: [bot], created: false };
      }
    }
    throw error;
  }

  if (written.created) {
    await signalBotSharesChanged(deps.events, loaded.ownerUserId);
  }
  return { bot: written.bot, bots: [written.bot], created: written.created };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function snapshotImportRequest<PreparedKey>(
  services: AgentImportServices<PreparedKey>,
  actor: Actor,
  snapshot: BotShareSnapshot,
  key: string,
  digest: string,
) {
  const request: Parameters<typeof writeImportedBot>[2] = {
    importKey: key,
    digest,
    name: snapshot.name,
    description: snapshot.description,
    color: snapshot.color,
    avatarSet: snapshot.avatarSet,
    selection: {
      instructions: snapshot.instructions.trim() ? ["instructions"] : [],
      memory: [],
      skills: snapshot.skills.map((_, index) => `skill-${index}`),
      model: false,
      mcpServers: [],
      routines: snapshot.routines.map((_, index) => `routine-${index}`),
      apiKeys: [],
      leftovers: [],
    },
    build: async () => {
      const built = botSharePlan(snapshot, await savedTimeZone(services.prisma, actor));
      if (snapshot.skills.length > 0) {
        const kept = await services.prisma.agentSkill.findMany({
          where: {
            AND: [
              availableInSpace(actor),
              {
                OR: snapshot.skills.map((skill) => ({
                  name: { startsWith: skill.name, mode: "insensitive" as const },
                })),
              },
            ],
          },
          select: { id: true, name: true, content: true },
          orderBy: { createdAt: "asc" },
        });
        const reused = new Map<string, string>();
        for (const [index, skill] of snapshot.skills.entries()) {
          const copy = new RegExp(`^${escapeRegExp(skill.name)}(?:-\\d+)?$`, "i");
          const row = kept.find(
            (item) =>
              copy.test(item.name) &&
              (item.content === skill.content ||
                item.content === renameSkillMd(skill.content, item.name)),
          );
          if (row) {
            reused.set(`skill-${index}`, row.name);
            reused.set(skill.name, row.name);
          }
        }
        built.plan.skills = built.plan.skills.filter((skill) => !reused.has(skill.id));
        request.selection.skills = built.plan.skills.map((skill) => skill.id);
        for (const [id, routine] of built.routineInputs) {
          built.routineInputs.set(id, {
            ...routine,
            prompt: renameRoutineSkillMentions(routine.prompt, reused),
          });
        }
      }
      return built;
    },
  };
  return request;
}

export async function importBotFile<PreparedKey>(
  services: AgentImportServices<PreparedKey>,
  actor: Actor,
  snapshot: BotShareSnapshot,
  importKey: string,
  signal?: AbortSignal,
) {
  const request = snapshotImportRequest(
    services,
    actor,
    snapshot,
    botShareImportKey("file:" + importKey),
    requestDigest(snapshot),
  );
  return (await writeImportedBot(services, actor, request, signal)).bot;
}
