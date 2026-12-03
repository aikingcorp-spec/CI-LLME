import type { MessageBlock, OfficialPackage } from "@rakazo/contracts";
import {
  appConnectCard,
  extractForcedSkillName,
  extractRoutineSkillMentions,
  matchConnectedAppCatalog,
} from "@rakazo/core";
import {
  availableInSpace,
  JsonColumnMismatchError,
  readJsonColumn,
  reportJsonColumnOnce,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { z } from "zod";
import { sandboxKindCapabilities } from "../../computers/sandbox/sandbox-kind-capabilities.js";
import { resolveRunMediaSources } from "../../media/media-sources.js";
import { hostedMediaWithinAllowance } from "../../media/media-usage.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";

const pluginManifest = z.object({ name: z.string() });

type Requirements = OfficialPackage["skillRequirements"][string];
type Skill = { name: string; catalogSource: string; requires?: Requirements };
export function selectedRequirements(prompt: string, skills: Skill[], routine?: Requirements) {
  const selected = new Set(
    extractRoutineSkillMentions(
      prompt,
      skills.map((skill) => skill.name),
    ).map((name) => name.toLowerCase()),
  );
  const forced = extractForcedSkillName(prompt);
  if (forced) selected.add(forced.name.toLowerCase());
  return [
    ...(routine ? [routine] : []),
    ...skills.flatMap((skill) =>
      selected.has(skill.name.toLowerCase()) && skill.requires ? [skill.requires] : [],
    ),
  ];
}
export async function missingCatalogRequirements(
  deps: ExecutorDeps,
  scope: {
    userId: string;
    spaceId: string;
    botId: string;
    operationId: string;
    computerKind?: string | null;
  },
  requires: Requirements[],
): Promise<MessageBlock[]> {
  const missing: MessageBlock[] = [];
  const apps = new Set(requires.flatMap((r) => r.apps ?? []));
  if (apps.size) {
    const providers = deps.connectors?.managedProviders?.() ?? [];
    const context = { ...scope, traceId: scope.operationId, signal: AbortSignal.timeout(10000) };
    const catalog = (
      await Promise.all(
        providers.map(async (provider) =>
          ((await bestEffort("read app requirements", provider.catalog(context))) ?? []).filter(
            (e) => e.connectorId === provider.describe().id,
          ),
        ),
      )
    ).flat();
    for (const name of apps) {
      const entry = matchConnectedAppCatalog(catalog, name);
      if (!entry) missing.push({ kind: "catalog_requirement", target: "app", name });
      else if (
        !entry.connected ||
        (await providers
          .find((p) => p.describe().id === entry.connectorId)
          ?.needsReconnect?.(context, entry.slug))
      )
        missing.push(appConnectCard({ ...entry, connected: false }));
    }
  }
  const plugins = new Set(requires.flatMap((r) => r.plugins ?? []));
  if (plugins.size) {
    const installed = await deps.prisma.capabilityInstall.findMany({
      where: { ...availableInSpace(scope), kind: "plugin" },
      select: { id: true, config: true, source: true },
    });
    const names = new Set(
      installed.flatMap((row) => {
        try {
          const manifest = readJsonColumn(
            pluginManifest,
            row.config,
            { table: "capability_installs", column: "config", id: row.id },
            "reject",
          );
          return [row.source, manifest.name.toLowerCase()];
        } catch (error) {
          if (!(error instanceof JsonColumnMismatchError)) throw error;
          reportJsonColumnOnce(error.message, error.row);
          return [];
        }
      }),
    );
    for (const name of plugins)
      if (!names.has(name)) missing.push({ kind: "catalog_requirement", target: "plugin", name });
  }
  const capabilities = new Set(requires.flatMap((r) => r.modelCapabilities ?? []));
  if (capabilities.size) {
    const media = deps.artifacts
      ? await resolveRunMediaSources(
          {
            ...deps,
            mediaGeneration: await hostedMediaWithinAllowance(deps.prisma, deps.mediaGeneration),
          },
          scope,
        )
      : {};
    for (const name of capabilities)
      if (name !== "image-generation" || !(await media.image?.()))
        missing.push({ kind: "catalog_requirement", target: "model", name });
  }
  for (const name of new Set(requires.flatMap((r) => (r.computerKind ? [r.computerKind] : []))))
    if (name !== "desktop" || !sandboxKindCapabilities(scope.computerKind).runsOnUserMachine)
      missing.push({ kind: "catalog_requirement", target: "computer", name });
  return missing;
}
