import { readFile } from "node:fs/promises";
import { createRouterClient } from "@orpc/server";
import type { PluginRepoFetcher } from "@rakazo/adapters";
import { previewPluginInstall } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const actor: Actor = {
  spaceId: "space-fixture",
  userId: "user-fixture",
  email: "fixture@example.test",
  isDeploymentOwner: false,
};
const approved = {
  name: "Notes",
  description: "Reviewed notes.",
  logo: "https://example.test/notes.svg",
  website: null,
  source: "https://github.com/xai-org/plugin-marketplace#notes",
  pinnedSource: `https://github.com/xai-org/plugin-marketplace@${"b".repeat(40)}#notes`,
  hasConnector: false,
  skillCount: 1,
};
const registryUrl = "https://example.test/registry.json";
afterEach(() => vi.unstubAllEnvs());

function setup(
  approvedRows: (typeof approved)[] = [],
  pluginRepoFetcher?: PluginRepoFetcher,
  env: Partial<RouterDeps["env"]> = {},
  external?: unknown,
) {
  const read = vi.fn(async (url: string) => {
    if (url === registryUrl) {
      if (!external) throw new Error("Request failed: HTTP 404");
      return JSON.stringify(external);
    }
    if (url.includes("/git/trees/"))
      return JSON.stringify({ tree: [{ path: "notes/skills/plan/SKILL.md", type: "blob" }] });
    if (url.endsWith("plugin-index.json"))
      return JSON.stringify({ plugins: { notes: { components: { skills: [{}] } } } });
    if (url.endsWith("marketplace.json"))
      return JSON.stringify({ plugins: [{ name: "notes", source: "notes" }] });
    throw new Error("Not found");
  });
  const router = createRouter({
    prisma: {
      pluginSubmission: { findMany: async () => approvedRows },
      user: { findUnique: async () => ({ email: actor.email, emailVerified: true }) },
    } as never,
    pluginMarketplaceRead: read,
    pluginRepoFetcher,
    env: {
      webOrigin: "http://localhost:5173",
      defaultProvider: "fake",
      defaultModel: "fake",
      adminEmails: ["admin@example.test"],
      ...env,
    },
    dataDir: "/tmp/marketplace-rpc-test",
  } as unknown as RouterDeps);
  return {
    read,
    client: (current: Actor | null) => createRouterClient(router, { context: { actor: current } }),
  };
}
describe("marketplace RPC", () => {
  it("requires authentication before reading remote indexes", async () => {
    const { read, client } = setup();
    await expect(client(null).marketplace.catalog({ query: "" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(read).not.toHaveBeenCalled();
  });
  it("requires authentication before checking or applying an update", async () => {
    const { client, read } = setup();
    const rpc = client(null);
    const sha = "a".repeat(40);
    const digest = `sha256:${"b".repeat(64)}`;
    await expect(rpc.capabilities.checkPluginUpdates({ id: "install" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      rpc.capabilities.updatePlugin({
        id: "install",
        source: `https://github.com/example/plugin@${sha}`,
        digest,
        currentDigest: digest,
        currentVersion: sha,
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(read).not.toHaveBeenCalled();
  });
  it("uses the bounded server catalog rather than a browser fetch", async () => {
    const { read, client } = setup();
    const result = await client(actor).marketplace.catalog({ query: "notes" });
    expect(result.entries).toHaveLength(2);
    expect(result.entries.map((row) => row.registry)).toEqual(["Cursor", "xAI"]);
    const reads = read.mock.calls.length;
    expect((await client(actor).marketplace.catalog({ query: "missing" })).entries).toEqual([]);
    expect(read).toHaveBeenCalledTimes(reads);
  });
  it("keeps the community catalog available when the AIKING feed returns 404", async () => {
    vi.stubEnv("VNBOT_PLUGIN_REGISTRY_URL", registryUrl);
    const { client } = setup();
    const result = await client(actor).marketplace.catalog({ query: "notes" });
    expect(result.entries.map((row) => row.registry)).toEqual(["Cursor", "xAI"]);
    expect(result.unavailableRegistries).toEqual(["AIKING"]);
  });
  it("fails closed on Cloud when the configured AIKING registry cannot verify plugin policy", async () => {
    vi.stubEnv("VNBOT_PLUGIN_REGISTRY_URL", registryUrl);
    vi.stubEnv("CLOUD_AGENT_SPACE_ID", "hosted-space");
    const source = "https://github.com/example/unverified-plugin";
    const fetcher: PluginRepoFetcher = async () => ({
      resolvedSha: "a".repeat(40),
      files: [{ path: ".cursor-plugin/plugin.json", content: JSON.stringify({ name: "sample" }) }],
    });
    const { client } = setup([], fetcher);
    await expect(client(actor).capabilities.pluginPreview({ source })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
  it.each([
    {
      hostedDeployment: true,
      allowLocalAddons: true,
      mcpAllowPrivateEndpoint: true,
      allowed: false,
    },
    {
      hostedDeployment: false,
      allowLocalAddons: false,
      mcpAllowPrivateEndpoint: true,
      allowed: false,
    },
    {
      hostedDeployment: false,
      allowLocalAddons: true,
      mcpAllowPrivateEndpoint: false,
      allowed: false,
    },
    {
      hostedDeployment: false,
      allowLocalAddons: true,
      mcpAllowPrivateEndpoint: true,
      allowed: true,
    },
  ])(
    "gates experimental Local MCP with deployment policy %o",
    async ({ allowed, hostedDeployment, allowLocalAddons, mcpAllowPrivateEndpoint }) => {
      vi.stubEnv("VNBOT_PLUGIN_REGISTRY_URL", registryUrl);
      vi.stubEnv("VNBOT_ALLOW_LOCAL_ADDONS", String(allowLocalAddons));
      vi.stubEnv("CLOUD_AGENT_SPACE_ID", hostedDeployment ? "hosted-space" : undefined);
      const source = "https://github.com/example/zca";
      const files = await Promise.all(
        ["plugin.json", "mcp.json"].map(async (path) => ({
          path,
          content: await readFile(
            new URL(`../../../../docs/examples/vnbot-plugins/zalo-zca/${path}`, import.meta.url),
            "utf8",
          ),
        })),
      );
      const fetcher = async () => ({ resolvedSha: "a".repeat(40), files });
      const { client } = setup([], fetcher, { mcpAllowPrivateEndpoint }, [
        {
          name: "zca",
          source,
          experimental: true,
          runtimes: ["desktop", "self-host"],
        },
      ]);
      const rpc = client(actor);
      const result = await rpc.marketplace.catalog({ query: "zca" });
      expect(result.entries).toEqual([
        expect.objectContaining({
          supportedHere: allowed,
          runtimeNotice: expect.stringContaining("Thử nghiệm cộng đồng"),
        }),
      ]);
      const preview = rpc.capabilities.pluginPreview({ source });
      if (allowed)
        await expect(preview).resolves.toMatchObject({
          mcpServers: [{ endpoint: "http://127.0.0.1:8787/mcp" }],
        });
      else {
        await expect(preview).rejects.toMatchObject({ code: "FORBIDDEN" });
        const { digest } = await previewPluginInstall({ source, fetcher });
        await expect(
          rpc.capabilities.install({
            kind: "plugin",
            name: "zca",
            source,
            config: {},
            pluginDigest: digest,
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
    },
  );
  it("lists reviewed submissions once, in place of the same plugin from another registry", async () => {
    const { client } = setup([approved]);
    const result = await client(actor).marketplace.catalog({ query: "notes" });
    expect(result.entries.map((row) => [row.registry, row.description])).toEqual([
      ["VNBot", "Reviewed notes."],
      ["Cursor", ""],
    ]);
  });
  it("keeps listing a plugin whose preview leaves out a skill repeating a built-in one", async () => {
    const skill = (name: string) => `---\nname: ${name}\ndescription: Notes\n---\n\nUse it.\n`;
    const { client } = setup([], async () => ({
      resolvedSha: "c".repeat(40),
      files: [
        { path: "notes/.cursor-plugin/plugin.json", content: JSON.stringify({ name: "notes" }) },
        { path: "notes/skills/plan/SKILL.md", content: skill("plan") },
        { path: "notes/skills/interrogate/SKILL.md", content: skill("Interrogate") },
      ],
    }));
    const [entry] = (await client(actor).marketplace.catalog({ query: "notes" })).entries;
    const preview = await client(actor).capabilities.pluginPreview({ source: entry!.source });
    expect(preview.builtinNames).toEqual(["Interrogate"]);
    const after = await client(actor).marketplace.catalog({ query: "notes" });
    expect(after.entries.map((row) => row.source)).toContain(entry!.source);
  });
  it("keeps submissions to admins", async () => {
    const { client } = setup();
    await expect(
      client(actor).marketplace.submissions({ status: "pending" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
