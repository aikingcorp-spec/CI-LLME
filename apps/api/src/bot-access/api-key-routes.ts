import type { Auth } from "@rakazo/auth";
import type { Actor, ApiKey, RpcInput } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { requireIdentityConfirmation } from "../auth/identity-confirmation.js";
import type { RouterContext } from "../routes/context.js";

const listed = { id: true, name: true, botId: true, createdAt: true, lastRequest: true } as const;

function apiKeyDto(
  spaceId: string,
  row: {
    id: string;
    name: string | null;
    botId: string | null;
    createdAt: Date;
    lastRequest: Date | null;
  },
): ApiKey {
  return {
    id: row.id,
    name: row.name ?? "",
    spaceId,
    botId: row.botId,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastRequest?.toISOString() ?? null,
  };
}

async function issueApiKey(
  prisma: PrismaClient,
  auth: Pick<NonNullable<Auth["apiKeys"]>, "createApiKey">,
  actor: Actor,
  input: RpcInput<"apiKeys/create">,
  maxKeys: number,
) {
  const { userId, spaceId } = actor;
  const botId = input.scope === "bot" ? input.botId : null;
  const created = await auth.createApiKey(userId, input.name);
  try {
    const row = await prisma.$transaction(async (tx) => {
      // Serialize the account cap across Spaces. Unbound plugin rows never grant access.
      await tx.$queryRaw`SELECT id FROM "user" WHERE id = ${userId} FOR UPDATE`;
      const member = await tx.spaceMember.findFirst({
        where: {
          userId,
          spaceId,
          space: { deletingAt: null },
          member: { user: { deactivatedAt: null } },
        },
        select: { id: true },
      });
      if (!member) throw new ClientError("NOT_FOUND", "Space not found");
      if (botId !== null) {
        const bot = await tx.bot.findFirst({
          where: { id: botId, spaceId, archivedAt: null },
          select: { id: true },
        });
        if (!bot) throw new ClientError("NOT_FOUND", "Bot not found");
      }
      const count = await tx.apiKey.count({
        where: { referenceId: userId, spaceId: { not: null } },
      });
      if (count >= maxKeys) throw new ClientError("CONFLICT", "Delete a key before adding another");
      return tx.apiKey.update({
        where: { id: created.id, referenceId: userId, spaceId: null },
        data: { spaceId, botId },
        select: listed,
      });
    });
    return { ...apiKeyDto(spaceId, row), key: created.key };
  } catch (error) {
    await prisma.apiKey.deleteMany({ where: { id: created.id, referenceId: userId } });
    throw error;
  }
}

export function apiKeysRoutes({ deps, authed }: RouterContext) {
  const config = () => {
    if (!deps.env.botApi || !deps.auth.apiKeys)
      throw new ClientError("NOT_FOUND", "Bot API unavailable");
    return { ...deps.env.botApi, auth: deps.auth.apiKeys };
  };
  return {
    apiKeys: {
      list: authed.apiKeys.list.handler(async ({ context }) => {
        config();
        const { spaceId, userId } = context.actor;
        const rows = await deps.prisma.apiKey.findMany({
          where: { referenceId: userId, spaceId },
          orderBy: { createdAt: "desc" },
          select: listed,
        });
        return rows.map((row) => apiKeyDto(spaceId, row));
      }),
      create: authed.apiKeys.create.handler(async ({ context, input }) => {
        const { maxApiKeysPerAccount, auth } = config();
        await requireIdentityConfirmation(deps.auth, context);
        return issueApiKey(deps.prisma, auth, context.actor, input, maxApiKeysPerAccount);
      }),
      revoke: authed.apiKeys.revoke.handler(async ({ context, input }) => {
        config();
        const { spaceId, userId } = context.actor;
        const { count } = await deps.prisma.apiKey.deleteMany({
          where: { id: input.id, referenceId: userId, spaceId },
        });
        if (!count) throw new ClientError("NOT_FOUND", "API key not found");
        return { ok: true as const };
      }),
    },
  };
}
