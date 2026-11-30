import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient, SepayBillingProvider } from "@rakazo/adapters";
import { createDb } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { discardBotIntroRun } from "../discard-bot-intro.js";
import { sessionCookieHeader } from "../index.js";
import { startModelEmulator } from "../model-emulator.js";
import { asSystem } from "../system-db.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };
const databaseAvailable = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const fixtureOrigin = "http://127.0.0.1:5173";

describe.skipIf(!databaseAvailable)("prepaid model funding", () => {
  let connection: ReturnType<typeof createDb>;
  let previous: { prepaidPlansEnabled: boolean; modelCreditsEnabled: boolean } | null;
  beforeAll(async () => {
    connection = createDb(process.env.DATABASE_URL!);
    previous = await asSystem(connection.prisma).deploymentSettings.findUnique({
      where: { id: "default" },
      select: { prepaidPlansEnabled: true, modelCreditsEnabled: true },
    });
  });
  afterAll(async () => {
    try {
      await asSystem(connection.prisma).deploymentSettings.updateMany({
        where: { id: "default" },
        data: previous ?? { modelCreditsEnabled: false, prepaidPlansEnabled: false },
      });
    } finally {
      await connection.prisma.$disconnect();
      await connection.pool.end();
    }
  });
  it.each(["standard", "pro"] as const)(
    "uses a saved model connection for a completed run on tier %s (B21)",
    async (tier) => {
      vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
      const fixtureKey = "offline-product-fixture-key";
      const model = await startModelEmulator({
        apiKey: fixtureKey,
        steps: [
          {
            expect(request) {
              expect(JSON.stringify(request.messages)).toContain("Trả lời chào.");
            },
            response: { type: "text", text: "Xin chào." },
            usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
          },
        ],
      });
      const dataDir = await mkdtemp(path.join(tmpdir(), "rakazo-offline-product-"));
      let stop: (() => Promise<void>) | undefined;
      try {
        const { createApp } = await import("@rakazo/api/app");
        const handles = await createApp({
          databaseUrl: process.env.DATABASE_URL!,
          prisma: connection.prisma,
          authUrl: fixtureOrigin,
          webOrigin: fixtureOrigin,
          dataDir,
          billing: new SepayBillingProvider({
            bankCode: "TEST",
            bankName: "Test",
            accountNumber: "000",
            accountHolder: "Fixture",
          }),
          sandboxProvider: "fake",
          agentRuntime: "pi",
          wakeupDriver: "memory",
          signupsEnabled: "true",
          composio: new ComposioConnector({ client: new FakeComposioClient() }),
          encryptionKey: "offline-model-fixture-encryption-key",
        });
        stop = handles.stop;
        const email = `offline-pi-${randomUUID()}@example.test`;
        const signup = await handles.app.request("/api/auth/sign-up/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: fixtureOrigin },
          body: JSON.stringify({
            email,
            password: "password12",
            name: "Offline fixture",
          }),
        });
        expect(signup.status).toBeLessThan(400);
        const cookie = sessionCookieHeader(signup);
        const db = asSystem(handles.prisma);
        const user = await db.user.findUniqueOrThrow({ where: { email } });
        const { organizationId } = await db.member.findFirstOrThrow({
          where: { userId: user.id, role: "owner" },
        });
        await db.billingAccount.create({
          data: {
            organizationId,
            customerId: organizationId,
            prepaid: true,
            byokTier: tier,
            byokPriceCents: tier === "standard" ? 199000 : 599000,
            status: "active",
            currentPeriodEndsAt: new Date(Date.now() + 86400000),
          },
        });
        expect(
          await db.deploymentSettings.findUniqueOrThrow({ where: { id: "default" } }),
        ).toMatchObject({ modelCreditsEnabled: false, prepaidPlansEnabled: true });
        expect(await rpc(handles.app, cookie, "billing/status")).toMatchObject({
          memberUsagePercent: tier === "standard" ? 20 : 5,
          computerUsagePercent: 0,
          computerUsageMicros: { used: 0, limit: tier === "standard" ? 5_000_000 : 15_000_000 },
          contactPlan: { name: "Business", checkout: false, price: null },
          hostedMedia: { status: "coming_soon", speech: 0, image: 0, video: 0 },
        });
        expect(await rpc(handles.app, cookie, "billing/storageUsage")).toMatchObject({
          usedPercent: 0,
          limitBytes: tier === "standard" ? 10_000_000_000 : 30_000_000_000,
        });
        await rpc(handles.app, cookie, "models/connect", {
          provider: model.model.provider,
          modelId: model.model.id,
          baseUrl: model.baseUrl,
          apiKey: fixtureKey,
          contextWindow: 160_000,
          maxTokens: 4096,
        });
        const bot = await rpc<{ id: string }>(handles.app, cookie, "bots/create", {
          name: "Billing fixture",
          title: "",
          description: "",
          instructions: "Complete the task.",
          notifyOnFinish: false,
        });
        await discardBotIntroRun(handles, cookie, bot.id);
        await rpc(handles.app, cookie, "bots/update", {
          botId: bot.id,
          modelProvider: model.model.provider,
          modelId: model.model.id,
        });
        const sent = await rpc<{ runId: string }>(handles.app, cookie, "threads/send", {
          botId: bot.id,
          text: "Trả lời chào.",
        });
        await expect
          .poll(
            async () => {
              const run = await asSystem(handles.prisma).run.findUnique({
                where: { id: sent.runId },
                select: { status: true },
              });
              if (run?.status === "failed") model.assertComplete();
              return run?.status;
            },
            { timeout: 15_000, interval: 100 },
          )
          .toBe("completed");
        model.assertComplete();
        expect(
          await db.usageRecord.findFirst({ where: { runId: sent.runId, totalTokens: 15 } }),
        ).toMatchObject({ billing: "custom_endpoint" });
        expect(await db.modelCreditEntry.count({ where: { organizationId } })).toBe(0);
      } finally {
        try {
          await stop?.();
        } finally {
          await model.close();
          await rm(dataDir, { recursive: true, force: true });
        }
      }
    },
    30_000,
  );
});

async function rpc<T>(
  app: App,
  cookie: string,
  procedure: string,
  input: unknown = {},
): Promise<T> {
  const response = await app.request(`/rpc/${procedure}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: fixtureOrigin },
    body: JSON.stringify({ json: input }),
  });
  const body = (await response.json()) as { json?: T; error?: { message?: string } };
  if (response.status >= 400 || body.error)
    throw new Error(
      `${procedure}: ${body.error?.message ?? (body.json as { message?: string })?.message ?? response.status}`,
    );
  return body.json as T;
}
