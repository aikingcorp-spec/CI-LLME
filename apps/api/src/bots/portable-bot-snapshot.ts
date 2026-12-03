import type {
  Actor,
  BotShareSnapshot,
  BotShareSnapshotV2,
  CreateBotShareInput,
} from "@rakazo/contracts";
import {
  BOT_SHARE_MAX_ROUTINES,
  BOT_SHARE_MAX_SKILLS,
  BotAvatarValueSchema,
  BotShareSnapshotSchema,
  BotTemplateSchema,
  OfficialPackageRefSchema,
  resolveBotAvatarSet,
} from "@rakazo/contracts";
import {
  buildSkillMd,
  ClientError,
  extractRoutineSkillMentions,
  renameRoutineSkillMentions,
  renameSkillMd,
} from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { availableInSpace, installedOfficialPackage, readJsonColumn } from "@rakazo/db";
import { pluginSourceRef, portableSkillNames } from "./bot-share-packages.js";
import { officialPackageReference } from "./bot-templates.js";
import { readTemplateCatalog } from "./template-catalog.js";

const DEFAULT_SNAPSHOT_COLOR = "#2A92FE";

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
  skills: BotShareSnapshotV2["skills"];
  references?: Pick<
    BotShareSnapshotV2,
    "official" | "officialInstructions" | "officialRoutines" | "plugins"
  >;
  routines: { name: string; prompt: string; crons: string[]; timezone: string }[];
}): BotShareSnapshot {
  const parsedColor = BotAvatarValueSchema.safeParse(input.bot.color);
  return BotShareSnapshotSchema.parse({
    version: 2,
    ...input.references,
    name: input.bot.name,
    description: input.bot.description,
    instructions: input.bot.instructions,
    color: parsedColor.success ? parsedColor.data : DEFAULT_SNAPSHOT_COLOR,
    avatarSet: resolveBotAvatarSet(input.bot.avatarSet),
    skills: input.skills.slice(0, BOT_SHARE_MAX_SKILLS).map((skill) => ({
      name: skill.name,
      description: skill.description,
      content: skill.content,
      ...(skill.basedOn && { basedOn: skill.basedOn }),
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
      templateSnapshot: true,
    },
  });
  if (!bot) throw new ClientError("NOT_FOUND", "Bot not found.");
  if (bot.userId !== actor.userId) {
    throw new ClientError("FORBIDDEN", "Only the bot owner can share this bot.");
  }

  const routines = await prisma.routine.findMany({
    where: {
      botId: bot.id,
      NOT: { crons: { isEmpty: true } },
      spaceId: actor.spaceId,
      userId: actor.userId,
    },
    select: { name: true, prompt: true, crons: true, timezone: true, officialRoutineName: true },
    orderBy: { createdAt: "asc" },
    take: BOT_SHARE_MAX_ROUTINES,
  });

  const pack =
    bot.templateSnapshot != null
      ? await installedOfficialPackage(prisma, actor.spaceId, bot.id)
      : null;
  const savedSnapshot =
    bot.templateSnapshot != null
      ? readJsonColumn(
          BotTemplateSchema,
          bot.templateSnapshot,
          { table: "bots", id: bot.id, column: "templateSnapshot" },
          "reject",
        )
      : null;
  const original = pack?.template ?? savedSnapshot;
  let official = pack?.reference;
  if (!official && original) {
    const entry = (await readTemplateCatalog()).find((e) => e.id === original.id);
    if (entry) official = { ...officialPackageReference(entry), version: original.version };
    else throw new ClientError("CONFLICT", "Chưa xác định được nguồn của Mẫu bot cũ.");
  }
  const linked = { botLinks: { some: { botId: bot.id } } };
  const candidates = await prisma.agentSkill.findMany({
    where: {
      OR: [
        linked,
        {
          AND: [
            availableInSpace(actor),
            { botLinks: { none: { onlyForBot: true } } },
            ...(input.skillIds !== undefined ? [{ id: { in: input.skillIds } }] : []),
          ],
        },
      ],
    },
    select: {
      id: true,
      name: true,
      description: true,
      content: true,
      basedOn: true,
      source: true,
      botLinks: { where: { botId: bot.id }, select: { botId: true } },
      install: { select: { name: true, source: true, version: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const mentions = new Set(
    [bot.instructions, ...routines.map((r) => r.prompt)].flatMap((text) =>
      extractRoutineSkillMentions(
        text,
        candidates.map((s) => s.name),
      ).map((n) => n.toLowerCase()),
    ),
  );
  const skills: BotShareSnapshotV2["skills"] = [];
  const plugins: NonNullable<BotShareSnapshotV2["plugins"]> = [];
  for (const s of candidates) {
    if (
      !s.botLinks?.length &&
      !(input.skillIds ? input.skillIds.includes(s.id) : mentions.has(s.name.toLowerCase()))
    )
      continue;
    if (s.source === "plugin" && s.install) {
      const ref = pluginSourceRef(s.install.source);
      const plugin = plugins.find((p) => p.ref === ref && p.version === s.install!.version);
      if (plugin) plugin.skills.push(s.name);
      else
        plugins.push({
          kind: "plugin",
          name: s.install.name,
          ref,
          version: s.install.version,
          access: "free",
          skills: [s.name],
        });
    } else if (s.source === "user") {
      // A legacy template copy is an official reference even if its import had to rename it.
      if (
        !pack &&
        official &&
        original?.skills.some(
          (o) =>
            (o.name === s.name ||
              (s.name.startsWith(`${o.name}-`) && /^\d+$/.test(s.name.slice(o.name.length + 1)))) &&
            renameSkillMd(buildSkillMd(o), s.name) === s.content,
        )
      )
        continue;
      const basedOn =
        s.basedOn == null
          ? undefined
          : readJsonColumn(
              OfficialPackageRefSchema,
              s.basedOn,
              { table: "agent_skills", column: "basedOn", id: s.id },
              "reject",
            );
      const parent =
        basedOn && original?.skills.find((o) => o.name === s.name && buildSkillMd(o) === s.content);
      if (parent && basedOn?.ref === official?.ref) continue;
      skills.push({
        name: s.name,
        description: s.description,
        content: s.content,
        ...(basedOn && { basedOn }),
      });
    }
  }
  const aliases = portableSkillNames(original?.skills ?? [], skills);
  if (original && !aliases.has(original.name)) aliases.set(original.name, bot.name);
  const matchesOriginal = (text: string, base: string) =>
    text === base || text === renameRoutineSkillMentions(base, aliases);
  const officialRoutines: NonNullable<BotShareSnapshotV2["officialRoutines"]> = [];
  const ownRoutines = routines.filter((r) => {
    const base = original?.routines.find(
      (o) => o.name === (r.officialRoutineName ?? r.name) && matchesOriginal(r.prompt, o.prompt),
    );
    if (!base || !official || !r.crons.length) return true;
    officialRoutines.push({
      name: r.name,
      originalName: base.name,
      crons: r.crons,
      timezone: r.timezone,
    });
    return false;
  });
  const officialInstructions =
    !!official &&
    ((!!original && matchesOriginal(bot.instructions, original.instructions)) ||
      (!!savedSnapshot && matchesOriginal(bot.instructions, savedSnapshot.instructions)));
  return buildBotShareSnapshot({
    bot: { ...bot, instructions: officialInstructions ? "" : bot.instructions },
    skills,
    routines: ownRoutines,
    references: {
      ...(official && { official }),
      ...(officialInstructions && { officialInstructions }),
      ...(officialRoutines.length && { officialRoutines }),
      ...(plugins.length && { plugins }),
    },
  });
}
