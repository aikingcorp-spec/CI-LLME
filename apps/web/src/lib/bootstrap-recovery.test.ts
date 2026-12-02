import { afterEach, describe, expect, it, vi } from "vitest";

const notify = vi.hoisted(() => vi.fn());
vi.mock("./auth/auth", () => ({ authClient: { $store: { notify } } }));
vi.mock("@rakazo/i18n/identity-display", () => ({
  identityLabels: () => ({ bot: "Bot", group: "Group", space: "Space" }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  notify.mockClear();
});

describe("bootstrap stale-space inline recovery", () => {
  it("clears a removed space from storage and retries bootstrap inline without reloading", async () => {
    const items = new Map([["rakazo:space-id", "removed-home"]]);
    const reload = vi.fn();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
      location: { origin: "http://app.example", pathname: "/app", reload },
      performance: { mark: vi.fn() },
    });

    const bootstrapPayload = {
      me: {
        id: "user-1",
        spaceId: "personal-home",
        email: "invitee@example.test",
        name: "Invitee",
        locale: "vi",
        labs: [],
      },
      spaces: [{ id: "personal-home", name: "Personal" }],
      bots: [],
      groups: [],
    };

    const bootstrapSpaceHeaders: Array<string | null> = [];
    const fetch = vi.fn(async (request: Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (request.url.includes("/rpc/organizations/list")) {
        expect(headers.has("x-rakazo-space-id")).toBe(false);
        return Response.json({
          json: {
            activeOrganizationId: "personal",
            organizations: [
              {
                id: "personal",
                name: "Personal",
                defaultSpaceId: "personal-home",
                spaceIds: ["personal-home"],
                canManage: true,
                role: "owner",
                memberCount: 1,
              },
            ],
          },
        });
      }
      if (request.url.includes("/rpc/bootstrap")) {
        const spaceHeader = headers.get("x-rakazo-space-id");
        bootstrapSpaceHeaders.push(spaceHeader);
        if (spaceHeader === "removed-home") {
          return Response.json({ json: { code: "UNAUTHORIZED", status: 401 } }, { status: 401 });
        }
        return Response.json({ json: bootstrapPayload });
      }
      return Response.json({ json: {} });
    });
    vi.stubGlobal("fetch", fetch);

    const { takeInitialBootstrap } = await import("./bootstrap.js");
    const result = await takeInitialBootstrap();

    expect(result.me.spaceId).toBe("personal-home");
    expect(result.spaces).toEqual([{ id: "personal-home", name: "Personal" }]);
    expect(items.has("rakazo:space-id")).toBe(false);
    expect(bootstrapSpaceHeaders).toEqual(["removed-home", null]);
    expect(reload).not.toHaveBeenCalled();
  }, 15_000);
});
