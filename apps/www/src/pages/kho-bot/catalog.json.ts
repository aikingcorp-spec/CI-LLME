import {
  LegacyTemplateCatalogSchema,
  parseTemplateCatalog,
  templateCatalogListing,
} from "@rakazo/contracts";
import { commerceDemoEnabled } from "@rakazo/contracts/commerce-config.server";
import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

// Keep /kho-bot/catalog.json strictly v1-compatible for older VNBot servers; v2 clients read /kho-bot/catalog-v2.json.
export const GET = () => {
  const release = parseTemplateCatalog(catalog, commerceDemoEnabled());
  return Response.json(
    LegacyTemplateCatalogSchema.parse({
      version: 1,
      templates: release.templates.map((entry) => templateCatalogListing(release, entry)),
    }),
  );
};
