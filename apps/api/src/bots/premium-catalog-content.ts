import { readFile } from "node:fs/promises";
import {
  PrivateTemplateContentSchema,
  parseTemplateCatalog,
  sharedCatalogSkills,
} from "@rakazo/contracts";
import { commerceDemoEnabled } from "@rakazo/contracts/commerce-config.server";
import { ClientError } from "@rakazo/core";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

import type { ServerCatalogTemplate } from "./template-catalog.js";

// Both the discovery feed and the bundled release must permit this read.
export async function readPremiumCatalogContent(
  listing: ServerCatalogTemplate,
  checkAccess: (entry: ServerCatalogTemplate) => boolean | Promise<boolean>,
): Promise<ServerCatalogTemplate> {
  if (!listing.premiumPlans?.length)
    throw new ClientError("NOT_FOUND", "Chưa có nội dung cho bản này.");
  if (!(await checkAccess(listing)))
    throw new ClientError("FORBIDDEN", "Gói hiện tại chưa bao gồm Mẫu bot này.");
  const catalog = parseTemplateCatalog(bundled, commerceDemoEnabled());
  const entry = catalog.templates.find((t) => t.id === listing.id);
  const bundledPlans = entry && entry.access !== "free" ? entry.access.plans : undefined;
  if (bundledPlans && !(await checkAccess({ ...listing, premiumPlans: bundledPlans })))
    throw new ClientError("FORBIDDEN", "Gói hiện tại chưa bao gồm Mẫu bot này.");
  const path = process.env.VNBOT_PRIVATE_CATALOG_FILE;
  if (!path) throw new ClientError("NOT_FOUND", "Chưa có nội dung cho bản này.");
  const content = PrivateTemplateContentSchema.array().parse(
    JSON.parse(await readFile(path, "utf8")),
  );
  const row = content.find((r) => r.id === listing.id && r.version === listing.version);
  if (!row) throw new ClientError("NOT_FOUND", "Chưa có nội dung cho bản này.");
  const shared = (entry?.version === row.version ? sharedCatalogSkills(catalog, entry.id) : []).map(
    ({ requires, ...s }) => s,
  );
  const payload = PrivateTemplateContentSchema.parse({
    ...row,
    skills: [...shared, ...row.skills],
  });
  return { ...listing, ...payload };
}
