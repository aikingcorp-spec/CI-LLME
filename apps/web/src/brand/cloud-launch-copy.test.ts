import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync, traverse } from "@babel/core";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const files = [
  "pages/shell/host-computer-prompt.tsx",
  "components/billing/CreditChoice.tsx",
  "components/billing/PlanControls.tsx",
  "components/billing/plan-text.ts",
  "components/computers/CloudComputerSizes.tsx",
  "pages/shell/computers/computer-panel.tsx",
  "components/billing/BillingOverview.tsx",
  "pages/settings/BillingSettingsPanel.tsx",
  "pages/billing/PrepaidPaymentPage.tsx",
  "components/bot-templates/bot-templates-dialog.tsx",
  "pages/bot-share/BotSharePage.tsx",
  "components/bot-shares/snapshot-content.tsx",
  "pages/shell/bots/agent-import.tsx",
  "components/bot-shares/bot-share-dialog.tsx",
  "pages/settings/SettingsOverlay.tsx",
  "pages/shell/bots/bot-file-import.tsx",
  "pages/shell/bots/bot-panel.tsx",
  "pages/settings/settings-nav.ts",
  "components/billing/PhoneTrialDialog.tsx",
  "components/computers/BackupWarning.tsx",
].map((file) => `apps/web/src/${file}`);
files.push(
  "packages/auth/src/plan-expiry-email.tsx",
  "packages/adapters/src/storage/storage-warning.ts",
);

it.each(files)("D05 checks launch copy in %s", (file) => {
  const source = readFileSync(path.join(root, file), "utf8");
  const tree = parseSync(source, {
    filename: file,
    configFile: false,
    babelrc: false,
    parserOpts: { plugins: ["typescript", "jsx"] },
  });
  if (!tree) throw new Error(file);
  const hits: string[] = [];
  traverse(tree, {
    StringLiteral({ node, parent }) {
      if (
        parent.type !== "ImportDeclaration" &&
        parent.type !== "ExportNamedDeclaration" &&
        /rakazo/i.test(node.value)
      )
        hits.push(node.value);
    },
    JSXText({ node }) {
      if (/rakazo/i.test(node.value)) hits.push(node.value);
    },
    TemplateElement({ node }) {
      if (/rakazo/i.test(node.value.raw)) hits.push(node.value.raw);
    },
  });
  expect(hits).toEqual([]);
});

const catalog = readFileSync(path.join(root, "packages/i18n/locales/vi/messages.po"), "utf8");
const titles = new Set(["VNBot Cloud", "Business", "Kho bot", "Starter", "Sau", "Bot", "Labs"]);
it.each(files)("D04 checks static Lingui labels in %s against the Vietnamese catalog", (file) => {
  const source = readFileSync(path.join(root, file), "utf8");
  const missing: string[] = [];
  for (const match of source.matchAll(/\bt`([^`${}]+)`|<Trans>\s*([^<>{}]+?)\s*<\/Trans>/g)) {
    const label = (match[1] ?? match[2] ?? "").trim().replace(/\s+/g, " ");
    if (
      /[a-z]/i.test(label) &&
      /^[\x20-\x7e…’]+$/.test(label) &&
      !titles.has(label) &&
      (!catalog.includes(`msgid ${JSON.stringify(label)}\n`) ||
        catalog.includes(`msgid ${JSON.stringify(label)}\nmsgstr ${JSON.stringify(label)}\n`))
    )
      missing.push(label);
  }
  expect(missing).toEqual([]);
});
