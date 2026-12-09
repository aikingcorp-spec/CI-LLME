import { LOCAL_COMPUTER_HOST_PATH, LOCAL_SETTINGS_TOKEN_HEADER } from "@rakazo/contracts";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { mountLocalComputerHost, validLocalSettingsToken } from "./local-settings.js";

const token = "ab".repeat(32);
function fixture(sandboxProvider = "docker", nativeHostBridge = false) {
  const upsert = vi.fn(async () => ({}));
  const updateMany = vi.fn(async () => ({ count: 0 }));
  const app = new Hono();
  mountLocalComputerHost(app, {
    token,
    sandboxProvider,
    nativeHostBridge,
    prisma: {
      deploymentSettings: { upsert, updateMany },
      user: { findFirst: async () => null },
      $transaction: (work: (tx: unknown) => unknown) =>
        work({ deploymentSettings: { findUnique: async () => null, upsert } }),
    } as never,
  });
  const request = (body = "{}", supplied: string | null = token) =>
    app.request(LOCAL_COMPUTER_HOST_PATH, {
      method: "POST",
      headers: {
        ...(supplied === null ? {} : { [LOCAL_SETTINGS_TOKEN_HEADER]: supplied }),
        cookie: "session=fake",
      },
      body,
    });
  return { app, request, upsert, updateMany };
}

describe("native computer host capability", () => {
  it("refuses session cookies without the private native token", async () => {
    const f = fixture();
    for (const supplied of [null, "", "cd".repeat(32), `${token}x`]) {
      expect((await f.request('{"computerHost":"this-mac"}', supplied)).status).toBe(401);
    }
    expect(f.upsert).not.toHaveBeenCalled();
    expect(validLocalSettingsToken(undefined, token)).toBe(false);
    expect(validLocalSettingsToken(token, token)).toBe(true);
  });
  it("does not grant account settings or server administration even with the native token", async () => {
    const f = fixture();
    for (const procedure of [
      "me",
      "models/list",
      "models/connect",
      "deployment/update",
      "integrationSetup/save",
      "security/events",
      "updater/apply",
    ]) {
      expect(
        (
          await f.app.request(`/api/desktop-settings/rpc/${procedure}`, {
            method: "POST",
            headers: { [LOCAL_SETTINGS_TOKEN_HEADER]: token },
            body: "{}",
          })
        ).status,
      ).toBe(403);
    }
    expect(f.upsert).not.toHaveBeenCalled();
  });
  it("saves only a bounded host choice on an app-managed local instance", async () => {
    const f = fixture();
    expect((await f.request('{"computerHost":"this-mac"}')).status).toBe(200);
    expect(f.upsert).toHaveBeenCalledWith({
      where: { id: "default" },
      create: { id: "default", computerHost: "this-mac" },
      update: { computerHost: "this-mac" },
    });
    for (const body of ["null", "{", '{"computerHost":"remote"}'])
      expect((await f.request(body)).status).toBe(400);
    expect((await f.request("x".repeat(1025))).status).toBe(413);
    expect((await fixture("e2b").request('{"computerHost":"this-mac"}')).status).toBe(403);
    expect((await fixture("local-vm").request('{"computerHost":"this-mac"}')).status).toBe(200);
    expect(f.upsert).toHaveBeenCalledTimes(1);
  });

  it("saves a host choice for native none only when the managed bridge is configured", async () => {
    const open = fixture("none", true);
    expect((await open.request('{"computerHost":"this-mac"}')).status).toBe(200);
    expect(open.upsert).toHaveBeenCalledTimes(1);
    expect((await fixture("none", false).request('{"computerHost":"this-mac"}')).status).toBe(403);
    expect((await fixture("e2b", true).request('{"computerHost":"this-mac"}')).status).toBe(403);
    expect(open.upsert).toHaveBeenCalledTimes(1);
  });

  it("clears a saved host choice only under a provider that cannot offer it", async () => {
    const unsupported = fixture("e2b");
    await vi.waitFor(() =>
      expect(unsupported.updateMany).toHaveBeenCalledWith({
        where: { computerHost: "this-mac" },
        data: { computerHost: null },
      }),
    );
    expect(fixture("docker").updateMany).not.toHaveBeenCalled();
    expect(fixture("none", true).updateMany).not.toHaveBeenCalled();
  });

  it("blocks switching machine mode while a live booting claim is active", async () => {
    const upsert = vi.fn(async () => ({}));
    const computerUpdate = vi.fn(async () => ({}));
    const app = new Hono();
    mountLocalComputerHost(app, {
      token,
      sandboxProvider: "docker",
      nativeHostBridge: true,
      prisma: {
        deploymentSettings: { upsert, updateMany: vi.fn(async () => ({ count: 0 })) },
        user: { findFirst: async () => ({ id: "owner-1" }) },
        $transaction: (work: (tx: unknown) => unknown) =>
          work({
            deploymentSettings: {
              findUnique: async () => ({ computerHost: "docker" }),
              upsert,
            },
            computer: {
              findMany: async () => [
                {
                  id: "comp-1",
                  scopeKey: "space:s1",
                  scope: "space",
                  spaceId: "s1",
                  kind: "docker",
                  state: "booting",
                  updatedAt: new Date(Date.now() - 30_000),
                  maintenanceId: null,
                  controlLeaseExpiresAt: null,
                  executionLeases: [],
                },
              ],
              update: computerUpdate,
            },
          }),
      } as never,
    });
    const res = await app.request(LOCAL_COMPUTER_HOST_PATH, {
      method: "POST",
      headers: { [LOCAL_SETTINGS_TOKEN_HEADER]: token },
      body: '{"computerHost":"this-mac"}',
    });
    expect(res.status).toBe(409);
    expect(upsert).not.toHaveBeenCalled();
    expect(computerUpdate).not.toHaveBeenCalled();
  });

  it("reclaims an abandoned stale booting row without live leases when switching machine mode", async () => {
    const upsert = vi.fn(async () => ({}));
    const computerUpdate = vi.fn(async () => ({ id: "comp-1" }));
    const computerCreate = vi.fn(async () => ({ id: "comp-2" }));
    const botUpdateMany = vi.fn(async () => ({ count: 1 }));
    const app = new Hono();
    mountLocalComputerHost(app, {
      token,
      sandboxProvider: "docker",
      nativeHostBridge: true,
      prisma: {
        deploymentSettings: { upsert, updateMany: vi.fn(async () => ({ count: 0 })) },
        user: { findFirst: async () => ({ id: "owner-1" }) },
        $transaction: (work: (tx: unknown) => unknown) =>
          work({
            deploymentSettings: {
              findUnique: async () => ({ computerHost: "docker" }),
              upsert,
            },
            computer: {
              findMany: async () => [
                {
                  id: "comp-1",
                  scopeKey: "space:s1",
                  scope: "space",
                  spaceId: "s1",
                  kind: "docker",
                  state: "booting",
                  updatedAt: new Date(Date.now() - 10 * 60_000),
                  maintenanceId: null,
                  controlLeaseExpiresAt: null,
                  executionLeases: [],
                },
              ],
              findUnique: async () => null,
              update: computerUpdate,
              create: computerCreate,
            },
            bot: { updateMany: botUpdateMany },
          }),
      } as never,
    });
    const res = await app.request(LOCAL_COMPUTER_HOST_PATH, {
      method: "POST",
      headers: { [LOCAL_SETTINGS_TOKEN_HEADER]: token },
      body: '{"computerHost":"this-mac"}',
    });
    expect(res.status).toBe(200);
    expect(computerUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "comp-1" },
        data: expect.objectContaining({
          scopeKey: "inactive:docker:space:s1",
          state: "stopped",
        }),
      }),
    );
    expect(botUpdateMany).toHaveBeenCalledWith({
      where: { computerId: "comp-1" },
      data: { computerId: "comp-2" },
    });
  });
});
