import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createAdapterContext } from "@rakazo/adapter-kit";
import {
  attachWorkspaceFileToThread,
  backUpArtifactRemoval,
  deliverStorageWarning,
  destroyBot,
  FakeSandboxProvider,
  GraphileJobPublisher,
  LocalAgentHomeStore,
  migrateJobQueue,
  ObjectArtifactStore,
  removeStoredArtifacts,
} from "@rakazo/adapters";
import { BYOK_TIERS } from "@rakazo/contracts";
import {
  asSystem,
  createDb,
  createGroupRepos,
  createThreadEvents,
  runAsTenant,
  spaceStorageUsage,
} from "@rakazo/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryObjectStorage } from "../../../../packages/adapters/src/storage/object-storage.test-support.js";
import type { AdminContext } from "../cli/admin/admin-command.js";
import { parseAdminArgs } from "../cli/admin/commands.js";
import { listStorageUsage } from "../cli/admin/storage-usage.js";
import { createOwnedArtifact, deleteArtifactFamily, storeInboundAttachment } from "./artifacts.js";

const url = process.env.DATABASE_URL;
describe.skipIf(!url || !process.env.VERIFY_DATABASE)("B16 Organization storage allowance", () => {
  const actor = {
    spaceId: randomUUID(),
    userId: randomUUID(),
    isDeploymentOwner: false,
    email: "owner@example.test",
  };
  const org = randomUUID();
  const limits = Object.fromEntries(
    Object.entries(BYOK_TIERS).map(([tier, terms]) => [tier, terms.storageLimitBytes]),
  );
  let db: ReturnType<typeof createDb>;
  let system: ReturnType<typeof createDb>["prisma"];
  let botId: string;
  let dir: string;
  const storage = new MemoryObjectStorage();
  const key = { id: "test-key", spaceId: actor.spaceId, version: 1, key: randomBytes(32) };
  const artifacts = new ObjectArtifactStore(storage, {
    encryptWrites: true,
    current: async () => key,
    byId: async () => key,
  });
  let jobs: GraphileJobPublisher;
  beforeAll(() => migrateJobQueue(process.env.DATABASE_MIGRATION_URL ?? url!));
  const upload = (name: string, groupId?: string) =>
    runAsTenant(actor, () =>
      createOwnedArtifact({ prisma: db.prisma, artifacts }, actor, {
        botId,
        name,
        mimeType: "text/plain",
        contentBase64: "aGVsbG8=",
        groupId,
      }),
    );
  const usage = () => runAsTenant(actor, () => spaceStorageUsage(db.prisma, actor.spaceId));
  const seedUsage = (usedBytes: bigint) =>
    system.organizationStorage.upsert({
      where: { organizationId: org },
      create: { organizationId: org, usedBytes },
      update: { usedBytes },
    });
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "storage-allowance-"));
    db = createDb(url!);
    system = asSystem(db.prisma);
    jobs = new GraphileJobPublisher(db.pool);
    await system.user.create({
      data: { id: actor.userId, name: "Owner", email: `${org}@example.test`, emailVerified: true },
    });
    await system.organization.create({
      data: {
        id: org,
        name: "Example",
        slug: org,
        createdAt: new Date(),
        members: {
          create: { id: randomUUID(), role: "owner", userId: actor.userId, createdAt: new Date() },
        },
      },
    });
    await system.space.create({
      data: { id: actor.spaceId, name: "General", organizationId: org },
    });
    await system.spaceMember.create({
      data: {
        createdAt: new Date(),
        id: randomUUID(),
        spaceId: actor.spaceId,
        organizationId: org,
        userId: actor.userId,
        role: "owner",
      },
    });
    const bot = await system.bot.create({
      data: { spaceId: actor.spaceId, userId: actor.userId, name: "Test", color: "blue" },
    });
    botId = bot.id;
    await system.thread.create({ data: { botId, spaceId: actor.spaceId, userId: actor.userId } });
    await system.billingAccount.create({
      data: { organizationId: org, customerId: org, byokTier: "standard" },
    });
    await system.deploymentSettings.upsert({
      where: { id: "default" },
      create: { id: "default", storageLimits: limits },
      update: { storageLimits: limits },
    });
  });
  afterEach(async () => {
    await system.deploymentSettings.update({
      where: { id: "default" },
      data: { storageLimits: {} },
    });
    await system.organization.deleteMany({ where: { id: org } });
    await system.user.deleteMany({ where: { id: actor.userId } });
    await jobs.close();
    await db.prisma.$disconnect();
    await db.pool.end();
    storage.objects.clear();
    await rm(dir, { recursive: true, force: true });
  });
  it("delivers one owner alert and email per upward crossing", async () => {
    await seedUsage(7999999995n);
    const first = await upload("first.txt");
    const next = await upload("second.txt");
    const send = vi.fn(async () => {}),
      publishChatAlert = vi.fn(async () => {});
    const deps = {
      prisma: db.prisma,
      email: {
        describe: () => ({
          id: "fake",
          contractVersion: "1",
          adapterVersion: "1",
          capabilities: { transactional: true },
        }),
        send,
      },
      events: { publishChatAlert },
    };
    const deliver = async () => {
      const notices = await system.storageWarning.findMany({ where: { organizationId: org } });
      expect(notices).toHaveLength(1);
      const notice = notices[0]!;
      const backup = await db.pool.query(
        "SELECT task_identifier FROM graphile_worker.jobs WHERE key=$1",
        [`storage.warning:${notice.id}`],
      );
      expect(backup.rows).toEqual([{ task_identifier: "storage.warning" }]);
      await deliverStorageWarning(deps, notice.id);
      await deliverStorageWarning(deps, notice.id);
      await jobs.cancel(`storage.warning:${notice.id}`);
    };
    await deliver();
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: `${org}@example.test` }),
    );
    expect(publishChatAlert).toHaveBeenCalledExactlyOnceWith(
      actor.userId,
      expect.objectContaining({ spaceId: actor.spaceId, kind: "help" }),
    );
    for (const file of [first, next])
      await runAsTenant(actor, () =>
        deleteArtifactFamily({ prisma: db.prisma, artifacts }, actor, { familyId: file.id }),
      );
    await upload("again.txt");
    await system.bot.update({ where: { id: botId }, data: { archivedAt: new Date() } });
    await deliver();
    expect(send).toHaveBeenCalledTimes(2);
    expect(publishChatAlert).toHaveBeenCalledTimes(1);
  });
  it("keeps receiving messaging attachments at the limit", async () => {
    await seedUsage(10000000000n);
    await runAsTenant(actor, () =>
      storeInboundAttachment({ prisma: db.prisma, artifacts }, actor, {
        botId,
        clientNonce: "inbound-1",
        attachment: {
          name: "inbound.txt",
          mimeType: "text/plain",
          fetch: async () => Buffer.from("abc"),
        },
      }),
    );
    expect((await usage()).usedBytes).toBe(10000000003);
  });
  it("admits exactly one last upload and leaves chatting available", async () => {
    await seedUsage(9999999995n);
    const results = await Promise.allSettled([upload("a.txt"), upload("b.txt")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "STORAGE_LIMIT_EXCEEDED" },
    });
    expect(storage.objects.size).toBe(1);
    await expect(
      runAsTenant(actor, () =>
        attachWorkspaceFileToThread(
          { prisma: db.prisma, artifacts },
          {
            ...actor,
            botId,
            runId: "test-run",
            filePath: "bot.txt",
            bytes: Buffer.from("x"),
            operationId: "test-write",
          },
        ),
      ),
    ).resolves.toBeDefined();
    await expect(upload("full.txt")).rejects.toMatchObject({ code: "STORAGE_LIMIT_EXCEEDED" });
    const thread = await system.thread.findUniqueOrThrow({ where: { botId } });
    const sent = await runAsTenant(actor, () =>
      createThreadEvents(db.prisma).sendUserMessage({
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        threadId: thread.id,
        blocks: [{ kind: "text", text: "Xin chào" }],
        prompt: "Xin chào",
        trigger: "user",
      }),
    );
    expect(sent.runId).toEqual(expect.any(String));
    expect(await usage()).toEqual({
      computerBytes: 0,
      fileBytes: 10000000001,
      usedBytes: 10000000001,
      limitBytes: 10000000000,
    });
    const {
      json: { organizations },
    } = await listStorageUsage(system);
    expect(organizations).toContainEqual({
      id: org,
      name: "Example",
      usedBytes: 10000000001,
      limitBytes: 10000000000,
      percent: 100,
      estimatedMonthlyCostUsd: 0.15,
    });
    expect(organizations.map((o) => o.usedBytes)).toEqual(
      organizations.map((o) => o.usedBytes).sort((a, b) => b - a),
    );
  });
  it("reports computer archives and uploaded files with a configurable monthly cost", async () => {
    await upload("hello.txt");
    await system.computer.create({
      data: {
        userId: actor.userId,
        spaceId: actor.spaceId,
        homeKey: org,
        scopeKey: org,
        kind: "fixture",
        homeArchiveBytes: 2000000000n,
        homeStorageRevision: "r1",
      },
    });
    expect(await usage()).toMatchObject({
      usedBytes: 2000000005,
      computerBytes: 2000000000,
      fileBytes: 5,
    });
    const list = parseAdminArgs(["storage", "list", "--monthly-price-usd-per-gb", "0.25"]);
    expect((await list!.run({ prisma: system } as AdminContext)).json.organizations).toContainEqual(
      expect.objectContaining({ id: org, estimatedMonthlyCostUsd: 0.5 }),
    );
  });
  it("reads the Team and unlimited allowances from the catalog", async () => {
    await system.billingAccount.update({
      where: { organizationId: org },
      data: { byokTier: "pro" },
    });
    expect((await usage()).limitBytes).toBe(30000000000);
    await system.billingAccount.update({
      where: { organizationId: org },
      data: { byokTier: "max" },
    });
    expect((await usage()).limitBytes).toBeNull();
  });
  it("keeps a deployment without billing unlimited even with a previously billed account", async () => {
    await system.deploymentSettings.update({
      where: { id: "default" },
      data: { storageLimits: {} },
    });
    await seedUsage(30000000000n);
    await upload("ok.txt");
    expect(await usage()).toEqual({
      computerBytes: 0,
      fileBytes: 30000000005,
      usedBytes: 30000000005,
      limitBytes: null,
    });
  });
  it("removes only the deleted group thread's objects, then the bot's remaining objects", async () => {
    const group = await system.chatGroup.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        name: "Group",
        members: { create: { botId } },
      },
    });
    await system.thread.create({
      data: { spaceId: actor.spaceId, userId: actor.userId, groupId: group.id },
    });
    await upload("group.txt", group.id);
    await upload("direct.txt");
    const ctx = createAdapterContext(actor, botId, "remove");
    await runAsTenant(actor, async () => {
      const removed = await createGroupRepos(db.prisma).removeGroup(
        actor,
        group.id,
        (tx, _bot, keys) => backUpArtifactRemoval(tx, jobs, ctx, keys),
      );
      await removeStoredArtifacts(artifacts, jobs, removed.artifactStorageKeys, ctx);
    });
    expect(storage.objects.size).toBe(1);
    expect((await usage()).usedBytes).toBe(5);
    const bot = await system.bot.findUniqueOrThrow({ where: { id: botId } });
    vi.spyOn(storage, "delete").mockRejectedValueOnce(new Error("test storage offline"));
    const remaining = await system.artifact.findFirstOrThrow({ where: { spaceId: actor.spaceId } });
    await runAsTenant(actor, () =>
      destroyBot(
        {
          prisma: db.prisma,
          jobs,
          artifacts,
          sandbox: new FakeSandboxProvider(),
          home: new LocalAgentHomeStore(dir),
        },
        bot,
        ctx,
        { deleteMemories: false },
      ),
    );
    expect((await usage()).usedBytes).toBe(0);
    const jobKey = `artifact.remove:${actor.spaceId}:${remaining.storageKey}`;
    const retry = await db.pool.query(
      "SELECT task_identifier,run_at <= now() AS due FROM graphile_worker.jobs WHERE key=$1",
      [jobKey],
    );
    expect(retry.rows).toEqual([{ task_identifier: "artifact.remove", due: true }]);
    await removeStoredArtifacts(artifacts, jobs, [remaining.storageKey], ctx);
    expect(storage.objects.size).toBe(0);
  });
});
