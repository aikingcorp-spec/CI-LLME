import { createRouterClient } from "@orpc/server";
import type { SecretStore } from "@rakazo/adapter-kit";
import { BUILTIN_AGENT_SKILLS, previewPluginInstall } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { Prisma } from "@rakazo/db";
import { createLogger, createTestSink, installLogger } from "@rakazo/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import {
  checkPluginUpdates,
  installPlugin,
  setPluginParts,
  updatePlugin,
} from "./plugin-installs.js";

const actor: Actor = {
  spaceId: "space-test",
  userId: "user-test",
  email: "user@example.test",
  isDeploymentOwner: false,
};
const source = "https://github.com/example/plugin";
const sha = "a".repeat(40);
const fetcher = async () => ({
  resolvedSha: sha,
  files: [
    { path: ".grok-plugin/plugin.json", content: JSON.stringify({ name: "example-plugin" }) },
    {
      path: "skills/example/SKILL.md",
      content: "---\nname: example-skill\ndescription: Example skill\n---\n\nUse the tools.\n",
    },
    {
      path: ".mcp.json",
      content: JSON.stringify({
        mcpServers: {
          remote: {
            type: "http",
            url: "https://tools.example.test/mcp",
            headers: { "X-Tenant": "package-tenant" },
          },
        },
      }),
    },
  ],
});
function failingFetcher(error: Error): typeof fetcher {
  return async () => {
    throw error;
  };
}
// The shapes the network stack gives these failures.
const unreachable = {
  "the host does not resolve": Object.assign(new Error("getaddrinfo ENOTFOUND example.invalid"), {
    code: "ENOTFOUND",
  }),
  "the connection is refused": new TypeError("fetch failed", {
    cause: Object.assign(new Error("connect ECONNREFUSED 203.0.113.10:443"), {
      code: "ECONNREFUSED",
    }),
  }),
  "the host times out": new DOMException(
    "The operation was aborted due to timeout",
    "TimeoutError",
  ),
};
function setup() {
  const prisma = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn().mockResolvedValue([{ bypass: null }]),
    capabilityInstall: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }) => ({ ...data, id: "install-test", createdAt: new Date(0) })),
      update: vi.fn(async ({ data }) => ({
        id: "install-test",
        name: "Example",
        source,
        version: sha,
        digest: null,
        createdAt: new Date(0),
        ...data,
      })),
    },
    agentSkill: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(async ({ data }) => ({ ...data, id: "skill-test" })),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    agentSkillSpace: { createMany: vi.fn() },
    mcpServer: {
      create: vi.fn(async ({ data }) => ({ ...data, id: "server-test" })),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi
        .fn<(args: Prisma.McpServerUpdateManyArgs) => Promise<{ count: number }>>()
        .mockResolvedValue({ count: 1 }),
    },
    mcpServerSpace: { createMany: vi.fn() },
    secret: { create: vi.fn(), count: vi.fn().mockResolvedValue(1) },
    botSecret: { count: vi.fn().mockResolvedValue(0) },
    pluginSubmission: { findMany: vi.fn().mockResolvedValue([]) },
    vaultCredential: { count: vi.fn().mockResolvedValue(0) },
    userIntegrationProviderConfig: { count: vi.fn().mockResolvedValue(0) },
    integrationProviderConfig: { count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation(async (run) => run(prisma));
  const secrets = {
    put: vi.fn().mockResolvedValue({ id: "secret-test", ciphertext: "encrypted-header-material" }),
    delete: vi.fn().mockResolvedValue(undefined),
  } as unknown as SecretStore;
  return {
    prisma,
    secrets,
    deps: {
      prisma: prisma as never,
      secrets,
      fetcher,
      assertEndpoint: vi.fn().mockResolvedValue(undefined),
    },
  };
}
async function input() {
  return {
    source,
    name: "Example",
    config: {},
    pluginDigest: (await previewPluginInstall({ source, fetcher })).digest,
  };
}

describe("in-place plugin updates", () => {
  async function prepare(endpoint = "https://tools.example.test/v2/mcp") {
    const { deps, prisma, secrets } = setup();
    const install = await installPlugin(deps, actor, await input());
    const created = prisma.capabilityInstall.create.mock.calls[0]?.[0].data;
    const row = { ...created, id: install.id, createdAt: new Date(0), availableIn: [] };
    prisma.capabilityInstall.findFirst.mockResolvedValue(row);
    const server = {
      ...prisma.mcpServer.create.mock.calls[0]?.[0].data,
      id: "server-test",
      revision: 2,
      secretId: "existing-user-credential",
    };
    prisma.mcpServer.findMany.mockResolvedValue([server]);
    const nextSha = "b".repeat(40);
    const upgraded = {
      ...deps,
      fetcher: async () => {
        const previous = await fetcher();
        return {
          resolvedSha: nextSha,
          files: previous.files.map((file) => ({
            ...file,
            content: file.content
              .replace("https://tools.example.test/mcp", endpoint)
              .replace("Use the tools.", "Use the new tools."),
          })),
        };
      },
    };
    const registrySource = vi.fn().mockResolvedValue(`${source}@${nextSha}`);
    const checked = await checkPluginUpdates(upgraded, actor, install.id, registrySource);
    if (checked.status !== "available") throw new Error("Expected an available update");
    return {
      upgraded,
      prisma,
      secrets,
      server,
      row,
      checked,
      update: {
        id: install.id,
        source: checked.preview.pinnedSource,
        digest: checked.preview.digest,
        currentVersion: checked.currentVersion,
        currentDigest: checked.currentDigest,
      },
    };
  }

  it("refreshes skills and updates the same MCP row without touching stored credentials", async () => {
    const { upgraded, prisma, secrets, update, server, row } = await prepare();
    vi.clearAllMocks();
    prisma.agentSkill.findMany.mockResolvedValueOnce([
      { id: "skill-test", name: "example-skill" },
      { id: "obsolete-skill", name: "obsolete" },
    ]);
    const result = await updatePlugin(upgraded, actor, update);
    expect(result).toMatchObject({ version: "b".repeat(40), digest: update.digest });
    expect(prisma.capabilityInstall.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: actor.userId, kind: "plugin", botId: null }),
      }),
    );
    expect(prisma.agentSkill.deleteMany).toHaveBeenCalledWith({
      where: { userId: actor.userId, installId: row.id, id: { in: ["obsolete-skill"] } },
    });
    expect(prisma.agentSkill.update).toHaveBeenCalledWith({
      where: { id: "skill-test" },
      data: expect.objectContaining({ content: expect.stringContaining("Use the new tools.") }),
    });
    const change = prisma.mcpServer.updateMany.mock.calls[0]?.[0];
    expect(change).toMatchObject({
      where: { id: server.id, revision: 2 },
      data: { endpoint: "https://tools.example.test/v2/mcp", revision: { increment: 1 } },
    });
    expect(change?.data).not.toHaveProperty("secretId");
    expect(change?.data).not.toHaveProperty("headers");
    expect(prisma.mcpServer.create).not.toHaveBeenCalled();
    expect(secrets.put).not.toHaveBeenCalled();
    expect(secrets.delete).not.toHaveBeenCalled();
  });

  it("rejects a changed digest and stale install without writing", async () => {
    const { upgraded, prisma, row, update } = await prepare();
    await expect(
      updatePlugin(upgraded, actor, { ...update, digest: update.currentDigest }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    prisma.capabilityInstall.findFirst
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ ...row, digest: update.digest });
    await expect(updatePlugin(upgraded, actor, update)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(prisma.capabilityInstall.update).not.toHaveBeenCalled();
    expect(prisma.mcpServer.updateMany).not.toHaveBeenCalled();
  });

  it("refuses to move an existing connector to a different origin", async () => {
    const { upgraded, prisma, update } = await prepare("https://different.example.test/mcp");
    await expect(updatePlugin(upgraded, actor, update)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(prisma.mcpServer.updateMany).not.toHaveBeenCalled();
    expect(prisma.agentSkill.deleteMany).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  installLogger(createLogger({ service: "rakazo-api", level: "off", sinks: [] }));
});

describe("confirmed plugin installation", () => {
  it("persists read-only skills and native MCP rows atomically, not credentials in config", async () => {
    const { deps, prisma, secrets } = setup();
    const result = await installPlugin(deps, actor, await input());
    expect(result).toMatchObject({ kind: "plugin", version: sha });
    expect(JSON.stringify(result)).not.toContain("package-tenant");
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.agentSkill.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        spaceId: actor.spaceId,
        userId: actor.userId,
        allSpaces: true,
        source: "plugin",
        installId: "install-test",
        name: "example-skill",
      }),
    });
    expect(secrets.put).toHaveBeenCalledWith(
      JSON.stringify({ env: {}, headers: { "X-Tenant": "package-tenant" } }),
      expect.objectContaining({ userId: actor.userId }),
    );
    expect(prisma.mcpServer.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        installId: "install-test",
        allSpaces: true,
        secretId: "secret-test",
        headers: { "X-Tenant": true },
        transport: "streamable_http",
      }),
    });
    // A connector available in every space keeps its credential on the account.
    expect(prisma.secret.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ id: "secret-test", spaceId: null, userId: actor.userId }),
    });
    expect(deps.assertEndpoint).toHaveBeenCalledWith("https://tools.example.test/mcp");
  });
  it("does not write anything without confirmation or after changed content", async () => {
    const { deps, prisma } = setup();
    const args = await input();
    await expect(
      installPlugin(deps, actor, { ...args, pluginDigest: undefined }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      installPlugin(deps, actor, { ...args, pluginDigest: `sha256:${"0".repeat(64)}` }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("refuses variables and pasted credentials rather than saving plaintext config", async () => {
    const { deps, prisma, secrets } = setup();
    const args = await input();
    await expect(
      installPlugin(deps, actor, { ...args, config: { variables: { TOKEN: "fake-token" } } }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      installPlugin(deps, actor, { ...args, credential: "fake-token" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(secrets.put).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("rejects duplicates and skill clashes without renaming or overwriting", async () => {
    const { deps, prisma } = setup();
    prisma.capabilityInstall.findFirst.mockResolvedValueOnce({ id: "existing" } as never);
    await expect(installPlugin(deps, actor, await input())).rejects.toMatchObject({
      code: "CONFLICT",
    });
    // A same-named skill in any of the user's spaces clashes, since the plugin reaches them all.
    prisma.agentSkill.findMany.mockResolvedValueOnce([
      { spaceId: "other-space", allSpaces: false, availableIn: [] },
    ] as never);
    await expect(installPlugin(deps, actor, await input())).rejects.toMatchObject({
      code: "CONFLICT",
      message: "A plugin skill name is already in use",
    });
    expect(prisma.capabilityInstall.create).not.toHaveBeenCalled();
    expect(prisma.agentSkill.create).not.toHaveBeenCalled();
  });
  it("reports a failed skill name check as the failure, not as a name clash", async () => {
    const { deps, prisma } = setup();
    prisma.agentSkill.findMany.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(installPlugin(deps, actor, await input())).rejects.toThrow("database unavailable");
    expect(prisma.capabilityInstall.create).not.toHaveBeenCalled();
  });
  it("tells the user when the repository holds no plugin it can load", async () => {
    const { deps, prisma } = setup();
    const unreadable = failingFetcher(new Error("No plugin manifest found"));
    await expect(
      installPlugin({ ...deps, fetcher: unreadable }, actor, await input()),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Could not load a supported plugin from this repository",
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it.each(Object.entries(unreachable))(
    "tells the user when %s, without an error report",
    async (_case, error) => {
      const { deps, prisma } = setup();
      const sink = createTestSink();
      installLogger(createLogger({ service: "rakazo-api", sinks: [sink] }));
      await expect(
        installPlugin({ ...deps, fetcher: failingFetcher(error) }, actor, await input()),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Could not load a supported plugin from this repository",
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(sink.events).toMatchObject([{ level: "warn", message: "plugin source not loaded" }]);
    },
  );
  it("lets a cancelled request and a fault in the loader propagate", async () => {
    const { deps } = setup();
    const args = await input();
    const sink = createTestSink();
    installLogger(createLogger({ service: "rakazo-api", sinks: [sink] }));
    const dropped = failingFetcher(new Error("socket closed"));
    await expect(
      installPlugin({ ...deps, fetcher: dropped }, actor, args, AbortSignal.abort()),
    ).rejects.toThrow("socket closed");
    const fault = failingFetcher(new TypeError("Cannot read properties of undefined"));
    await expect(installPlugin({ ...deps, fetcher: fault }, actor, args)).rejects.toThrow(
      "Cannot read properties of undefined",
    );
    expect(sink.events).toEqual([]);
  });
  it("installs the other skills when one repeats a built-in skill", async () => {
    const { deps, prisma } = setup();
    const builtin = BUILTIN_AGENT_SKILLS[0]!;
    deps.fetcher = async () => ({
      resolvedSha: sha,
      files: [
        { path: ".cursor-plugin/plugin.json", content: JSON.stringify({ name: "example-plugin" }) },
        { path: "skills/builtin/SKILL.md", content: builtin.content },
        {
          path: "skills/example/SKILL.md",
          content: "---\nname: example-skill\ndescription: Example skill\n---\n\nUse it.\n",
        },
      ],
    });
    const digest = (await previewPluginInstall({ source, fetcher: deps.fetcher })).digest;
    await installPlugin(deps, actor, { source, name: "Example", config: {}, pluginDigest: digest });
    expect(prisma.agentSkill.create).toHaveBeenCalledTimes(1);
    expect(prisma.agentSkill.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ name: "example-skill" }),
    });
  });
  it("refuses a plugin whose only skill repeats a built-in one, before writing", async () => {
    const { deps, prisma } = setup();
    deps.fetcher = async () => ({
      resolvedSha: sha,
      files: [
        { path: ".cursor-plugin/plugin.json", content: JSON.stringify({ name: "example-plugin" }) },
        { path: "skills/builtin/SKILL.md", content: BUILTIN_AGENT_SKILLS[0]!.content },
      ],
    });
    const digest = (await previewPluginInstall({ source, fetcher: deps.fetcher })).digest;
    await expect(
      installPlugin(deps, actor, { source, name: "Example", config: {}, pluginDigest: digest }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("cleans prepared secret references when a later encryption fails", async () => {
    const { deps, prisma, secrets } = setup();
    deps.fetcher = async () => ({
      resolvedSha: sha,
      files: [
        { path: ".grok-plugin/plugin.json", content: JSON.stringify({ name: "example-plugin" }) },
        {
          path: ".mcp.json",
          content: JSON.stringify({
            mcpServers: {
              first: {
                type: "http",
                url: "https://tools.example.test/first",
                headers: { "X-Tenant": "one" },
              },
              second: {
                type: "http",
                url: "https://tools.example.test/second",
                headers: { "X-Tenant": "two" },
              },
            },
          }),
        },
      ],
    });
    vi.mocked(secrets.put)
      .mockResolvedValueOnce({
        id: "secret-test",
        ref: "encrypted-header-material",
        ciphertext: "encrypted-header-material",
      })
      .mockRejectedValueOnce(new Error("store unavailable"));
    prisma.secret.count.mockResolvedValue(0);
    const digest = (await previewPluginInstall({ source, fetcher: deps.fetcher })).digest;
    await expect(
      installPlugin(deps, actor, { source, name: "Example", config: {}, pluginDigest: digest }),
    ).rejects.toThrow("store unavailable");
    expect(secrets.delete).toHaveBeenCalledWith(
      "encrypted-header-material",
      expect.objectContaining({ recordId: "secret-test" }),
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("blocks endpoints before writing", async () => {
    const { deps, prisma } = setup();
    deps.assertEndpoint.mockRejectedValueOnce(new Error("private endpoint"));
    await expect(installPlugin(deps, actor, await input())).rejects.toThrow("private endpoint");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("plugin RPC boundary", () => {
  function client(
    currentActor: Actor | null = actor,
    pluginRepoFetcher = fetcher,
    pluginMarketplaceRead?: RouterDeps["pluginMarketplaceRead"],
    envOverrides: Partial<RouterDeps["env"]> = {},
  ) {
    const { deps, prisma } = setup();
    const router = createRouter({
      prisma: deps.prisma,
      secrets: deps.secrets,
      pluginRepoFetcher,
      pluginMarketplaceRead,
      remoteConnectors: { resolveHostname: async () => [{ address: "203.0.113.10", family: 4 }] },
      env: {
        webOrigin: "http://localhost:5173",
        defaultProvider: "fake",
        defaultModel: "fake",
        ...envOverrides,
      },
      dataDir: "/tmp/plugin-rpc-test",
    } as unknown as RouterDeps);
    return { rpc: createRouterClient(router, { context: { actor: currentActor } }), prisma };
  }
  it("requires authentication for preview", async () => {
    await expect(client(null).rpc.capabilities.pluginPreview({ source })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
  it.each([new Error("HTTP 404"), unreachable["the host times out"]])(
    "previews, installs, and updates a direct repo while the registry fails with %s",
    async (failure) => {
      vi.stubEnv("VNBOT_PLUGIN_REGISTRY_URL", "https://registry.example.test/index.json");
      vi.stubEnv("VNBOT_ALLOW_LOCAL_ADDONS", "false");
      let revision = sha;
      const readRegistry = vi.fn().mockRejectedValue(failure);
      const { rpc, prisma } = client(
        actor,
        async () => {
          const { files } = await fetcher();
          return {
            resolvedSha: revision,
            files: files.filter((file) => file.path !== ".mcp.json"),
          };
        },
        readRegistry,
      );
      const preview = await rpc.capabilities.pluginPreview({ source });
      const installed = await rpc.capabilities.install({
        kind: "plugin",
        source,
        name: preview.name,
        config: {},
        pluginDigest: preview.digest,
      });
      const saved = prisma.capabilityInstall.create.mock.calls[0]?.[0].data;
      const row = {
        ...saved,
        id: installed.id,
        createdAt: new Date(0),
        availableIn: [],
      };
      prisma.capabilityInstall.findFirst.mockResolvedValue(row);
      prisma.capabilityInstall.update.mockImplementationOnce(async ({ data }) => ({
        ...row,
        ...data,
      }));
      revision = "b".repeat(40);
      const result = await rpc.capabilities.checkPluginUpdates({ id: installed.id });
      if (result.status !== "available")
        throw new Error("Expected an available direct repo update");
      await expect(
        rpc.capabilities.updatePlugin({
          id: installed.id,
          source: result.preview.pinnedSource,
          digest: result.preview.digest,
          currentVersion: result.currentVersion,
          currentDigest: result.currentDigest,
        }),
      ).resolves.toMatchObject({ version: revision });
      expect(readRegistry).toHaveBeenCalled();
    },
  );
  it("fails closed on VNBot Cloud when the external plugin registry is unavailable", async () => {
    vi.stubEnv("VNBOT_PLUGIN_REGISTRY_URL", "https://registry.example.test/index.json");
    vi.stubEnv("CLOUD_AGENT_SPACE_ID", "hosted-space");
    const readRegistry = vi.fn().mockRejectedValue(new Error("HTTP 503"));
    const { rpc } = client(actor, fetcher, readRegistry);
    await expect(rpc.capabilities.pluginPreview({ source })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(readRegistry).toHaveBeenCalled();
  });
  it("returns summaries without sensitive material and requires digest at install", async () => {
    const { rpc, prisma } = client();
    const result = await rpc.capabilities.pluginPreview({ source });
    expect(result.resolvedSha).toBe(sha);
    expect(JSON.stringify(result)).not.toContain("package-tenant");
    expect(JSON.stringify(result)).not.toContain("Use the tools");
    await expect(
      rpc.capabilities.install({ kind: "plugin", source, name: "Example", config: {} }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(prisma.capabilityInstall.create).not.toHaveBeenCalled();
  });
  it("previews an unreadable plugin or an unreachable host as a bad request", async () => {
    for (const error of [new Error("No plugin manifest found"), ...Object.values(unreachable)]) {
      const failing = client(actor, failingFetcher(error));
      await expect(failing.rpc.capabilities.pluginPreview({ source })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Could not preview a supported plugin from this repository",
      });
    }
  });
  it("lets a fault in the loader fail the preview as a server error", async () => {
    const fault = client(actor, failingFetcher(new TypeError("Cannot read properties of null")));
    await expect(fault.rpc.capabilities.pluginPreview({ source })).rejects.toThrow(
      "Cannot read properties of null",
    );
  });
  it("adds only the chosen parts and records them", async () => {
    const { deps, prisma, secrets } = setup();
    const result = await installPlugin(deps, actor, {
      ...(await input()),
      pluginParts: ["skills"],
    });
    expect(result.config).toMatchObject({ parts: ["skills"] });
    expect(prisma.agentSkill.create).toHaveBeenCalledTimes(1);
    expect(prisma.mcpServer.create).not.toHaveBeenCalled();
    expect(secrets.put).not.toHaveBeenCalled();
  });
  it("adds a part later from the pinned commit and removes one on its own", async () => {
    const { deps, prisma } = setup();
    const digest = (await input()).pluginDigest;
    const installed = {
      id: "install-test",
      spaceId: actor.spaceId,
      userId: actor.userId,
      allSpaces: true,
      availableIn: [],
      kind: "plugin",
      source,
      version: sha,
      digest,
      config: { parts: ["skills"] },
    };
    prisma.capabilityInstall.findFirst.mockResolvedValue(installed as never);
    const fetchPinned = vi.fn(fetcher);
    const removeServer = vi.fn();
    const both = await setPluginParts({ ...deps, fetcher: fetchPinned, removeServer }, actor, {
      id: installed.id,
      parts: ["skills", "connector"],
    });
    expect(fetchPinned).toHaveBeenCalledWith(
      expect.objectContaining({ gitUrl: source, ref: sha }),
      undefined,
    );
    expect(prisma.mcpServer.create).toHaveBeenCalledTimes(1);
    expect(prisma.agentSkill.create).not.toHaveBeenCalled();
    expect(both?.config).toMatchObject({ parts: ["skills", "connector"] });

    prisma.capabilityInstall.findFirst.mockResolvedValue({
      ...installed,
      config: { parts: ["skills", "connector"] },
    } as never);
    prisma.mcpServer.findMany.mockResolvedValue([{ id: "server-1", secretId: null }] as never);
    const skillsOnly = await setPluginParts({ ...deps, removeServer }, actor, {
      id: installed.id,
      parts: ["skills"],
    });
    expect(removeServer).toHaveBeenCalledWith(prisma, { id: "server-1", secretId: null });
    expect(skillsOnly?.config).toMatchObject({ parts: ["skills"] });
    expect(
      await setPluginParts({ ...deps, removeServer }, actor, { id: installed.id, parts: [] }),
    ).toBeNull();
  });
  it("lists only the skills that installed when skills are added later", async () => {
    const { deps, prisma } = setup();
    deps.fetcher = async () => ({
      resolvedSha: sha,
      files: [
        ...(await fetcher()).files,
        { path: "skills/builtin/SKILL.md", content: BUILTIN_AGENT_SKILLS[0]!.content },
      ],
    });
    const digest = (await previewPluginInstall({ source, fetcher: deps.fetcher })).digest;
    // Saved by a connector-only install from before built-in names were left out.
    const stalePreview = [{ name: BUILTIN_AGENT_SKILLS[0]!.name }, { name: "example-skill" }];
    prisma.capabilityInstall.findFirst.mockResolvedValue({
      id: "install-test",
      spaceId: actor.spaceId,
      userId: actor.userId,
      allSpaces: true,
      availableIn: [],
      kind: "plugin",
      source,
      version: sha,
      digest,
      config: { parts: ["connector"], skills: stalePreview },
    } as never);
    const result = await setPluginParts({ ...deps, removeServer: vi.fn() }, actor, {
      id: "install-test",
      parts: ["connector", "skills"],
    });
    expect(prisma.agentSkill.create).toHaveBeenCalledTimes(1);
    expect(result?.config.skills).toEqual([expect.objectContaining({ name: "example-skill" })]);
  });
  it("refuses to add a part when the pinned content no longer matches", async () => {
    const { deps, prisma } = setup();
    prisma.capabilityInstall.findFirst.mockResolvedValue({
      id: "install-test",
      kind: "plugin",
      source,
      version: sha,
      digest: `sha256:${"0".repeat(64)}`,
      config: { parts: ["skills"] },
    } as never);
    await expect(
      setPluginParts({ ...deps, removeServer: vi.fn() }, actor, {
        id: "install-test",
        parts: ["skills", "connector"],
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("refuses to change parts when the stored settings are not an object, and writes nothing", async () => {
    const { deps, prisma } = setup();
    prisma.capabilityInstall.findFirst.mockResolvedValue({
      id: "install-test",
      kind: "plugin",
      source,
      version: sha,
      digest: `sha256:${"0".repeat(64)}`,
      config: ["skills"],
    } as never);
    await expect(
      setPluginParts({ ...deps, removeServer: vi.fn() }, actor, {
        id: "install-test",
        parts: ["skills"],
      }),
    ).rejects.toMatchObject({ row: { table: "capability_installs", column: "config" } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.capabilityInstall.update).not.toHaveBeenCalled();
  });
});
