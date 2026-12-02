import { parseTemplateCatalog, publicCatalogPackages } from "@rakazo/contracts";
import { catalogBotAvatar, catalogSkillLabel } from "@rakazo/core";
import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

export const GET = () =>
  Response.json(
    publicCatalogPackages(
      parseTemplateCatalog(catalog, process.env.COMMERCE_DEMO === "1"),
      catalogSkillLabel,
      catalogBotAvatar,
    ),
  );
