import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseTemplateCatalog } from "@rakazo/contracts";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

const examples = new URL("../../../../docs/examples/kho-bot/", import.meta.url);
const demo = parseTemplateCatalog(
  JSON.parse(readFileSync(new URL("demo-v1.json", examples), "utf8")),
  true,
);
const paidTemplate = demo.templates.find((entry) => entry.id === "demo-doi-chieu");
if (!paidTemplate || paidTemplate.access === "free") {
  throw new Error("The bot catalog fixture needs a paid comparison template");
}

// The current offline catalog makes this role free. Serve its old paid edition only in these tests.
export const paidComparisonTemplate = { ...paidTemplate, demo: false };
export const catalogWithPaidComparison = {
  ...bundled,
  templates: bundled.templates.map((entry) =>
    entry.id === paidComparisonTemplate.id ? paidComparisonTemplate : entry,
  ),
};
export const privateDemoContent = fileURLToPath(new URL("demo-content.json", examples));
