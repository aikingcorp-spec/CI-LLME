import { parseTemplateCatalog } from "@rakazo/contracts";
import { commerceDemoEnabled } from "@rakazo/contracts/commerce-config.server";
import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

export const GET = () => Response.json(parseTemplateCatalog(catalog, commerceDemoEnabled()));
