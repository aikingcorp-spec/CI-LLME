import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { createApp } from "@rakazo/api/app";
import { asSystem } from "@rakazo/db";
import { redactSensitiveText } from "@rakazo/logging";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { discardBotIntroRun } from "../discard-bot-intro.js";
import { sessionCookieHeader } from "../index.js";

type AppHandles = Awaited<ReturnType<typeof createApp>>;

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const origin = "http://127.0.0.1:5173";
const password = "test-password-123";

describe.skipIf(!databaseUrl)("bot access with an API key, through the composed app", () => {
  let dataDir: string;
  let handles: AppHandles;

  async function signUp(name: string) {
    const response = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email: `${name}-${Date.now()}@example.test`, password, name }),
    });
    expect(response.status).toBeLessThan(400);
    const cookie = sessionCookieHeader(response);
    const call = async (procedure: string, json: unknown = {}) => {
      const answer = await handles.app.request(`/rpc/${procedure}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, origin },
        body: JSON.stringify({ json }),
      });
      return { status: answer.status, body: ((await answer.json()) as { json: unknown }).json };
    };
    const createBot = async (botName: string) => {
      const created = await call("bots/create", {
        name: botName,
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      const id = (created.body as { id: string }).id;
      await discardBotIntroRun(handles, cookie, id);
      return id;
    };
    const confirm = () =>
      handles.app.request("/api/auth/confirm-identity", {
        method: "POST",
        headers: { "content-type": "application/json", cookie, origin },
        body: JSON.stringify({ password }),
      });
    return { call, createBot, confirm, cookie };
  }

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), "vnbot-bot-access-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: databaseUrl!,
      botApi: { maxApiKeysPerAccount: 2, apiKeyRequestsPerMinute: 60 },
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      webOrigin: origin,
      authUrl: origin,
    });
  });

  afterAll(async () => {
    await handles?.stop();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  async function fixture(name: string) {
    const session = await signUp(name);
    const who = (await session.call("me")).body as { userId: string; spaceId: string };
    const botId = await session.createBot("Scout");
    const db = asSystem(handles.prisma);
    const { id: threadId } = await db.thread.findUniqueOrThrow({ where: { botId } });
    const scope = { botId, threadId, userId: who.userId, spaceId: who.spaceId };
    const task = await db.task.create({
      data: { ...scope, status: "working", prompt: "private prompt" },
    });
    const run = await db.run.create({
      data: { ...scope, taskId: task.id, status: "waiting_input", trigger: "message" },
    });
    await db.message.create({
      data: {
        threadId,
        botId,
        seq: 99,
        role: "bot",
        runId: run.id,
        blocks: [{ kind: "ask", status: "pending", text: "Approve this?" }],
      },
    });
    const issue = async (id?: string) => {
      const input = id ? { scope: "bot", botId: id } : { scope: "space" };
      const result = await session.call("apiKeys/create", { name: "script", ...input });
      expect(result.status).toBe(200);
      return result.body as { id: string; key: string };
    };
    return { ...session, ...scope, db, issue, taskId: task.id };
  }

  const read = (taskId: string, key: string) =>
    handles.app.request(`/api/v1/tasks/${taskId}`, { headers: { authorization: `Bearer ${key}` } });

  it("binds keys after identity confirmation, hides plaintext and rejects an unbound or revoked key", async () => {
    const owner = await fixture("owner");
    const input = { name: "script", scope: "bot", botId: owner.botId };
    expect((await owner.call("apiKeys/create", input)).status).toBe(403);
    expect((await owner.confirm()).status).toBe(200);
    expect((await owner.call("apiKeys/create", { name: "script" })).status).toBe(400);
    const key = await owner.issue(owner.botId);
    const stored = await owner.db.apiKey.findUniqueOrThrow({ where: { id: key.id } });
    expect(stored.key).not.toBe(key.key);
    expect(stored.start).toBeNull();
    expect(redactSensitiveText(key.key)).not.toContain(key.key);
    const listed = await owner.call("apiKeys/list");
    expect(listed.body).toMatchObject([{ id: key.id, botId: owner.botId, spaceId: owner.spaceId }]);
    expect(JSON.stringify(listed.body)).not.toContain(key.key);
    expect(JSON.stringify(listed.body)).not.toContain(stored.key);
    const response = await read(owner.taskId, key.key);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      id: owner.taskId,
      status: "needs_input",
      question: "Approve this?",
    });
    expect(
      (
        await handles.app.request(`/api/v1/tasks/${owner.taskId}`, {
          headers: { cookie: owner.cookie },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await handles.app.request("/api/auth/api-key/create", {
          method: "POST",
          headers: { cookie: owner.cookie },
        })
      ).status,
    ).toBe(404);
    expect((await owner.call("apiKeys/revoke", { id: key.id })).status).toBe(200);
    expect((await read(owner.taskId, key.key)).status).toBe(401);
    const unbound = await owner.issue();
    await owner.db.apiKey.update({ where: { id: unbound.id }, data: { spaceId: null } });
    expect((await read(owner.taskId, unbound.key)).status).toBe(401);
  });

  it("limits keys to the original Space, active bot and the actor's own tasks", async () => {
    const owner = await fixture("first");
    const other = await fixture("other");
    await owner.confirm();
    const refused = await owner.call("apiKeys/create", {
      name: "foreign",
      scope: "bot",
      botId: other.botId,
    });
    expect(refused.status).toBe(404);
    expect(await owner.db.apiKey.count({ where: { referenceId: owner.userId } })).toBe(0);
    const sibling = await owner.createBot("Second");
    const otherThread = await owner.db.thread.findUniqueOrThrow({ where: { botId: sibling } });
    const bot = await owner.issue(sibling);
    const space = await owner.issue();
    expect((await read(owner.taskId, bot.key)).status).toBe(404);
    expect((await read(owner.taskId, space.key)).status).toBe(200);
    expect((await read(other.taskId, space.key)).status).toBe(404);
    const mismatched = await owner.db.task.create({
      data: {
        spaceId: owner.spaceId,
        userId: owner.userId,
        botId: owner.botId,
        threadId: otherThread.id,
        status: "working",
        prompt: "mismatched thread",
      },
    });
    expect((await read(mismatched.id, space.key)).status).toBe(404);
    const where = { id: owner.botId };
    await owner.db.bot.update({ where, data: { archivedAt: new Date() } });
    expect((await read(owner.taskId, space.key)).status).toBe(404);
    await owner.db.bot.update({ where, data: { archivedAt: null } });
    await owner.db.task.update({ where: { id: owner.taskId }, data: { userId: other.userId } });
    expect((await read(owner.taskId, space.key)).status).toBe(404);
    await owner.db.bot.delete({ where: { id: sibling } });
    expect((await read(owner.taskId, bot.key)).status).toBe(401);
  });

  it("stops a bot key after a move and drops all keys when membership ends", async () => {
    const owner = await fixture("move");
    const other = await fixture("destination");
    await owner.confirm();
    const key = await owner.issue(owner.botId);
    const space = await owner.issue();
    await owner.db.bot.update({ where: { id: owner.botId }, data: { spaceId: other.spaceId } });
    expect((await read(owner.taskId, key.key)).status).toBe(404);
    await owner.db.spaceMember.delete({
      where: { spaceId_userId: { spaceId: owner.spaceId, userId: owner.userId } },
    });
    expect((await read(owner.taskId, space.key)).status).toBe(401);
    expect((await read(owner.taskId, key.key)).status).toBe(401);
  });

  it("counts simultaneous reads against the same key and refuses a deactivated account", async () => {
    const owner = await fixture("rate");
    await owner.confirm();
    const key = await owner.issue();
    await owner.db.apiKey.update({ where: { id: key.id }, data: { rateLimitMax: 2 } });
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => read(owner.taskId, key.key)),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([200, 200, 429, 429]);
    expect(
      Number(responses.find((r) => r.status === 429)?.headers.get("retry-after")),
    ).toBeGreaterThan(0);
    const next = await owner.issue();
    await owner.db.user.update({
      where: { id: owner.userId },
      data: { deactivatedAt: new Date() },
    });
    expect((await read(owner.taskId, next.key)).status).toBe(401);
  });

  it("serializes concurrent issuance against the account limit", async () => {
    const owner = await fixture("limit");
    await owner.confirm();
    const results = await Promise.all(
      ["one", "two", "three"].map((name) => owner.call("apiKeys/create", { name, scope: "space" })),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 200, 409]);
    expect(await owner.db.apiKey.count({ where: { referenceId: owner.userId } })).toBe(2);
  });
});
