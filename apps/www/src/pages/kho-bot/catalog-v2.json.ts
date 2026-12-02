import { parseTemplateCatalog } from "@rakazo/contracts";
import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

export const GET = () =>
  Response.json(parseTemplateCatalog(catalog, process.env.COMMERCE_DEMO === "1"));
