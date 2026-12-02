import type { BotTemplateListing, CatalogTemplate } from "@rakazo/contracts";
import {
  LegacyTemplateCatalogSchema,
  parseTemplateCatalog,
  sharedCatalogSkills,
  templateCatalogListing,
} from "@rakazo/contracts";
import {
  cancelResponseBody,
  deadlineSignal,
  hasMixedOneShotSchedule,
  nextCronDateAcrossStrict,
  readBoundedJsonResponse,
} from "@rakazo/core";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

import { bestEffort } from "@rakazo/logging";
import { templateCatalogUrl } from "../env.js";

function listings(data: unknown, includeDemo: boolean) {
  // Keep existing v1 servers installable while they migrate their catalog.
  const legacy = LegacyTemplateCatalogSchema.safeParse(data);
  if (legacy.success)
    return legacy.data.templates.filter((entry) => includeDemo || !entry.id.startsWith("demo-"));
  const catalog = parseTemplateCatalog(data, includeDemo);
  return catalog.templates.map((entry) => ({
    ...templateCatalogListing(catalog, entry),
    accessLabel: entry.accessLabel,
    releaseNote: entry.access !== "free" ? entry.changelog[entry.version] : undefined,
    firstTasks: entry.firstTasks,
    setup: entry.setup,
    setupKnowledge: entry.setupKnowledge,
    collectionNames: catalog.collections
      .filter((c) => c.templates.includes(entry.id))
      .map((c) => c.name),
    requirements: [
      ...new Set(
        [...entry.skills, ...entry.routines, ...sharedCatalogSkills(catalog, entry.id)].flatMap(
          (s) => [
            ...(s.requires.modelCapabilities ?? []),
            ...(s.requires.plugins ?? []),
            ...(s.requires.computerKind ? [s.requires.computerKind] : []),
          ],
        ),
      ),
    ],
    ...(entry.access === "free" ? {} : { premiumPlans: entry.access.plans }),
  }));
}
export type ServerCatalogTemplate = CatalogTemplate &
  Pick<BotTemplateListing, "setup" | "setupKnowledge"> & {
    accessLabel?: string;
    releaseNote?: string;
    firstTasks?: string[];
    collectionNames?: string[];
    requirements?: string[];
    premiumPlans?: ("standard" | "pro")[];
  };

export function createTemplateCatalog(
  fetcher: typeof fetch = (...args) => fetch(...args),
  includeDemo = process.env.COMMERCE_DEMO === "1",
) {
  const fallback = listings(bundled, includeDemo);
  let cache: { url: string; expires: number; items: Promise<ServerCatalogTemplate[]> } | undefined;
  async function load(url: string) {
    const signal = deadlineSignal(3000);
    const response = await fetcher(url, { signal, redirect: "error" });
    if (!response.ok) {
      cancelResponseBody(response);
      return fallback;
    }
    const data = await readBoundedJsonResponse(response, 512 * 1024, signal);
    const items = listings(data, includeDemo);
    for (const item of items) {
      if (new Set(item.skills.map((skill) => skill.name.toLowerCase())).size !== item.skills.length)
        return fallback;
      for (const routine of item.routines) {
        if (hasMixedOneShotSchedule(routine.crons)) return fallback;
        nextCronDateAcrossStrict(routine.crons, new Date());
      }
    }
    return items;
  }
  return () => {
    const url = templateCatalogUrl();
    if (!cache || cache.url !== url || Date.now() >= cache.expires)
      cache = {
        url,
        expires: Date.now() + 60_000,
        items: bestEffort("load bot template catalog", load(url)).then(
          (items) => items ?? fallback,
        ),
      };
    return cache.items;
  };
}
export const readTemplateCatalog = createTemplateCatalog();
