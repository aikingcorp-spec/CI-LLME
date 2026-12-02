import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import {
  applyMcpSourcePreset,
  createPluginMarketplace,
  isTransientFetchError,
  prepareApiInstall,
  prepareGraphqlInstall,
  previewPluginInstall,
  verifyMcpInstall,
} from "@rakazo/adapters";
import type { Actor, PluginRuntime, PluginRuntimePolicy } from "@rakazo/contracts";
import { ConnectionSetupError, PLUGIN_LOCAL_NOTICE, PluginRuntimeSchema } from "@rakazo/contracts";
import {
  ClientError,
  comparePlugins,
  containsSecret,
  MCP_SOURCE_PRESETS,
  matchesPluginQuery,
} from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import { AVAILABILITY_SELECT, availableInSpace, itemSecretIn, spaceAvailability } from "@rakazo/db";
import { requireAdmin } from "../auth/admins.js";
import { pluginEnvironment } from "../env.js";
import { searchIntegrationCatalog } from "../integrations/integration-catalog.js";
import { assertMcpRemoteEndpoint, mayUsePrivateEndpoint } from "../integrations/mcp-servers.js";
import type { PluginInstallDeps } from "../integrations/plugin-installs.js";
import {
  checkPluginUpdates,
  describePlugin,
  installConfig,
  installPlugin,
  lockPluginInstalls,
  rethrowUnlessPluginSourceFailed,
  setPluginParts,
  updatePlugin,
} from "../integrations/plugin-installs.js";
import {
  approvedPluginEntries,
  listPluginSubmissions,
  reviewPluginSubmission,
} from "../integrations/plugin-submissions.js";
import type { RouterContext } from "./context.js";

export function capabilitiesRoutes(ctx: RouterContext) {
  const { deps, removeMcpServerInTransaction, authed } = ctx;
  const plugins = pluginEnvironment();
  const pluginMarketplace = createPluginMarketplace(
    deps.pluginMarketplaceRead,
    plugins.registryUrl,
  );
  const runtime: PluginRuntime =
    deps.billing || deps.issueRemoteEnter || deps.remoteAccess || plugins.hostedDeployment
      ? "cloud"
      : deps.env?.desktopHostChoiceEnabled
        ? "desktop"
        : "self-host";
  const privateEndpoints = runtime !== "cloud" && mayUsePrivateEndpoint(deps);
  const localAddons = privateEndpoints && plugins.allowLocalAddons;
  function runtimeStatus(policy: PluginRuntimePolicy) {
    const local = policy.experimental || policy.localOnly;
    return {
      runtimeNotice: local ? PLUGIN_LOCAL_NOTICE : undefined,
      supportedHere:
        (!local || localAddons) && (!policy.runtimes || policy.runtimes.includes(runtime)),
    };
  }
  const pluginDeps: PluginInstallDeps = {
    prisma: deps.prisma,
    secrets: deps.secrets,
    fetcher: deps.pluginRepoFetcher,
    assertEndpoint: (endpoint) => {
      if (new URL(endpoint).protocol === "http:" && !localAddons)
        throw new ClientError("FORBIDDEN", PLUGIN_LOCAL_NOTICE);
      return assertMcpRemoteEndpoint(endpoint, {
        ...deps,
        env: { ...deps.env, mcpAllowPrivateEndpoint: privateEndpoints },
      });
    },
    previewPolicy: async (plugin, saved) => {
      const { installedSource } = describePlugin(plugin);
      const lookup = await pluginMarketplace.externalEntryStatus(installedSource);
      if (lookup.status === "unavailable" && runtime === "cloud")
        throw new ClientError(
          "FORBIDDEN",
          "Không thể xác minh chính sách cài đặt từ AIKING Plugin Registry lúc này.",
        );
      // On desktop and self-host, repository manifests and saved policy still apply during a catalog outage.
      const entry = lookup.status === "ok" ? lookup.entry : undefined;
      const runtimePolicies = [plugin.runtimes, entry?.runtimes, saved?.runtimes];
      const policy = {
        experimental:
          plugin.experimental || entry?.experimental || saved?.experimental || undefined,
        localOnly: plugin.localOnly || entry?.localOnly || saved?.localOnly || undefined,
        runtimes: runtimePolicies.some(Boolean)
          ? PluginRuntimeSchema.options.filter((value) =>
              runtimePolicies.every((allowed) => !allowed || allowed.includes(value)),
            )
          : undefined,
      };
      const { runtimeNotice, supportedHere } = runtimeStatus(policy);
      if (!supportedHere)
        throw new ClientError(
          "FORBIDDEN",
          runtimeNotice ?? "Plugin is unavailable on this deployment",
        );
      return { ...policy, runtimeNotice, ...(entry ? { registry: entry.registry } : {}) };
    },
  };
  /** Removes an install and, for a plugin, the servers, secrets and skills it added. */
  const removeInstall = async (actor: Actor, id: string) => {
    const notify: Array<{ threadId: string; seq: number }> = [];
    await deps.prisma.$transaction(async (tx) => {
      // Parts changes hold this lock while adding children; reading them without it could
      // miss a connector committed meanwhile and leave its secret behind.
      await lockPluginInstalls(tx, actor);
      const existing = await tx.capabilityInstall.findFirst({
        where: { id, botId: null, ...availableInSpace(actor) },
      });
      if (!existing) return;
      if (existing.kind === "plugin") {
        const servers = await tx.mcpServer.findMany({
          where: { installId: existing.id, userId: actor.userId },
          select: { id: true, secretId: true },
        });
        for (const server of servers) {
          notify.push(...(await removeMcpServerInTransaction(tx, actor, server)));
        }
        await tx.agentSkill.deleteMany({ where: { installId: existing.id } });
      }
      await tx.capabilityInstall.delete({ where: { id: existing.id } });
      if (existing.secretId) {
        const shared = await tx.capabilityInstall.count({
          where: { secretId: existing.secretId },
        });
        if (shared === 0) {
          await tx.secret.deleteMany({
            where: { id: existing.secretId, ...itemSecretIn(actor) },
          });
        }
      }
    });
    for (const event of notify) await deps.events.notify(event.threadId, event.seq);
  };
  return {
    marketplace: {
      catalog: authed.marketplace.catalog.handler(async ({ input }) => {
        const [catalog, approved] = await Promise.all([
          pluginMarketplace.catalog(input.query),
          approvedPluginEntries(deps.prisma),
        ]);
        const official = catalog.entries.filter((entry) => entry.registry === "AIKING");
        const externalSources = new Set(official.map((entry) => entry.installedSource));
        const reviewed = new Set([...approved, ...official].map((entry) => entry.installedSource));
        return {
          ...catalog,
          entries: [
            ...official.map((entry) => ({ ...entry, ...runtimeStatus(entry) })),
            ...approved.filter(
              (entry) =>
                !externalSources.has(entry.installedSource) &&
                matchesPluginQuery(entry, input.query),
            ),
            ...catalog.entries.filter((entry) => !reviewed.has(entry.installedSource)),
          ].sort(comparePlugins),
        };
      }),
      submissions: authed.marketplace.submissions.handler(async ({ context, input }) => {
        await requireAdmin(deps, context.actor.userId);
        return listPluginSubmissions(deps.prisma, input.status);
      }),
      review: authed.marketplace.review.handler(async ({ context, input }) => {
        await requireAdmin(deps, context.actor.userId);
        return reviewPluginSubmission(deps, input, context.signal);
      }),
    },
    capabilities: {
      list: authed.capabilities.list.handler(async ({ context }) => {
        const rows = await deps.prisma.capabilityInstall.findMany({
          where: { ...availableInSpace(context.actor), botId: null },
          include: { availableIn: AVAILABILITY_SELECT },
        });
        return rows.map((row) => ({
          id: row.id,
          kind: row.kind as "skill" | "plugin" | "mcp" | "api" | "connection",
          name: row.name,
          source: row.source,
          version: row.version,
          digest: row.digest,
          secretConfigured: Boolean(row.secretId),
          config: installConfig(row),
          availability: spaceAvailability(row),
          createdAt: row.createdAt.toISOString(),
        }));
      }),
      sourcePresets: authed.capabilities.sourcePresets.handler(() => MCP_SOURCE_PRESETS),
      catalogSearch: authed.capabilities.catalogSearch.handler(async ({ context, input }) => {
        const baseUrl =
          deps.env.integrationsCatalogUrl ??
          (input.usePublicCatalog ? "https://integrations.sh" : undefined);
        if (!baseUrl) return { enabled: false, results: [] };
        const results = await searchIntegrationCatalog({
          baseUrl,
          query: input.query,
          signal: context.signal ?? new AbortController().signal,
          fetch: deps.remoteConnectors?.fetch,
        });
        return { enabled: true, results };
      }),
      install: authed.capabilities.install.handler(async ({ context, input }) => {
        if (input.kind === "plugin") {
          return installPlugin(pluginDeps, context.actor, input, context.signal);
        }
        let source = input.source.trim();
        let config = input.config;
        const credential = input.credential?.trim() || undefined;
        if (
          credential &&
          credential.length >= 8 &&
          (source.includes(credential) || containsSecret(config, [credential]))
        ) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Put credentials only in the encrypted credential field",
          });
        }
        if (JSON.stringify(config).length > 2_000_000) {
          throw new ORPCError("BAD_REQUEST", { message: "Capability configuration is too large" });
        }
        if (
          credential &&
          input.kind !== "mcp" &&
          input.kind !== "api" &&
          input.kind !== "graphql"
        ) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Credentials are only accepted for MCP, API, and GraphQL tool sources",
          });
        }
        if (input.kind === "mcp") {
          ({ source, config } = applyMcpSourcePreset(source, config));
          const verified = await verifyMcpInstall({
            source,
            config,
            credential,
            signal: context.signal,
            remote: deps.remoteConnectors,
            allowPrivateEndpoint: privateEndpoints,
          });
          config = verified.config;
        }
        if (input.kind === "api") {
          const prepared = await prepareApiInstall({
            source,
            config,
            credential,
            signal: context.signal,
            remote: deps.remoteConnectors,
            allowPrivateEndpoint: privateEndpoints,
          });
          source = prepared.source;
          config = prepared.config;
        }
        if (input.kind === "graphql") {
          const prepared = await prepareGraphqlInstall({
            source,
            config,
            credential,
            signal: context.signal,
            remote: deps.remoteConnectors,
            allowPrivateEndpoint: privateEndpoints,
          });
          source = prepared.source;
          config = prepared.config;
        }
        const stored = credential
          ? await deps.secrets.put(credential, {
              operationId: "capabilities.install",
              traceId: "capabilities.install",
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              signal: context.signal ?? new AbortController().signal,
            })
          : undefined;
        const digest = `sha256:${createHash("sha256")
          .update(JSON.stringify({ kind: input.kind, source, config }))
          .digest("hex")}`;
        const row = await deps.prisma.$transaction(async (tx) => {
          if (stored) {
            // A source the user adds reaches all their spaces, so its secret is the account's.
            await tx.secret.create({
              data: {
                id: stored.id,
                spaceId: null,
                userId: context.actor.userId,
                kind: "connector",
                ciphertext: stored.ciphertext,
              },
            });
          }
          return tx.capabilityInstall.create({
            data: {
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              allSpaces: true,
              kind: input.kind,
              name: input.name.trim(),
              source,
              secretId: stored?.id,
              config: config as Prisma.InputJsonValue,
              digest,
              version: "1.0.0",
            },
          });
        });
        return {
          id: row.id,
          kind: row.kind as "skill" | "plugin" | "mcp" | "api" | "connection",
          name: row.name,
          source: row.source,
          version: row.version,
          digest: row.digest,
          secretConfigured: Boolean(row.secretId),
          config: installConfig(row),
          availability: spaceAvailability(row),
          createdAt: row.createdAt.toISOString(),
        };
      }),
      pluginPreview: authed.capabilities.pluginPreview.handler(async ({ context, input }) => {
        try {
          const preview = await previewPluginInstall({
            source: input.source,
            signal: context.signal,
            fetcher: deps.pluginRepoFetcher,
          });
          const policy = await pluginDeps.previewPolicy?.(preview);
          for (const server of preview.mcpServers) await pluginDeps.assertEndpoint(server.endpoint);
          // Browse lists only plugins that install completely; one that turns out partial leaves it.
          if (preview.skipped.some((part) => part.kind !== "unsupported_field"))
            pluginMarketplace.markUnreadable(input.source);
          else pluginMarketplace.clearUnreadable(input.source);
          return {
            ...describePlugin(preview),
            ...policy,
          };
        } catch (error) {
          if (error instanceof ClientError) throw error;
          // An endpoint the plugin names that is refused is about the plugin too.
          if (!(error instanceof ConnectionSetupError))
            rethrowUnlessPluginSourceFailed(error, context.signal);
          // Only content we can't support leaves browse; a slow or failing host is retried.
          if (!isTransientFetchError(error)) pluginMarketplace.markUnreadable(input.source);
          throw new ClientError(
            "BAD_REQUEST",
            "Could not preview a supported plugin from this repository",
          );
        }
      }),
      checkPluginUpdates: authed.capabilities.checkPluginUpdates.handler(({ context, input }) =>
        checkPluginUpdates(
          pluginDeps,
          context.actor,
          input.id,
          async (source, registry) => {
            const entry = await pluginMarketplace.externalEntry(source, true);
            if (entry) return entry.source;
            if (registry === "AIKING")
              throw new ClientError(
                "BAD_REQUEST",
                "Could not check the AIKING registry for this plugin",
              );
            return (await approvedPluginEntries(deps.prisma)).find(
              (item) => item.installedSource === source,
            )?.source;
          },
          context.signal,
        ),
      ),
      updatePlugin: authed.capabilities.updatePlugin.handler(({ context, input }) =>
        updatePlugin(pluginDeps, context.actor, input, context.signal),
      ),
      remove: authed.capabilities.remove.handler(async ({ context, input }) => {
        await removeInstall(context.actor, input.id);
        return { ok: true as const };
      }),
      pluginParts: authed.capabilities.pluginParts.handler(async ({ context, input }) => {
        const notify: Array<{ threadId: string; seq: number }> = [];
        const install = await setPluginParts(
          {
            ...pluginDeps,
            removeServer: async (tx, server) =>
              notify.push(...(await removeMcpServerInTransaction(tx, context.actor, server))),
          },
          context.actor,
          input,
          context.signal,
        );
        for (const event of notify) await deps.events.notify(event.threadId, event.seq);
        if (!install) await removeInstall(context.actor, input.id);
        return { install };
      }),
    },
  };
}
