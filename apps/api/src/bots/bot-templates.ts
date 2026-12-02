import { ORPCError } from "@orpc/server";
import type {
  Actor,
  AgentImportPlan,
  BotTemplate,
  BotTemplateListing,
  CatalogTemplate,
  ConnectionCatalogItem,
  CreateRoutineInput as CreateRoutineInputType,
  MessageBlock,
} from "@rakazo/contracts";
import {
  BOT_TEMPLATE_CHANGED,
  BOT_TEMPLATE_IMPORT_KEY_PREFIX,
  BotTemplateSchema,
  CreateRoutineInput,
} from "@rakazo/contracts";
import {
  appConnectCard,
  botTemplateApps,
  buildSkillMd,
  ClientError,
  catalogBotAvatar,
  findBotTemplate,
  renameRoutineSkillMentions,
  renameSkillMd,
  resolveAgentImportNames,
} from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  availableInSpace,
  catalogPermissions,
  JsonColumnMismatchError,
  Prisma,
  readJsonColumn,
  reportJsonColumnOnce,
} from "@rakazo/db";
import type { AgentImportServices, Built } from "./agent-import.js";
import { requestDigest, savedTimeZone, writeImportedBot } from "./agent-import.js";
import { readPremiumCatalogContent } from "./premium-catalog-content.js";
import { readTemplateCatalog } from "./template-catalog.js";

export const templatePermissions = (prisma: PrismaClient, actor: Actor, billingEnabled: boolean) =>
  catalogPermissions(prisma, actor.spaceId, billingEnabled);
type Permissions = Awaited<ReturnType<typeof templatePermissions>>;
async function allowedTemplate(
  id: string,
  permissions: Permissions,
  action: "install" | "updates",
) {
  const template = (await readTemplateCatalog()).find((item) => item.id === id);
  if (!template) throw new ClientError("NOT_FOUND", "Không tìm thấy mẫu bot.");
  if (!permissions(template)[action])
    throw new ClientError("FORBIDDEN", "Gói hiện tại chưa bao gồm Mẫu bot này.");
  if (template.premiumPlans)
    return readPremiumCatalogContent(template, (entry) => permissions(entry)[action]);
  return template;
}
function snapshot(template: CatalogTemplate): BotTemplate {
  return BotTemplateSchema.strip().parse(template);
}
function installed(id: string, bot: { id: string; templateSnapshot: Prisma.JsonValue }) {
  return bot.templateSnapshot === null
    ? findBotTemplate(id)
    : readJsonColumn(
        BotTemplateSchema,
        bot.templateSnapshot,
        { table: "bots", column: "templateSnapshot", id: bot.id },
        "reject",
      );
}
/** One bot per template: creating it again returns the bot it made, until that bot is archived or deleted. */
function importKey(templateId: string): string {
  return `${BOT_TEMPLATE_IMPORT_KEY_PREFIX}${templateId}`;
}

export async function listBotTemplates(
  services: Pick<AgentImportServices, "prisma">,
  actor: Actor,
  permissions: Permissions,
): Promise<BotTemplateListing[]> {
  const templates = await readTemplateCatalog();
  const made = await services.prisma.agentImport.findMany({
    where: {
      spaceId: actor.spaceId,
      userId: actor.userId,
      importKey: { in: templates.map((template) => importKey(template.id)) },
      source: "template",
      bot: { archivedAt: null },
    },
    select: {
      importKey: true,
      bot: { select: { id: true, instructions: true, templateSnapshot: true } },
    },
  });
  const bots = new Map(made.map((row) => [row.importKey, row.bot]));
  return templates.map(({ premiumPlans, ...template }) => {
    const bot = bots.get(importKey(template.id));
    let previous: BotTemplate | undefined;
    try {
      previous = bot && installed(template.id, bot);
    } catch (error) {
      if (!(error instanceof JsonColumnMismatchError)) throw error;
      reportJsonColumnOnce(error.message, error.row);
    }
    const access = permissions({ ...template, premiumPlans });
    const denied = !access.install;
    return {
      ...template,
      ...(denied ? { instructions: template.summary, skills: [], routines: [] } : {}),
      accessLabel: access.reason === "gift" && access.install ? "Quà" : template.accessLabel,
      locked: denied,
      installedVersion: previous?.version,
      botId: bot?.id ?? null,
      previous:
        access.updates && bot && previous && previous.version < template.version
          ? { ...previous, instructions: bot.instructions }
          : null,
    };
  });
}

/** The same plan an agent import writes: instructions, skills, and routines that start paused. */
export function templatePlan(
  template: BotTemplate & Pick<BotTemplateListing, "setupKnowledge">,
  timezone: string,
): Built {
  const routineInputs = new Map<string, CreateRoutineInputType>();
  const routines = template.routines.map((routine, index) => {
    const id = `routine-${index}`;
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
  const plan: AgentImportPlan = {
    source: "template",
    suggestedName: template.name,
    suggestedDescription: template.description,
    instructions: [
      {
        id: "instructions",
        title: template.name,
        content: template.instructions,
        role: "working",
        stock: false,
        mentions: [],
      },
    ],
    memory: (template.setupKnowledge ?? []).map(({ title, content }, i) => {
      const path = `kho-bot/${template.id}/${i + 1}.md`;
      return { id: `knowledge-${i}`, title, content, path, spacePath: path, stock: false };
    }),
    skills: template.skills.map((skill) => ({
      id: skill.name,
      title: skill.name,
      name: skill.name,
      description: skill.description,
      content: buildSkillMd(skill),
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

/** Cards for the template's apps that aren't connected yet; apps this server lacks are skipped. */
export function templateAppCards(
  template: BotTemplate,
  catalog: ConnectionCatalogItem[],
): MessageBlock[] {
  return botTemplateApps(template, catalog)
    .filter((entry) => !entry.connected)
    .map(appConnectCard);
}

/**
 * Creates the template's bot like an agent import: one transaction, paused routines, a setup
 * checklist, and cards for missing apps. Nothing is connected or run for the user.
 */
export async function createBotFromTemplate<PreparedKey>(
  services: AgentImportServices<PreparedKey>,
  appCatalog: () => Promise<ConnectionCatalogItem[]>,
  actor: Actor,
  input: { templateId: string; version: number; name?: string },
  permissions: Permissions,
  signal?: AbortSignal,
) {
  const template = await allowedTemplate(input.templateId, permissions, "install");
  // Skills the plan reuses instead of adding, checked again when the bot is written.
  let reusedRows: { id: string; name: string; content: string }[] = [];
  const { color, avatarSet } = catalogBotAvatar(template.id);
  const request: Parameters<typeof writeImportedBot>[2] = {
    importKey: importKey(template.id),
    // The same for every version, so an existing bot is returned whatever changed since.
    digest: requestDigest({ templateId: template.id }),
    name: input.name ?? template.name,
    description: template.description,
    avatarSet,
    color,
    selection: {
      instructions: ["instructions"],
      memory: (template.setupKnowledge ?? []).map((_, i) => ({
        id: `knowledge-${i}`,
        destination: "bot",
      })),
      skills: template.skills.map((skill) => skill.name),
      model: false,
      mcpServers: [],
      routines: template.routines.map((_, index) => `routine-${index}`),
      apiKeys: [],
      leftovers: [],
    },
    build: async () => {
      if (template.version !== input.version) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message: "Mẫu bot vừa thay đổi. Vui lòng xem lại.",
          data: { reason: BOT_TEMPLATE_CHANGED },
        });
      }
      request.cards = templateAppCards(template, template.apps.length ? await appCatalog() : []);
      const built = templatePlan(template, await savedTimeZone(services.prisma, actor));
      // A skill an earlier copy of this bot added, still unchanged (perhaps renamed on a clash),
      // is reused rather than added again; the routines' mentions are pointed at it.
      const kept = await services.prisma.agentSkill.findMany({
        where: {
          AND: [
            availableInSpace(actor),
            {
              OR: template.skills.map((skill) => ({
                name: { startsWith: skill.name, mode: "insensitive" as const },
              })),
            },
          ],
        },
        select: { id: true, name: true, content: true },
        orderBy: { createdAt: "asc" },
      });
      const reused = new Map<string, string>();
      reusedRows = [];
      for (const skill of template.skills) {
        const row = matchingSkill(skill, kept);
        if (row) {
          reused.set(skill.name, row.name);
          reusedRows.push(row);
        }
      }
      for (const item of built.plan.instructions)
        item.content = renameRoutineSkillMentions(item.content, reused);
      built.plan.skills = built.plan.skills.filter((skill) => !reused.has(skill.id));
      request.selection.skills = built.plan.skills.map((skill) => skill.id);
      for (const [id, routine] of built.routineInputs) {
        built.routineInputs.set(id, {
          ...routine,
          prompt: renameRoutineSkillMentions(routine.prompt, reused),
        });
      }
      return built;
    },
    // An archived bot no longer counts as the template's bot: its record makes way for the new
    // one, in the same transaction, so a failed create leaves the archived bot's record in place.
    beforeWrite: async (tx, botId) => {
      await tx.bot.update({ where: { id: botId }, data: { templateSnapshot: snapshot(template) } });
      // A reused skill stays as planned until the bot is written: deleting or editing it waits.
      if (reusedRows.length) {
        const locked = await tx.$queryRaw<{ id: string; name: string; content: string }[]>`
          SELECT id, name, content FROM agent_skills
          WHERE id IN (${Prisma.join(reusedRows.map((row) => row.id))}) FOR SHARE`;
        const unchanged = reusedRows.every((row) =>
          locked.some(
            (item) => item.id === row.id && item.name === row.name && item.content === row.content,
          ),
        );
        if (!unchanged) {
          throw new ORPCError("CONFLICT", {
            message: "Một kỹ năng vừa thay đổi. Vui lòng thử lại.",
            data: { reason: "skill_changed" },
          });
        }
      }
      await tx.agentImport.deleteMany({
        where: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          importKey: importKey(template.id),
          bot: { archivedAt: { not: null } },
        },
      });
    },
  };
  return writeImportedBot(services, actor, request, signal);
}

function matchingSkill<T extends { name: string; content: string }>(
  skill: BotTemplate["skills"][number],
  rows: T[],
) {
  const copy = new RegExp(`^${escapeRegExp(skill.name)}(?:-\\d+)?$`, "i");
  const content = buildSkillMd(skill);
  return rows.find(
    (row) => copy.test(row.name) && row.content === renameSkillMd(content, row.name),
  );
}
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function updateFromTemplate<PreparedKey>(
  services: AgentImportServices<PreparedKey>,
  actor: Actor,
  input: { templateId: string; version: number; botId: string },
  permissions: Permissions,
) {
  const template = await allowedTemplate(input.templateId, permissions, "updates");
  if (template.version !== input.version)
    throw new ClientError(
      "CONFLICT",
      "Mẫu bot đã thay đổi. Vui lòng xem lại.",
      BOT_TEMPLATE_CHANGED,
    );
  const timezone = await savedTimeZone(services.prisma, actor);
  const built = templatePlan(template, timezone);
  const owner = { spaceId: actor.spaceId, userId: actor.userId };
  await services.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM bots WHERE id=${input.botId} AND "spaceId"=${actor.spaceId} AND "userId"=${actor.userId} FOR UPDATE`;
    const imported = await tx.agentImport.findFirst({
      where: {
        ...owner,
        source: "template",
        botId: input.botId,
        importKey: importKey(template.id),
        bot: { archivedAt: null },
      },
      select: {
        bot: { select: { id: true, templateSnapshot: true } },
      },
    });
    const old = imported && installed(template.id, imported.bot);
    if (!imported || !old || old.id !== template.id)
      throw new ClientError("NOT_FOUND", "Không tìm thấy bot đã nhập.");
    if (old.version >= template.version) return;
    const skills = await tx.agentSkill.findMany({
      where: availableInSpace(actor),
      select: { name: true, content: true },
    });
    const resolved = resolveAgentImportNames(built.plan, {
      spaceMemoryPaths: [],
      skillNames: skills.map((s) => s.name),
    });
    const names = new Map<string, string>();
    for (const skill of resolved.skills) {
      const original = template.skills.find((item) => item.name === skill.id)!;
      const existing = matchingSkill(original, skills);
      const name = existing?.name ?? skill.name;
      if (!existing)
        await tx.agentSkill.create({
          data: {
            ...owner,
            name,
            source: "user",
            description: skill.description,
            content: skill.content,
          },
        });
      names.set(original.name, name);
    }
    await tx.bot.update({
      where: { id: input.botId },
      data: {
        instructions: renameRoutineSkillMentions(template.instructions, names),
        templateSnapshot: snapshot(template),
      },
    });
  });
}
