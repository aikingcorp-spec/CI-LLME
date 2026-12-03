import type { AdapterContext, ManagedConnectorProvider } from "@rakazo/adapter-kit";
import { connectorToolRequiresApproval } from "@rakazo/core";
import { createDb, resolveWithSpaceOwnerFallback } from "@rakazo/db";
import { afterAll, describe, expect, it, vi } from "vitest";
import { HostAwareSandbox } from "./computers/sandbox/host-aware-sandbox.js";
import { IntegrationProviderSettings } from "./integrations/integration-provider-settings.js";
import { PersonalIntegrationSettings } from "./personal-integration-settings.js";
import { BOT_IDENTITY, withBotIdentity } from "./product-identity.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";
import { EncryptedSecretStore } from "./secrets/secrets.js";

const { prisma, pool } = createDb("postgres://offline:offline@127.0.0.1:9/offline", {
  encryptContent: false,
});

afterAll(async () => {
  await prisma.$disconnect();
  await pool.end();
});

function ctx(userId: string, spaceId = "space-hcm-team"): AdapterContext {
  return {
    userId,
    spaceId,
    operationId: "op-scenario",
    traceId: "trace-scenario",
    signal: new AbortController().signal,
  };
}

function fakeComposioProvider(apiKey: string, calls: string[]): ManagedConnectorProvider {
  return {
    describe: () => ({
      id: "composio",
      contractVersion: "1",
      adapterVersion: "0",
      capabilities: { discover: true, oauth: true, secretsBrokered: true },
    }),
    discoverTools: async () => [],
    catalog: async () => [],
    listConnectedExternalIds: async () => [],
    connectionReady: async () => false,
    begin: async (request) => {
      calls.push(`begin:${apiKey}:${request.provider}`);
      return { authorizationUrl: "https://idp.example.test/authorize", state: "state-vn" };
    },
    complete: async () => ({ connectionRef: "conn-vn" }),
    revoke: async () => {},
    execute: async function* () {
      calls.push(`execute:${apiKey}`);
      yield { type: "result", data: { ok: true } };
    },
  } as ManagedConnectorProvider;
}

describe("VNBot 0.5.1 personal key isolation, host boundary, and brand prompt scenarios", () => {
  it("keeps one member's personal Composio key invisible and unusable to another member in the same Space", async () => {
    const ownerId = "user-minh-owner";
    const memberId = "user-lan-member";
    const rows = new Map<string, { ciphertext: string; revision: string }>();
    const rowKey = (userId: string, provider: string) => `${userId}:${provider}`;

    vi.spyOn(prisma.userIntegrationProviderConfig, "findUnique").mockImplementation(
      vi
        .fn()
        .mockImplementation(
          async ({ where }: { where: { userId_provider: { userId: string; provider: string } } }) =>
            rows.get(rowKey(where.userId_provider.userId, where.userId_provider.provider)) ?? null,
        ),
    );
    vi.spyOn(prisma.userIntegrationProviderConfig, "upsert").mockImplementation(
      vi
        .fn()
        .mockImplementation(
          async ({
            where,
            create,
            update,
          }: {
            where: { userId_provider: { userId: string; provider: string } };
            create: { ciphertext: string; revision: string };
            update: { ciphertext: string; revision: string };
          }) => {
            const key = rowKey(where.userId_provider.userId, where.userId_provider.provider);
            const next = rows.has(key) ? update : create;
            rows.set(key, next);
            return next;
          },
        ),
    );

    const personalCalls: string[] = [];
    const deploymentCalls: string[] = [];
    const secretStore = new EncryptedSecretStore("offline-vnbot-test-key");
    const personal = new PersonalIntegrationSettings(prisma, secretStore, (config) => {
      if (config.provider !== "composio" || !config.apiKey) {
        throw new Error("Unexpected provider");
      }
      return fakeComposioProvider(config.apiKey, personalCalls);
    });
    const settings = new IntegrationProviderSettings(
      prisma,
      secretStore,
      "identity",
      { composio: fakeComposioProvider("deployment-fallback-key", deploymentCalls) },
      undefined,
      personal,
    );

    await personal.save({ provider: "composio", apiKey: "ak_minh_personal_key" }, ctx(ownerId));

    // Owner sees and uses only their own personal key.
    expect(await personal.configured(ownerId, "composio")).toBe(true);
    expect(await personal.configured(memberId, "composio")).toBe(false);
    expect(await personal.prepare(memberId, "composio")).toBeUndefined();

    const connector = settings.providers().find((p) => p.describe().id === "composio");
    if (!connector) throw new Error("Missing composio connector");

    await connector.begin(
      { provider: "gmail", redirectUrl: "https://h1234.vnbot.run/integrations/callback" },
      ctx(ownerId),
    );
    expect(personalCalls).toEqual(["begin:ak_minh_personal_key:gmail"]);

    // Another member in the same Space cannot start OAuth or execute tools using the owner's key or deployment key.
    await expect(
      connector.begin(
        { provider: "gmail", redirectUrl: "https://h1234.vnbot.run/integrations/callback" },
        ctx(memberId),
      ),
    ).rejects.toThrow("Set up an integration provider in Integrations first");

    const runAsMember = async () => {
      for await (const _ev of connector.execute(
        { tool: "gmail_list_messages", args: {}, executionId: "exec-1" },
        ctx(memberId),
      )) {
        throw new Error("Member must never execute with another member's personal key");
      }
    };
    await expect(runAsMember()).rejects.toThrow(
      "Set up an integration provider in Integrations first",
    );
    expect(deploymentCalls).toEqual([]);
    expect(personalCalls).toEqual(["begin:ak_minh_personal_key:gmail"]);

    // Contrast: Space model credentials DO fall back from member to Space Owner.
    const fakeSpacePrisma = {
      spaceMember: {
        findFirst: vi.fn(async () => ({ userId: ownerId })),
      },
    };
    const modelCreds = new Map<string, string>([[ownerId, "cred-owner-main"]]);
    const fallback = await resolveWithSpaceOwnerFallback(
      fakeSpacePrisma as never,
      { userId: memberId, spaceId: "space-hcm-team" },
      "borrow space owner model",
      async (scope) => modelCreds.get(scope.userId) ?? null,
    );
    expect(fallback).toEqual({
      value: "cred-owner-main",
      effectiveUserId: ownerId,
      borrowed: true,
    });
  });

  it("refuses host computer creation for guests while allowing the machine owner", async () => {
    const isolated = new FakeSandboxProvider();
    const hostBase = new FakeSandboxProvider();
    const host = Object.assign(Object.create(Object.getPrototypeOf(hostBase)), hostBase, {
      describe: () => ({ ...hostBase.describe(), id: "desktop" }),
      provision: async (
        request: Parameters<FakeSandboxProvider["provision"]>[0],
        context: AdapterContext,
      ) => ({
        ...(await hostBase.provision(request, context)),
        kind: "desktop" as const,
      }),
    });
    const hostAllowed = vi.fn(
      async (context?: AdapterContext) => context?.userId === "user-minh-owner",
    );
    const sandbox = new HostAwareSandbox(isolated, host, hostAllowed);

    const ownerComputer = await sandbox.provision(
      { botId: "bot-1", homePath: "/home/owner" },
      ctx("user-minh-owner"),
    );
    expect(ownerComputer.kind).toBe("desktop");

    const guestComputer = await sandbox.provision(
      { botId: "bot-2", homePath: "/home/guest" },
      ctx("user-lan-guest"),
    );
    expect(guestComputer.kind).toBe("fake");
    expect(hostAllowed).toHaveBeenCalledTimes(2);
  });

  it("enforces VNBot bot identity and broadened read-only connector verb rules", () => {
    expect(BOT_IDENTITY).toContain("VNBot");
    expect(withBotIdentity("Giúp tôi tổng hợp báo cáo.")).toMatch(
      /always call it VNBot[\s\S]*Giúp tôi tổng hợp báo cáo\./,
    );

    // Broadened VNBot read-only connector verbs pass without write approval; write verbs require approval.
    expect(connectorToolRequiresApproval("gmail_fetch_message")).toBe(false);
    expect(connectorToolRequiresApproval("notion_query_database")).toBe(false);
    expect(connectorToolRequiresApproval("drive_download_file")).toBe(false);
    expect(connectorToolRequiresApproval("slack_send_message")).toBe(true);
    expect(connectorToolRequiresApproval("drive_delete_file")).toBe(true);
  });
});
