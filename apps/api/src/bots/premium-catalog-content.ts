import { readFile } from "node:fs/promises";
import {
  PrivateTemplateContentSchema,
  parseTemplateCatalog,
  sharedCatalogSkills,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

import type { ServerCatalogTemplate } from "./template-catalog.js";

// Both the discovery feed and the bundled release must permit this read.
export async function readPremiumCatalogContent(
  { premiumPlans: _plans, ...listing }: ServerCatalogTemplate,
  checkAccess: (entry: ServerCatalogTemplate) => boolean | Promise<boolean>,
): Promise<ServerCatalogTemplate> {
  if (!(await checkAccess({ ...listing, premiumPlans: _plans })))
    throw new ClientError("FORBIDDEN", "Gói hiện tại chưa bao gồm Mẫu bot này.");
  const catalog = parseTemplateCatalog(bundled, process.env.COMMERCE_DEMO === "1");
  const entry = catalog.templates.find((t) => t.id === listing.id);
  if (!entry || entry.access === "free")
    throw new ClientError("NOT_FOUND", "Chưa có nội dung cho bản này.");
  if (!(await checkAccess({ ...listing, premiumPlans: entry.access.plans })))
    throw new ClientError("FORBIDDEN", "Gói hiện tại chưa bao gồm Mẫu bot này.");
  const path = process.env.VNBOT_PRIVATE_CATALOG_FILE;
  if (!path) throw new ClientError("NOT_FOUND", "Chưa có nội dung cho bản này.");
  const content = PrivateTemplateContentSchema.array().parse(
    JSON.parse(await readFile(path, "utf8")),
  );
  const row = content.find((r) => r.id === listing.id && r.version === listing.version);
  if (!row) throw new ClientError("NOT_FOUND", "Chưa có nội dung cho bản này.");
  const shared = sharedCatalogSkills(catalog, entry.id).map(({ requires, ...s }) => s);
  const payload = PrivateTemplateContentSchema.parse({
    ...row,
    skills: [...shared, ...row.skills],
  });
  return { ...listing, ...payload };
}
