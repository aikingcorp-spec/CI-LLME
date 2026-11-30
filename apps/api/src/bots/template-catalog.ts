import type { CatalogTemplate } from "@rakazo/contracts";
import { TemplateCatalogSchema } from "@rakazo/contracts";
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

const fallback = TemplateCatalogSchema.parse(bundled).templates;

export function createTemplateCatalog(fetcher: typeof fetch = (...args) => fetch(...args)) {
  let cache: { url: string; expires: number; items: Promise<CatalogTemplate[]> } | undefined;
  async function load(url: string) {
    const signal = deadlineSignal(3000);
    const response = await fetcher(url, { signal, redirect: "error" });
    if (!response.ok) {
      cancelResponseBody(response);
      return fallback;
    }
    const data = await readBoundedJsonResponse(response, 512 * 1024, signal);
    const items = TemplateCatalogSchema.parse(data).templates;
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
