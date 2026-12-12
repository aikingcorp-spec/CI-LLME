import { publicTaskView } from "@rakazo/adapters";
import type { Auth } from "@rakazo/auth";
import { API_KEY_PREFIX } from "@rakazo/auth";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { runAsTenant } from "@rakazo/db";
import type { Hono } from "hono";

type BotAccessDeps = {
  prisma: PrismaClient;
  auth: Pick<NonNullable<Auth["apiKeys"]>, "verifyApiKey">;
};

async function readTask(prisma: PrismaClient, actor: Actor, keyId: string, taskId: string) {
  const { spaceId, userId } = actor;
  const grant = await prisma.apiKey.findFirst({
    where: {
      id: keyId,
      referenceId: userId,
      spaceId,
      enabled: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      user: { deactivatedAt: null },
      membership: { space: { deletingAt: null } },
    },
    select: { botId: true },
  });
  if (!grant) return null;
  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      userId,
      spaceId,
      botId: grant.botId ?? undefined,
      bot: { spaceId, archivedAt: null },
      thread: { spaceId },
    },
    select: {
      id: true,
      botId: true,
      threadId: true,
      thread: { select: { botId: true } },
      createdAt: true,
      updatedAt: true,
      runs: {
        where: { userId, spaceId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, status: true, updatedAt: true, botId: true, threadId: true },
      },
    },
  });
  if (
    !task ||
    task.thread.botId !== task.botId ||
    task.runs.some((run) => run.botId !== task.botId || run.threadId !== task.threadId)
  )
    return null;
  const replies = await prisma.message.findMany({
    where: {
      threadId: task.threadId,
      runId: { in: task.runs.map((run) => run.id) },
      role: "bot",
      OR: [{ botId: null }, { botId: task.botId }],
    },
    orderBy: { seq: "asc" },
    select: { id: true, blocks: true, runId: true, createdAt: true },
  });
  return publicTaskView(task, task.runs, replies);
}

export function mountPublicApiRoutes(app: Hono, { prisma, auth }: BotAccessDeps) {
  app.get("/api/v1/tasks/:id", async (c) => {
    c.header("cache-control", "no-store");
    const unauthorized = () =>
      c.json({ error: { message: "Invalid API key", status: 401 } }, 401, {
        "www-authenticate": 'Bearer realm="VNBot"',
      });
    const key = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (!key?.startsWith(API_KEY_PREFIX)) return unauthorized();
    const verified = await auth.verifyApiKey(key);
    if (!verified.ok) {
      if (verified.reason === "rate_limited")
        return c.json({ error: { message: "Too many requests", status: 429 } }, 429, {
          "retry-after": String(Math.max(1, Math.ceil(verified.retryAfterMs / 1000))),
        });
      return unauthorized();
    }
    const { keyId, userId } = verified;
    const keyRow = await prisma.apiKey.findFirst({
      where: { id: keyId, referenceId: userId, user: { deactivatedAt: null } },
      select: { spaceId: true, user: { select: { email: true } } },
    });
    if (!keyRow?.spaceId) return unauthorized();
    const actor: Actor = {
      userId,
      email: keyRow.user.email,
      spaceId: keyRow.spaceId,
      isDeploymentOwner: false,
    };
    const task = await runAsTenant(actor, () => readTask(prisma, actor, keyId, c.req.param("id")));
    if (!task) return c.json({ error: { message: "No task with that id", status: 404 } }, 404);
    return c.json(task);
  });
}
