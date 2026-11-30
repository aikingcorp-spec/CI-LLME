import { readFileSync } from "node:fs";
import { createRouterClient } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import {
  createSpaceForMember,
  GUEST_ROLE,
  IsolationError,
  listRemoteHosts,
  recordRemoteHostMember,
  remoteLogicalHost,
  SpaceNotFoundError,
} from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { localRemoteOrigin } from "./remote-access-env.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";
import { withModelRoles } from "./router-test-support.js";
import { meDto } from "./routes/shared.js";
import { spaceInviteUrl } from "./space-invite-url.js";

const OWNER: Actor = {
  spaceId: "space-owner",
  userId: "user-owner",
  email: "minh.anh@example.test",
  isDeploymentOwner: false,
};

const INVITED_MEMBER: Actor = {
  spaceId: "space-owner",
  userId: "user-guest",
  email: "quoc.bao@example.test",
  isDeploymentOwner: false,
};

const STRANGER: Actor = {
  spaceId: "space-stranger",
  userId: "user-stranger",
  email: "khach.la@example.test",
  isDeploymentOwner: false,
};

type HostRow = {
  deviceId: string;
  accountId: string;
  shortCode: string | null;
  remoteEnabled: boolean;
  heartbeatAt: Date | null;
  providerError: boolean;
  providerObjectId: string | null;
  logicalHost: string;
};

type HostMemberRow = {
  deviceId: string;
  accountId: string;
  invitedBy: string;
  createdAt: Date;
};

function createInMemoryRemotePrisma(seed?: {
  hosts?: HostRow[];
  members?: HostMemberRow[];
  orgMembers?: { userId: string; role: string }[];
  spaceMembers?: { spaceId: string; userId: string }[];
}) {
  const hosts = [...(seed?.hosts ?? [])];
  const members = [...(seed?.members ?? [])];
  const orgMembers = [...(seed?.orgMembers ?? [])];
  const spaceMembers = [...(seed?.spaceMembers ?? [])];

  return {
    remoteHost: {
      findUnique: vi.fn(async ({ where }: { where: { deviceId?: string; shortCode?: string } }) => {
        if (where.deviceId) return hosts.find((row) => row.deviceId === where.deviceId) ?? null;
        if (where.shortCode) return hosts.find((row) => row.shortCode === where.shortCode) ?? null;
        return null;
      }),
      findMany: vi.fn(async (args?: { where?: { accountId?: string } }) => {
        const accountId = args?.where?.accountId;
        return accountId ? hosts.filter((row) => row.accountId === accountId) : [...hosts];
      }),
      update: vi.fn(
        async ({ where, data }: { where: { deviceId: string }; data: Partial<HostRow> }) => {
          const row = hosts.find((item) => item.deviceId === where.deviceId);
          if (!row) throw new Error("host not found");
          Object.assign(row, data);
          return row;
        },
      ),
    },
    remoteHostMember: {
      upsert: vi.fn(
        async ({
          where,
          create,
        }: {
          where: { deviceId_accountId: { deviceId: string; accountId: string } };
          create: { deviceId: string; accountId: string; invitedBy: string };
        }) => {
          const existing = members.find(
            (row) =>
              row.deviceId === where.deviceId_accountId.deviceId &&
              row.accountId === where.deviceId_accountId.accountId,
          );
          if (existing) return existing;
          const created: HostMemberRow = { ...create, createdAt: new Date() };
          members.push(created);
          return created;
        },
      ),
      findMany: vi.fn(async ({ where }: { where: { accountId: string } }) =>
        members
          .filter((row) => row.accountId === where.accountId)
          .flatMap((row) => {
            const host = hosts.find((item) => item.deviceId === row.deviceId);
            return host ? [{ ...row, host }] : [];
          }),
      ),
      deleteMany: vi.fn(async ({ where }: { where: { deviceId: string; accountId: string } }) => {
        let count = 0;
        for (let index = members.length - 1; index >= 0; index -= 1) {
          const row = members[index];
          if (row && row.deviceId === where.deviceId && row.accountId === where.accountId) {
            members.splice(index, 1);
            count += 1;
          }
        }
        return { count };
      }),
    },
    member: {
      findMany: vi.fn(async ({ where }: { where: { userId: string } }) =>
        orgMembers.filter((row) => row.userId === where.userId),
      ),
    },
    spaceMember: {
      findFirst: vi.fn(async ({ where }: { where: { spaceId: string; userId: string } }) => {
        const found = spaceMembers.find(
          (row) => row.spaceId === where.spaceId && row.userId === where.userId,
        );
        return found ? { id: `${found.spaceId}:${found.userId}` } : null;
      }),
    },
  };
}

function makePortalRouter(input: {
  prisma: ReturnType<typeof createInMemoryRemotePrisma>;
  localDeviceId?: string;
  accountEdition?: (accountId: string) => Promise<"free" | "team">;
}) {
  const router = createRouter({
    prisma: input.prisma as never,
    localDeviceId: input.localDeviceId,
    accountEdition: input.accountEdition,
    env: {
      webOrigin: "https://app.vnbot.run",
      defaultProvider: "fake",
      defaultModel: "fake",
      adminEmails: [],
    },
    dataDir: "/tmp/vnbot-remote-scenarios",
  } as unknown as RouterDeps);
  return (actor: Actor) => createRouterClient(router, { context: { actor } });
}

describe("VNBot 0.5.1 Team portal, guest boundaries, remote URLs, and brand defaults", () => {
  it("shows a Team owner's machine to an invited member on the portal, but never to an uninvited user or another Space", async () => {
    const now = new Date();
    const deviceId = "device-team-hn-01";
    const prisma = createInMemoryRemotePrisma({
      hosts: [
        {
          deviceId,
          accountId: OWNER.userId,
          shortCode: "hanoi001",
          remoteEnabled: true,
          heartbeatAt: now,
          providerError: false,
          providerObjectId: null,
          logicalHost: remoteLogicalHost(deviceId),
        },
      ],
      spaceMembers: [
        { spaceId: "space-owner", userId: OWNER.userId },
        { spaceId: "space-owner", userId: INVITED_MEMBER.userId },
        { spaceId: "space-private-boss", userId: OWNER.userId },
      ],
    });

    const recorded = await recordRemoteHostMember(prisma as never, {
      deviceId,
      accountId: INVITED_MEMBER.userId,
      invitedBy: OWNER.userId,
    });
    expect(recorded).toBe(true);

    // Owner cannot be double-recorded as a guest member on their own machine.
    expect(
      await recordRemoteHostMember(prisma as never, {
        deviceId,
        accountId: OWNER.userId,
        invitedBy: OWNER.userId,
      }),
    ).toBe(false);

    const client = makePortalRouter({
      prisma,
      accountEdition: async (accountId) => (accountId === OWNER.userId ? "team" : "free"),
    });

    const invitedPortal = await client(INVITED_MEMBER).remoteHosts.list();
    expect(invitedPortal.devices).toHaveLength(1);
    expect(invitedPortal.devices[0]).toMatchObject({
      deviceId,
      shortCode: "hanoi001",
      invited: true,
      state: "ready",
    });

    // Uninvited user sees zero machines on the portal.
    const strangerPortal = await client(STRANGER).remoteHosts.list();
    expect(strangerPortal.devices).toEqual([]);

    // Invited member cannot cross into the owner's private Space.
    await expect(
      client(INVITED_MEMBER).spaces.rename({
        spaceId: "space-private-boss",
        name: "Không gian riêng",
      }),
    ).rejects.toThrow(SpaceNotFoundError);
  });

  it("hides owned machines for Free edition users on the portal while Team edition exposes them", async () => {
    const now = new Date();
    const deviceId = "device-free-win-01";
    const prisma = createInMemoryRemotePrisma({
      hosts: [
        {
          deviceId,
          accountId: OWNER.userId,
          shortCode: "winfree1",
          remoteEnabled: true,
          heartbeatAt: now,
          providerError: false,
          providerObjectId: null,
          logicalHost: remoteLogicalHost(deviceId),
        },
      ],
    });

    const freeClient = makePortalRouter({
      prisma,
      accountEdition: async () => "free",
    });
    const freePortal = await freeClient(OWNER).remoteHosts.list();
    expect(freePortal.edition).toBe("free");
    expect(freePortal.devices).toEqual([]);

    const teamClient = makePortalRouter({
      prisma,
      accountEdition: async () => "team",
    });
    const teamPortal = await teamClient(OWNER).remoteHosts.list();
    expect(teamPortal.edition).toBe("team");
    expect(teamPortal.devices).toHaveLength(1);
    expect(teamPortal.devices[0]?.deviceId).toBe(deviceId);
  });

  it("refuses guest attempts to register, toggle remote access, or create Spaces on the owner's Team host", async () => {
    const deviceId = "device-team-host-02";
    const prisma = createInMemoryRemotePrisma({
      hosts: [
        {
          deviceId,
          accountId: OWNER.userId,
          shortCode: "team0002",
          remoteEnabled: true,
          heartbeatAt: new Date(),
          providerError: false,
          providerObjectId: null,
          logicalHost: remoteLogicalHost(deviceId),
        },
      ],
      orgMembers: [
        { userId: OWNER.userId, role: "owner" },
        { userId: INVITED_MEMBER.userId, role: GUEST_ROLE },
      ],
    });

    const hostClient = makePortalRouter({ prisma, localDeviceId: deviceId });

    const reg = await hostClient(INVITED_MEMBER).remoteHosts.register({ deviceId });
    expect(reg.kind).toBe("conflict");
    expect(reg.changed).toBe(false);

    const toggled = await hostClient(INVITED_MEMBER).remoteHosts.set({
      deviceId,
      enabled: false,
      confirmed: true,
    });
    expect(toggled.kind).toBe("conflict");
    expect(toggled.changed).toBe(false);

    // Guest cannot create a sibling Space inside the owner's organization.
    const spacePrisma = {
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          spaceMember: {
            findUnique: async () => ({
              organizationId: "org-owner",
              member: { role: GUEST_ROLE },
            }),
          },
          member: {
            findMany: async () => [{ organizationId: "org-owner", role: GUEST_ROLE }],
            findFirst: async () => null,
            findUnique: async () => ({ role: GUEST_ROLE }),
          },
          space: {
            findUnique: async () => ({ organizationId: "org-owner" }),
          },
        }),
    };
    await expect(
      createSpaceForMember(spacePrisma as never, {
        currentSpaceId: "space-owner",
        userId: INVITED_MEMBER.userId,
        name: "Phòng kế toán",
      }),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("denies host computer choice, machine ownership, Space creation, and stdio MCP to a guest in meDto", async () => {
    const buildDeps = (actor: Actor) => {
      const isOwner = actor.userId === OWNER.userId;
      const prisma = {
        user: {
          findUniqueOrThrow: vi.fn(async () => ({
            email: actor.email,
            name: isOwner ? "Nguyễn Minh Anh" : "Trần Quốc Bảo",
            timezone: "Asia/Ho_Chi_Minh",
            locale: "vi",
            botAvatarSet: null,
            labs: [],
            signupSurvey: null,
          })),
          findFirst: vi.fn(async () => ({ id: OWNER.userId })),
          findUnique: vi.fn(async () => ({ email: actor.email, emailVerified: true })),
        },
        member: {
          findMany: vi.fn(async () => [{ role: isOwner ? "owner" : GUEST_ROLE }]),
          findUnique: vi.fn(async () => ({ role: isOwner ? "owner" : GUEST_ROLE })),
        },
        space: {
          findUnique: vi.fn(async () => ({ organizationId: "org-owner" })),
        },
        spaceMember: {
          findFirst: vi.fn(async () => ({ userId: OWNER.userId })),
        },
        spaceSettingOverride: {
          findUnique: vi.fn(async () => null),
        },
        deploymentSettings: {
          findUnique: vi.fn(async () => ({
            id: "default",
            computerHost: "this-mac",
            sandboxProvider: null,
            defaultModelProvider: null,
            defaultModelId: null,
          })),
        },
        modelCredential: { findMany: vi.fn(async () => []) },
        modelSetting: { findUnique: vi.fn(async () => null) },
      };
      withModelRoles(prisma as never);
      return {
        prisma,
        secrets: {
          load: vi.fn(async () => null),
        },
        env: {
          webOrigin: "http://127.0.0.1:4173",
          defaultProvider: "openai",
          defaultModel: "gpt-5.4",
          sandboxProvider: "none",
          nativeHostBridge: true,
          desktopHostChoiceEnabled: true,
          computerSettingsEnabled: true,
          mcpStdioEnabled: true,
          mcpStdioAllowedCommands: ["node", "npx"],
          adminEmails: [],
        },
      } as unknown as RouterDeps;
    };

    const ownerMe = await meDto(buildDeps(OWNER), OWNER);
    expect(ownerMe.isMachineOwner).toBe(true);
    expect(ownerMe.canCreateSpace).toBe(true);
    expect(ownerMe.canChooseHostComputer).toBe(true);
    expect(ownerMe.sandboxProvider).toBe("desktop");
    expect(ownerMe.mcpStdioEnabled).toBe(true);
    expect(ownerMe.botAvatarSet).toBe("organic");

    const guestMe = await meDto(buildDeps(INVITED_MEMBER), INVITED_MEMBER);
    expect(guestMe.isMachineOwner).toBe(false);
    expect(guestMe.canCreateSpace).toBe(false);
    expect(guestMe.canChooseHostComputer).toBe(false);
    expect(guestMe.sandboxProvider).toBe("none");
    expect(guestMe.mcpStdioEnabled).toBe(false);
  });

  it("derives remote host URLs on the vnbot.run suffix and pins native Space invite links to https://app.vnbot.run", () => {
    const origin = localRemoteOrigin("device-team-hn-01", undefined, "https://app.vnbot.run");
    expect(origin).toMatch(/^https:\/\/h[0-9a-f]{32}\.vnbot\.run$/);

    // A spoofed or non-production issuer does not implicitly mint a vnbot.run host.
    expect(
      localRemoteOrigin("device-team-hn-01", undefined, "https://evil.example.test"),
    ).toBeUndefined();
    expect(localRemoteOrigin("device-team-hn-01", undefined, undefined)).toBeUndefined();

    const inviteHref = spaceInviteUrl("inv-token-123", {
      webOrigin: "http://127.0.0.1:4173",
      deviceId: "device-team-hn-01",
      shortCode: "hanoi001",
      portalOrigin: "https://app.vnbot.run",
    });
    expect(inviteHref).toBe(
      "https://app.vnbot.run/remote-join#device=hanoi001&invite=inv-token-123",
    );

    // Insecure http portal origin is rejected.
    expect(() =>
      spaceInviteUrl("inv-token-123", {
        webOrigin: "http://127.0.0.1:4173",
        deviceId: "device-team-hn-01",
        portalOrigin: "http://app.vnbot.run",
      }),
    ).toThrow("Remote invitation portal is invalid");
  });

  it("keeps VNB as the default Board ticketPrefix in the Prisma schema and VNBot as the reviewed plugin registry", async () => {
    const schema = readFileSync(
      new URL("../../../packages/db/prisma/schema.prisma", import.meta.url),
      "utf8",
    );
    expect(schema).toContain('ticketPrefix String   @default("VNB")');
    expect(schema).not.toContain('ticketPrefix String   @default("RAK")');

    const prisma = createInMemoryRemotePrisma();
    const router = createRouter({
      prisma: {
        ...prisma,
        pluginSubmission: {
          findMany: async () => [
            {
              name: "Kế toán",
              description: "Bộ công cụ kế toán VNBot.",
              logo: null,
              website: null,
              source: "https://github.com/example/vnbot-plugins#ketoan",
              pinnedSource: `https://github.com/example/vnbot-plugins@${"a".repeat(40)}#ketoan`,
              hasConnector: false,
              skillCount: 1,
            },
          ],
        },
        user: { findUnique: async () => ({ email: OWNER.email, emailVerified: true }) },
      } as never,
      pluginMarketplaceRead: async () => JSON.stringify({ plugins: [] }),
      env: {
        webOrigin: "https://app.vnbot.run",
        defaultProvider: "fake",
        defaultModel: "fake",
        adminEmails: [],
      },
      dataDir: "/tmp/vnbot-marketplace-check",
    } as unknown as RouterDeps);

    const client = createRouterClient(router, { context: { actor: OWNER } });
    const catalog = await client.marketplace.catalog({ query: "" });
    expect(catalog.entries).toHaveLength(1);
    expect(catalog.entries[0]?.registry).toBe("VNBot");

    // Sanity check: listRemoteHosts handles empty memberships without crashing.
    const empty = await listRemoteHosts(
      prisma as never,
      {
        provision: async () => ({ objectId: "unused" }),
        release: async () => undefined,
      },
      { accountId: STRANGER.userId, now: new Date() },
    );
    expect(empty.devices).toEqual([]);
  });
});
