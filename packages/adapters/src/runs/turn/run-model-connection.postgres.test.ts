import { randomUUID } from "node:crypto";
import { asSystem, createDb, provisionMessagingIdentity, runAsSystem } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { serializeModelSecret } from "../../models/model-secret.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { resolveRunModel } from "./run-model.js";

const url = process.env.DATABASE_URL;
it.runIf(process.env.VERIFY_DATABASE && url)(
  "retries and resolves follow-ups on the selected account until it is disconnected",
  async () => {
    const db = createDb(url!);
    const prisma = asSystem(db.prisma);
    const address = `pin-${randomUUID()}@example.test`;
    const identity = await runAsSystem("model pin fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    const { userId, spaceId, botId } = identity;
    try {
      const connect = async (label: string) => {
        const secret = await prisma.secret.create({
          data: {
            userId,
            kind: "model",
            ciphertext: serializeModelSecret({ kind: "api_key", key: `fixture-${label}` }),
          },
        });
        return prisma.userModelCredential.create({
          data: { userId, provider: "google", label, secretId: secret.id },
        });
      };
      const chosen = await connect("work");
      await connect("personal");
      await prisma.bot.update({
        where: { id: botId },
        data: {
          modelProvider: "google",
          modelId: "gemini-4-hydrogen",
          modelCredentialId: chosen.id,
        },
      });
      const load = vi
        .fn(async (ciphertext: string, _secretId: string) => ciphertext)
        .mockRejectedValueOnce(new Error("temporary store outage"));
      const deps = {
        prisma,
        secretStore: { load },
        billingEnabled: false,
      } as unknown as ExecutorDeps;
      const resolve = () => resolveRunModel(deps, { userId, spaceId, botId });
      await expect(resolve()).rejects.toThrow("temporary store outage");
      await expect(resolve()).resolves.toMatchObject({
        connectionId: chosen.id,
        apiKey: "fixture-work",
      });
      await expect(resolve()).resolves.toMatchObject({
        connectionId: chosen.id,
        apiKey: "fixture-work",
      });
      await prisma.userModelCredential.delete({ where: { id: chosen.id } });
      await expect(resolve()).rejects.toThrow(
        "Select an available model connection in bot settings.",
      );
      expect(load.mock.calls.map(([, id]) => id)).toEqual([
        chosen.secretId,
        chosen.secretId,
        chosen.secretId,
      ]);
    } finally {
      await prisma.messagingIdentity.deleteMany({ where: { address } });
      await prisma.organization.deleteMany({ where: { id: spaceId } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  },
);
