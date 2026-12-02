import { parseTemplateCatalog } from "@rakazo/contracts";
import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

// Older clients validate the v2 release strictly.
export const GET = () => {
  const release = parseTemplateCatalog(catalog, process.env.COMMERCE_DEMO === "1");
  return Response.json({
    ...release,
    templates: release.templates.map(({ setup, setupKnowledge, ...entry }) => entry),
  });
};
