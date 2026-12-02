import type { OfficialPackage } from "@rakazo/contracts";
import type { SkillRecord, SkillSource } from "@rakazo/core";
import {
  buildSkillMd,
  ClientError,
  extractForcedSkillName,
  findSkillByName,
  isSkillReadOnly,
  mergeBuiltinSkills,
  parseSkillMd,
  renameRoutineSkillMentions,
} from "@rakazo/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  AVAILABILITY_SELECT,
  assertNameFreeWhereAvailable,
  availableInSpace,
  installedOfficialPackage,
  lockOwner,
  NameTakenError,
  runAsSystemInTransaction,
  spaceAvailability,
} from "@rakazo/db";
import { BUILTIN_AGENT_SKILLS } from "./builtin-skills.prompt.js";

export const SKILL_TOOL_NAMES = new Set([
  "skill_read",
  "skill_create",
  "skill_update",
  "skill_delete",
]);

/** Match CreateAgentSkillInput / UpdateAgentSkillInput / parseSkillMd bounds. */
const MAX_SKILL_CONTENT_CHARS = 100_000;
const MAX_SKILL_NAME_CHARS = 80;
const MAX_SKILL_DESCRIPTION_CHARS = 2000;

type SkillOwner = {
  spaceId: string;
  userId: string;
};

type AgentSkillRow = {
  id: string;
  name: string;
  description: string;
  content: string;
  source: string;
  basedOn?: unknown;
};

function asSource(value: string): SkillSource {
  if (value === "builtin" || value === "plugin" || value === "user") return value;
  return "user";
}

function toRecord(row: AgentSkillRow): SkillRecord & { id: string; derived: boolean } {
  const source = asSource(row.source);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    content: row.content,
    source,
    derived: row.basedOn != null,
    readOnly: isSkillReadOnly(source),
  };
}

export function builtinAgentSkillRecords(): Array<SkillRecord & { id: string }> {
  return BUILTIN_AGENT_SKILLS.map((skill) => ({
    id: `builtin:${skill.name}`,
    name: skill.name,
    description: skill.description,
    content: skill.content,
    source: "builtin" as const,
    readOnly: true,
  }));
}

function rejectOversizedContent(content: string): string | undefined {
  if (content.length > MAX_SKILL_CONTENT_CHARS) {
    return `Skill content must be at most ${MAX_SKILL_CONTENT_CHARS} characters.`;
  }
  return undefined;
}

function rejectInvalidSkillFields(name: string, description: string): string | undefined {
  if (!name) return "Skill name is required.";
  if (!description) return "Skill description is required.";
  if (name.length > MAX_SKILL_NAME_CHARS) {
    return `Skill name must be at most ${MAX_SKILL_NAME_CHARS} characters.`;
  }
  if (description.length > MAX_SKILL_DESCRIPTION_CHARS) {
    return `Skill description must be at most ${MAX_SKILL_DESCRIPTION_CHARS} characters.`;
  }
  return undefined;
}

/**
 * Points the owner's routines that mention a skill as `@old` at its new name. Run it in the
 * transaction that renames the skill. Only routines in the spaces the skill is available in
 * change (every space when `spaceIds` is null), since only those can read it. Returns the
 * spaces whose routines changed, to signal once the transaction commits.
 */
export async function renameSkillInRoutines(
  db: Pick<Prisma.TransactionClient, "agentSkill" | "routine">,
  scope: { userId: string; spaceIds: string[] | null },
  from: string,
  to: string,
): Promise<string[]> {
  if (from.toLowerCase() === to.toLowerCase()) return [];
  const routines = await db.routine.findMany({
    where: {
      userId: scope.userId,
      ...(scope.spaceIds ? { spaceId: { in: scope.spaceIds } } : {}),
      prompt: { contains: `@${from}`, mode: "insensitive" },
    },
    select: { id: true, spaceId: true, prompt: true },
  });
  if (routines.length === 0) return [];
  // Every name stays in the map so `@garden tools` is never read as `@garden`.
  const others = await db.agentSkill.findMany({
    where: { userId: scope.userId },
    select: { name: true },
  });
  const renames = new Map<string, string>([
    ...BUILTIN_AGENT_SKILLS.map((skill): [string, string] => [skill.name, skill.name]),
    ...others.map((skill): [string, string] => [skill.name, skill.name]),
    [from, to],
  ]);
  const changed = new Set<string>();
  for (const routine of routines) {
    const prompt = renameRoutineSkillMentions(routine.prompt, renames);
    if (prompt === routine.prompt) continue;
    // A prompt edited since the read is left alone rather than overwritten.
    const { count } = await db.routine.updateMany({
      where: { id: routine.id, prompt: routine.prompt },
      data: { prompt },
    });
    if (count > 0) changed.add(routine.spaceId);
  }
  return [...changed];
}

/** Tells clients showing routines that a rename changed them; call after the commit. */
export async function signalRenamedRoutines(
  events: Pick<ThreadEvents, "publishSpaceChange"> | undefined,
  spaceIds: readonly string[],
): Promise<void> {
  for (const spaceId of spaceIds) await events?.publishSpaceChange?.(spaceId, "routines");
}

export async function listAgentSkillRecords(
  prisma: PrismaClient,
  owner: SkillOwner,
): Promise<Array<SkillRecord & { id: string }>> {
  const rows = await prisma.agentSkill.findMany({
    where: availableInSpace(owner),
    // Reference files are read one at a time through skill_read, never with the catalog.
    omit: { files: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return mergeBuiltinSkills(builtinAgentSkillRecords(), rows.map(toRecord));
}

type SkillKey = Pick<AgentSkillRow, "id" | "name">;
type SkillLookup = { skillId?: string; name?: string };

function matchSkill<T extends SkillKey>(skills: readonly T[], input: SkillLookup) {
  if (input.skillId) return skills.find((skill) => skill.id === input.skillId);
  return input.name ? findSkillByName(skills, input.name) : undefined;
}

type RunSkillScope = { spaceId: string; chatUserId: string; botId?: string; pickedPrompt?: string };
type CatalogSource = "bot-own" | "bot-official" | "personal" | "builtin";

function linkedToBot(botId: string, spaceId: string) {
  return { botLinks: { some: { botId, bot: { spaceId } } } };
}

// Read documents for prompt expansion, or only keys for a single skill_read.
async function resolveRunSkills<T extends SkillKey>(
  scope: RunSkillScope,
  load: (where: Prisma.AgentSkillWhereInput) => Promise<T[]>,
  builtins: T[],
  official: T[],
  pickedId?: string,
): Promise<Array<T & { catalogSource: CatalogSource }>> {
  const [linked, personal] = await Promise.all([
    scope.botId ? load(linkedToBot(scope.botId, scope.spaceId)) : [],
    load({
      ...availableInSpace({ userId: scope.chatUserId, spaceId: scope.spaceId }),
      botLinks: { none: { onlyForBot: true } },
    }),
  ]);
  const tag = (items: T[], catalogSource: CatalogSource) =>
    items.map((item) => ({ ...item, catalogSource }));
  const personalNames = new Set(personal.map((skill) => skill.name.trim().toLowerCase()));
  const library = [
    ...tag(personal, "personal"),
    ...tag(
      builtins.filter((skill) => !personalNames.has(skill.name.trim().toLowerCase())),
      "builtin",
    ),
  ];
  const candidates = [...tag(linked, "bot-own"), ...tag(official, "bot-official"), ...library];
  // The composer picks from the chatting user's library, including builtins.
  const pickedName = scope.pickedPrompt?.trimStart().startsWith("/")
    ? extractForcedSkillName(scope.pickedPrompt)?.name
    : undefined;
  const pick = pickedId
    ? candidates.find((item) => item.id === pickedId)
    : pickedName
      ? findSkillByName(library, pickedName)
      : undefined;
  const pickedKey = pick?.name.trim().toLowerCase();
  const seen = new Set<string>();
  return candidates.flatMap((entry) => {
    const key = entry.name.trim().toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [pick && pickedKey === key ? pick : entry];
  });
}

async function officialSkillRecords(
  prisma: PrismaClient,
  botId: string | undefined,
  spaceId: string,
  installed?: OfficialPackage | null,
) {
  const pack =
    installed !== undefined
      ? installed
      : botId
        ? await installedOfficialPackage(prisma, spaceId, botId)
        : null;
  return (pack?.template.skills ?? []).map((s) => ({
    id: "official:" + botId + ":" + s.name,
    name: s.name,
    description: s.description,
    content: buildSkillMd(s),
    source: "official" as const,
    readOnly: true,
  }));
}

export async function runSkillCatalog(
  prisma: PrismaClient,
  scope: RunSkillScope & { botId: string },
  installed?: OfficialPackage | null,
) {
  const pack =
    installed === undefined
      ? await installedOfficialPackage(prisma, scope.spaceId, scope.botId)
      : installed;
  const resolved = await resolveRunSkills(
    scope,
    async (where) =>
      (
        await prisma.agentSkill.findMany({
          where,
          omit: { files: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        })
      ).map(toRecord),
    builtinAgentSkillRecords(),
    await officialSkillRecords(prisma, scope.botId, scope.spaceId, pack),
  );
  return resolved.map((skill) => ({
    ...skill,
    requires:
      skill.catalogSource === "bot-official" ||
      (skill.catalogSource === "bot-own" && "derived" in skill && skill.derived)
        ? pack?.skillRequirements[skill.name]
        : undefined,
  }));
}

async function findOwnedSkill(prisma: PrismaClient, owner: SkillOwner, input: SkillLookup) {
  return matchSkill(await listAgentSkillRecords(prisma, owner), input);
}

/** The text files stored beside a skill's SKILL.md, keyed by relative path. */
export function skillFiles(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

export async function skillReadFromTool(
  prisma: PrismaClient,
  owner: SkillOwner & { botId?: string; pickedPrompt?: string },
  input: { name?: string; skillId?: string; file?: string },
  checkRequirements?: (
    requirements: OfficialPackage["skillRequirements"][string],
  ) => Promise<boolean>,
): Promise<Record<string, unknown>> {
  const pack = owner.botId
    ? await installedOfficialPackage(prisma, owner.spaceId, owner.botId)
    : null;
  const catalog = await resolveRunSkills<SkillKey | (SkillRecord & { id: string })>(
    {
      spaceId: owner.spaceId,
      chatUserId: owner.userId,
      botId: owner.botId,
      pickedPrompt: owner.pickedPrompt,
    },
    (where) =>
      prisma.agentSkill.findMany({
        where,
        select: { id: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
    builtinAgentSkillRecords(),
    await officialSkillRecords(prisma, owner.botId, owner.spaceId, pack),
    input.skillId,
  );
  const key = matchSkill(catalog, input);
  if (!key) return { error: "Skill not found." };

  const builtin = "readOnly" in key ? key : undefined;
  const row = builtin
    ? null
    : await prisma.agentSkill.findFirst({
        where: {
          id: key.id,
          ...(key.catalogSource === "bot-own" && owner.botId
            ? linkedToBot(owner.botId, owner.spaceId)
            : availableInSpace(owner)),
          ...(input.skillId ? {} : { name: key.name }),
        },
        select: {
          id: true,
          name: true,
          description: true,
          source: true,
          content: true,
          files: true,
          basedOn: true,
        },
      });
  const requirements =
    key.catalogSource === "bot-official" ||
    (key.catalogSource === "bot-own" && row?.basedOn != null)
      ? pack?.skillRequirements[key.name]
      : undefined;
  if (requirements && checkRequirements && !(await checkRequirements(requirements)))
    return { error: "Complete the setup shown in the conversation before using this skill." };
  const skill = builtin ?? (row && toRecord(row));
  if (!skill) return { error: "Skill not found." };
  const files = skillFiles(row?.files);
  const paths = Object.keys(files).sort();
  const wanted = input.file?.trim().replace(/^\.\//, "");
  if (wanted) {
    // Only exact stored paths resolve, so no path can reach outside the skill.
    const text = files[wanted];
    if (text === undefined) return { error: `No file "${wanted}" in this skill.`, files: paths };
    return { name: skill.name, file: wanted, content: text };
  }
  return {
    name: skill.name,
    description: skill.description,
    source: skill.source,
    readOnly: skill.readOnly,
    content: skill.content,
    ...(paths.length ? { files: paths } : {}),
  };
}

/** The same Space-scoped editable bot used by bots.update. The skill remains its author's. */
export async function setSkillDestination(
  prisma: PrismaClient,
  actor: SkillOwner,
  input: { skillId: string; botId: string; destination: "personal" | "bot" },
) {
  return prisma.$transaction(async (tx) => {
    const bots = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM bots WHERE id=${input.botId} AND "spaceId"=${actor.spaceId} AND "archivedAt" IS NULL FOR UPDATE`;
    if (!bots.length) throw new ClientError("NOT_FOUND", "Không tìm thấy bot.");
    const skill = await tx.agentSkill.findFirst({
      where: { id: input.skillId, source: "user", ...availableInSpace(actor) },
      select: { id: true, name: true },
    });
    if (!skill) throw new ClientError("NOT_FOUND", "Không tìm thấy kỹ năng của bạn.");
    const key = { botId: input.botId, skillId: input.skillId };
    if (input.destination === "personal") {
      await runAsSystemInTransaction(tx, "detach the author’s skill from the verified bot", () =>
        tx.botSkill.deleteMany({ where: key }),
      );
    } else {
      const clash = await tx.botSkill.findFirst({
        where: {
          botId: input.botId,
          skillId: { not: input.skillId },
          skill: { name: { equals: skill.name, mode: "insensitive" } },
        },
      });
      if (clash) throw new ClientError("CONFLICT", "Bot đã có kỹ năng riêng cùng tên.");
      const existing = await tx.botSkill.findUnique({ where: { botId_skillId: key } });
      if (!existing?.onlyForBot) {
        await runAsSystemInTransaction(tx, "attach the author’s skill to the verified bot", () =>
          tx.botSkill.upsert({
            where: { botId_skillId: key },
            create: { ...key, onlyForBot: true },
            update: { onlyForBot: true },
          }),
        );
      }
    }
    return { skillId: skill.id, botId: input.botId, destination: input.destination };
  });
}

export async function skillCreateFromTool(
  prisma: PrismaClient,
  owner: SkillOwner,
  input: {
    name?: string;
    description?: string;
    body?: string;
    content?: string;
    destination?: "bot" | "personal";
    botId?: string;
  },
): Promise<Record<string, unknown>> {
  let name = "";
  let description = "";
  let content = "";
  if (input.content?.trim()) {
    const parsed = parseSkillMd(input.content);
    if ("error" in parsed) return { error: parsed.error };
    name = parsed.name;
    description = parsed.description;
    content = buildSkillMd(parsed);
  } else {
    name = String(input.name ?? "").trim();
    description = String(input.description ?? "").trim();
    const body = String(input.body ?? "").trim();
    if (!name || !description) {
      return {
        error: "Provide name and description (and optional body), or full SKILL.md content.",
      };
    }
    const invalid = rejectInvalidSkillFields(name, description);
    if (invalid) return { error: invalid };
    content = buildSkillMd({ name, description, body });
  }

  const oversized = rejectOversizedContent(content);
  if (oversized) return { error: oversized };

  if (input.destination === "bot" && !input.botId) return { error: "Thiếu bot đang chat." };
  const existing = await findOwnedSkill(prisma, owner, { name });
  if (existing) return { error: `A skill named "${existing.name}" already exists.` };

  try {
    const data = {
      spaceId: owner.spaceId,
      userId: owner.userId,
      name,
      description,
      content,
      source: "user",
    };
    const row =
      input.destination === "bot" && input.botId
        ? await prisma.$transaction(async (tx) => {
            const bots = await tx.$queryRaw<
              { id: string }[]
            >`SELECT id FROM bots WHERE id=${input.botId} AND "spaceId"=${owner.spaceId} AND "archivedAt" IS NULL FOR UPDATE`;
            if (!bots.length) throw new ClientError("NOT_FOUND", "Không tìm thấy bot.");
            const clash = await tx.botSkill.findFirst({
              where: { botId: input.botId, skill: { name: { equals: name, mode: "insensitive" } } },
            });
            if (clash) throw new ClientError("CONFLICT", "Bot đã có kỹ năng riêng cùng tên.");
            const row = await tx.agentSkill.create({ data });
            await runAsSystemInTransaction(tx, "teach the verified bot a new skill", () =>
              tx.botSkill.create({
                data: { botId: input.botId!, skillId: row.id, onlyForBot: true },
              }),
            );
            return row;
          })
        : await prisma.agentSkill.create({
            data,
          });
    return {
      ok: true,
      id: row.id,
      name: row.name,
      description: row.description,
      destination: input.destination ?? "personal",
      botId: input.botId,
      hint: `Created skill. Mention /${row.name} so the user can open it.`,
    };
  } catch {
    return { error: "Could not create skill (name may already exist)." };
  }
}

export async function skillUpdateFromTool(
  prisma: PrismaClient,
  owner: SkillOwner,
  input: {
    name?: string;
    skillId?: string;
    newName?: string;
    description?: string;
    body?: string;
    content?: string;
  },
  events?: Pick<ThreadEvents, "publishSpaceChange">,
): Promise<Record<string, unknown>> {
  const existing = await findOwnedSkill(prisma, owner, {
    skillId: input.skillId,
    name: input.name,
  });
  if (!existing) return { error: "Skill not found." };
  if (existing.readOnly || existing.source !== "user" || existing.id.startsWith("builtin:")) {
    return { error: "Builtin and plugin skills are read-only." };
  }

  let nextContent = existing.content;
  let nextName = existing.name;
  let nextDescription = existing.description;

  if (input.content?.trim()) {
    const parsed = parseSkillMd(input.content);
    if ("error" in parsed) return { error: parsed.error };
    nextName = parsed.name;
    nextDescription = parsed.description;
    nextContent = buildSkillMd(parsed);
  } else {
    const prior = parseSkillMd(existing.content);
    if ("error" in prior) return { error: prior.error };
    // `name` is only a lookup key (see findOwnedSkill above); renames require `newName`.
    nextName = String(input.newName ?? existing.name).trim() || existing.name;
    nextDescription =
      input.description !== undefined ? String(input.description).trim() : existing.description;
    const body = input.body !== undefined ? String(input.body) : prior.body;
    const invalidFields = rejectInvalidSkillFields(nextName, nextDescription);
    if (invalidFields) return { error: invalidFields };
    nextContent = buildSkillMd({
      name: nextName,
      description: nextDescription,
      body,
      frontmatter: prior.frontmatter,
    });
  }

  const invalid = rejectInvalidSkillFields(nextName, nextDescription);
  if (invalid) return { error: invalid };
  const oversized = rejectOversizedContent(nextContent);
  if (oversized) return { error: oversized };

  const renamed = nextName !== existing.name;
  if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
    const clash = await findOwnedSkill(prisma, owner, { name: nextName });
    if (clash && clash.id !== existing.id) {
      return { error: `A skill named "${clash.name}" already exists.` };
    }
  }

  try {
    // Re-scope mutate to owner + user source so a stale id cannot cross tenants.
    const changed = await prisma.$transaction(async (tx) => {
      // Held before the read, so a change to where the skill is available can't slip in between.
      if (renamed) await lockOwner(tx, owner.userId, "names:skill");
      const row = await tx.agentSkill.findFirst({
        where: { id: existing.id, ...availableInSpace(owner) },
        select: { spaceId: true, allSpaces: true, availableIn: AVAILABILITY_SELECT },
      });
      if (!row) return null;
      const availability = spaceAvailability(row);
      if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
        await assertNameFreeWhereAvailable(tx, "skill", owner, nextName, availability, existing.id);
      }
      const updated = await tx.agentSkill.updateMany({
        where: {
          id: existing.id,
          ...availableInSpace(owner),
          source: "user",
          // A rename that lost a race must not leave routines pointing at a stale name.
          ...(renamed ? { name: existing.name } : {}),
        },
        data: {
          name: nextName,
          description: nextDescription,
          content: nextContent,
        },
      });
      if (updated.count !== 1) return null;
      if (!renamed) return [];
      // The owner's routines in the other spaces the skill is available in sit outside this run's
      // space, so read them by owner as the settings screen does.
      return runAsSystemInTransaction(
        tx,
        "owner's routines in the spaces a renamed skill is available in",
        () =>
          renameSkillInRoutines(
            tx,
            {
              userId: owner.userId,
              spaceIds: availability.allSpaces ? null : availability.spaceIds,
            },
            existing.name,
            nextName,
          ),
      );
    });
    if (!changed)
      return { error: "Could not update skill. It may have changed; read it and try again." };
    await signalRenamedRoutines(events, changed);
    return { ok: true, id: existing.id, name: nextName, description: nextDescription };
  } catch (error) {
    if (error instanceof NameTakenError) return { error: error.message };
    return { error: "Could not update skill." };
  }
}

export async function skillDeleteFromTool(
  prisma: PrismaClient,
  owner: SkillOwner,
  input: { name?: string; skillId?: string },
): Promise<Record<string, unknown>> {
  const existing = await findOwnedSkill(prisma, owner, input);
  if (!existing) return { error: "Skill not found." };
  if (existing.readOnly || existing.source !== "user" || existing.id.startsWith("builtin:")) {
    return { error: "Builtin and plugin skills are read-only." };
  }
  const deleted = await prisma.agentSkill.deleteMany({
    where: { id: existing.id, ...availableInSpace(owner), source: "user" },
  });
  if (deleted.count !== 1) return { error: "Skill not found." };
  return { ok: true, name: existing.name };
}
