import { parseTemplateCatalog, publicCatalogPackages } from "@rakazo/contracts";
import { commerceDemoEnabled } from "@rakazo/contracts/commerce-config.server";
import { catalogBotAvatar, catalogSkillLabel } from "@rakazo/core";
import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

export const GET = () =>
  Response.json(
    publicCatalogPackages(
      parseTemplateCatalog(catalog, commerceDemoEnabled()),
      catalogSkillLabel,
      catalogBotAvatar,
    ),
  );
