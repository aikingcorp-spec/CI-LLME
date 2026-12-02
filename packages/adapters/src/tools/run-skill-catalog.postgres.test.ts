import { randomUUID } from "node:crypto";
import {
  expandSkillReferencesInPrompt,
  findBotTemplate,
  formatSkillsCatalogInstruction,
} from "@rakazo/core";
import {
  appendEvent,
  asSystem,
  createDb,
  runAsSystem,
  runAsTenant,
  sendUserMessage,
} from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { createRunExecutor } from "../runs/executor/executor.js";
import {
  runSkillCatalog,
  setSkillDestination,
  skillCreateFromTool,
  skillReadFromTool,
} from "./skill-tools.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;

describe.skipIf(!databaseUrl)("skills carried by a Space member's bot (PostgreSQL)", () => {
  it("resolves the bot's craft, a member's personal library and an explicit slash pick", async () => {
    const { prisma, pool } = createDb(databaseUrl!);
    const organizationId = randomUUID();
    const spaceId = randomUUID();
    const botId = randomUUID();
    const otherBotId = randomUUID();
    const librarySpace = randomUUID();
    const threadId = randomUUID();
    const owner = randomUUID();
    const member = randomUUID();
    const actor = { userId: member, spaceId };
    const scope = { botId, chatUserId: member, spaceId };
    const now = new Date();
    try {
      await runAsSystem("seed bot and member skills", async () => {
        await prisma.organization.create({
          data: { id: organizationId, name: "Fixture", slug: organizationId, createdAt: now },
        });
        await prisma.space.create({ data: { id: spaceId, organizationId, name: "Fixture" } });
        for (const [userId, role] of [
          [owner, "owner"],
          [member, "member"],
        ] as const) {
          await prisma.user.create({
            data: { id: userId, email: `${userId}@example.test`, name: role },
          });
          await prisma.member.create({
            data: { id: randomUUID(), organizationId, userId, role, createdAt: now },
          });
          await prisma.spaceMember.create({
            data: { id: randomUUID(), organizationId, spaceId, userId, role, createdAt: now },
          });
        }
        await prisma.space.create({
          data: { id: librarySpace, organizationId, name: "Owner library" },
        });
        await prisma.spaceMember.create({
          data: {
            id: randomUUID(),
            organizationId,
            spaceId: librarySpace,
            userId: owner,
            role: "owner",
            createdAt: now,
          },
        });
        await prisma.bot.create({
          data: { id: otherBotId, spaceId, userId: owner, name: "Other bot", color: "ink" },
        });
        await prisma.bot.create({
          data: { id: botId, spaceId, userId: owner, name: "Atlas", color: "ink" },
        });
        await prisma.thread.create({ data: { id: threadId, userId: owner, spaceId, botId } });
        for (const [userId, name, description] of [
          [owner, "Review", "Bot recipe"],
          [member, "review", "Personal recipe"],
          [member, "Notes", "Member notes"],
          [owner, "Private", "Owner notes"],
        ] as const) {
          await prisma.agentSkill.create({
            data: {
              userId,
              spaceId: userId === owner ? librarySpace : spaceId,
              name,
              description,
              content: `${description} body`,
              ...(description === "Bot recipe" && { botLinks: { create: { botId } } }),
            },
          });
        }
      });
      await runAsTenant(actor, async () => {
        const sent = await sendUserMessage(prisma, {
          ...actor,
          botId,
          threadId,
          authorUserId: member,
          blocks: [{ kind: "text", text: "Hello" }],
          prompt: "Hello",
          trigger: "user",
        });
        const run = await prisma.run.findUniqueOrThrow({ where: { id: sent.runId! } });
        expect(run.userId).toBe(member);
        const catalog = await runSkillCatalog(prisma, {
          botId: run.botId,
          chatUserId: run.userId,
          spaceId: run.spaceId,
        });
        expect(
          catalog
            .filter((entry) => entry.catalogSource !== "builtin")
            .map((entry) => [entry.name, entry.catalogSource]),
        ).toEqual([
          ["Review", "bot-own"],
          ["Notes", "personal"],
        ]);
        const instructions = formatSkillsCatalogInstruction(catalog);
        expect(instructions).toContain("- Review: Bot recipe");
        expect(instructions).not.toContain(" body");
        expect(
          await skillReadFromTool(prisma, { ...actor, botId }, { name: "review" }),
        ).toMatchObject({ content: "Bot recipe body" });
        expect(
          await skillReadFromTool(prisma, { ...actor, botId }, { name: "Private" }),
        ).toHaveProperty("error");
        expect(
          await skillReadFromTool(prisma, { ...actor, botId: otherBotId }, { name: "review" }),
        ).toMatchObject({ content: "Personal recipe body" });
        const linked = catalog.find((entry) => entry.catalogSource === "bot-own")!;
        expect(
          await skillReadFromTool(prisma, { ...actor, botId: otherBotId }, { skillId: linked.id }),
        ).toHaveProperty("error");
        expect(catalog.some((entry) => entry.catalogSource === "builtin")).toBe(true);
        expect(
          await skillReadFromTool(
            prisma,
            { ...actor, botId, pickedPrompt: "/review" },
            { name: "review" },
          ),
        ).toMatchObject({ content: "Personal recipe body" });
        const created = await skillCreateFromTool(prisma, actor, {
          botId,
          destination: "bot",
          name: "Intake",
          description: "Collect a brief",
          body: "Ask who will use the result.",
        });
        expect(created).toMatchObject({ ok: true, destination: "bot" });
        expect(
          await skillReadFromTool(prisma, { ...actor, botId: otherBotId }, { name: "Intake" }),
        ).toHaveProperty("error");
        expect(
          await skillReadFromTool(prisma, { ...actor, botId }, { name: "Intake" }),
        ).toHaveProperty("content");
        await setSkillDestination(prisma, actor, {
          botId,
          skillId: String(created.id),
          destination: "personal",
        });
        expect(
          (await runSkillCatalog(prisma, { ...scope, botId: otherBotId })).find(
            (s) => s.name === "Intake",
          )?.catalogSource,
        ).toBe("personal");
        const picked = await runSkillCatalog(prisma, { ...scope, pickedPrompt: "/review" });
        expect(expandSkillReferencesInPrompt("/review", picked)).toBe(
          "Use skill: review\n\nPersonal recipe body",
        );
      });
      // The owner's routine can only resolve the member's Notes through the bot link.
      const system = asSystem(prisma);
      const notes = await system.agentSkill.findFirstOrThrow({
        where: { ...actor, name: "Notes" },
      });
      await system.botSkill.create({ data: { botId, skillId: notes.id } });
      const dueAt = new Date(Date.now() - 60_000);
      const routine = await system.routine.create({
        data: {
          spaceId,
          botId,
          threadId,
          userId: owner,
          name: "Morning notes",
          prompt: "Prepare @Notes",
          crons: ["* * * * *"],
          active: true,
          nextRunAt: dueAt,
        },
      });
      const executor = createRunExecutor({
        prisma: system,
        jobs: { enqueue: async () => {}, cancel: async () => {} },
        events: {
          append: (input: Parameters<typeof appendEvent>[1]) => appendEvent(system, input),
          notify: async () => {},
        },
      } as unknown as Parameters<typeof createRunExecutor>[0]);
      await executor.wakeRoutine(routine.id, dueAt.toISOString());
      const tick = await system.run.findFirstOrThrow({
        where: { routineId: routine.id },
        include: { task: true },
      });
      expect(tick.userId).toBe(owner);
      expect(tick.task.prompt).toContain("Member notes body");
      const template = findBotTemplate("morning-briefing")!;
      await system.bot.update({ where: { id: botId }, data: { templateSnapshot: template } });
      await system.capabilityInstall.create({
        data: {
          spaceId,
          userId: owner,
          botId,
          kind: "bot-official",
          name: template.name,
          source: template.id,
          config: {
            reference: {
              kind: "official",
              ref: template.id,
              version: template.version,
              access: "free",
            },
            template,
            skillRequirements: {
              [template.skills[0]!.name]: { modelCapabilities: ["image-generation"] },
            },
            routineRequirements: { Morning: { plugins: ["example-plugin"] } },
          },
        },
      });
      const explicit = template.skills[0]!.name;
      const withheld = await skillReadFromTool(
        system,
        { ...actor, botId },
        { name: explicit },
        async (requirements) => {
          expect(requirements.modelCapabilities).toEqual(["image-generation"]);
          return false;
        },
      );
      expect(withheld).toHaveProperty("error");
      expect(withheld).not.toHaveProperty("content");
      const gated = await system.routine.create({
        data: {
          spaceId,
          botId,
          userId: owner,
          threadId,
          name: "Morning",
          officialRoutineName: "Morning",
          prompt: "Prepare notes",
          crons: ["* * * * *"],
          active: true,
          nextRunAt: dueAt,
        },
      });
      for (let i = 0; i < 2; i++) {
        await system.routine.update({ where: { id: gated.id }, data: { nextRunAt: dueAt } });
        await executor.wakeRoutine(gated.id, dueAt.toISOString());
      }
      expect(await system.run.count({ where: { routineId: gated.id } })).toBe(0);
      const notices = await system.message.findMany({
        where: { threadId, clientNonce: { startsWith: "routine-needs:" + gated.id + ":" } },
      });
      expect(notices.map((n) => n.blocks)).toEqual([
        [{ kind: "catalog_requirement", target: "plugin", name: "example-plugin" }],
      ]);
      await system.capabilityInstall.create({
        data: {
          spaceId,
          userId: owner,
          kind: "plugin",
          name: "example-plugin",
          source: "fixture",
          config: { name: "example-plugin" },
        },
      });
      await system.routine.update({ where: { id: gated.id }, data: { nextRunAt: dueAt } });
      await executor.wakeRoutine(gated.id, dueAt.toISOString());
      expect(await system.run.count({ where: { routineId: gated.id } })).toBe(1);
    } finally {
      await runAsSystem("clean bot skill fixture", async () => {
        await prisma.organization.deleteMany({ where: { id: organizationId } });
        await prisma.user.deleteMany({ where: { id: { in: [owner, member] } } });
      });
      await prisma.$disconnect();
      await pool.end();
    }
  });
});
