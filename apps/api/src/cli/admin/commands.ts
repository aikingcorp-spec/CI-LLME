import { parseArgs } from "node:util";
import { accessGrantCommand } from "./access-grant.js";
import { accountDeleteCommand } from "./account-delete.js";
import { accountPasswordResetCommand } from "./account-password-reset.js";
import type { AdminCommand, AdminContext, AdminResult } from "./admin-command.js";
import { billingCancelCommand, billingRefundCommand } from "./billing-commands.js";
import {
  billingPastRetentionCommand,
  billingPrepaidPaymentsCommand,
  billingRefundRecordCommand,
  billingSimulatePrepaidCommand,
} from "./billing-prepaid-command.js";
import { botWebhookKeyCommand } from "./bot-webhook-key.js";
import { catalogGiftCommand } from "./catalog-gift.js";
import { companyInvoiceIssued, companyInvoiceList } from "./company-invoice.js";
import { storageUsageCommand } from "./storage-usage.js";
import { webhooksCheckCommand, webhooksUnpublishCommand } from "./webhooks-commands.js";
export const ADMIN_COMMANDS: readonly AdminCommand[] = [
  companyInvoiceIssued,
  companyInvoiceList,
  billingRefundRecordCommand,
  billingPastRetentionCommand,
  storageUsageCommand,
  accessGrantCommand,
  catalogGiftCommand,
  accountDeleteCommand,
  accountPasswordResetCommand,
  billingCancelCommand,
  billingRefundCommand,
  billingSimulatePrepaidCommand,
  billingPrepaidPaymentsCommand,
  botWebhookKeyCommand,
  webhooksCheckCommand,
  webhooksUnpublishCommand,
];

export const ADMIN_USAGE = `Usage: admin.js <command> [--json]\n${ADMIN_COMMANDS.map(
  (command) => `  ${[...command.path, command.usage].filter(Boolean).join(" ")}`,
).join("\n")}\n`;

export type AdminInvocation = {
  json: boolean;
  run: (context: AdminContext) => Promise<AdminResult>;
};

/** The command and run these arguments ask for, or null when they match none. */
export function parseAdminArgs(argv: readonly string[]): AdminInvocation | null {
  const words = argv.filter((arg) => !arg.startsWith("-"));
  const command = ADMIN_COMMANDS.find((candidate) =>
    candidate.path.every((word, index) => words[index] === word),
  );
  if (!command) return null;
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: Object.fromEntries([
        ...["json", ...command.flags].map((flag) => [flag, { type: "boolean" as const }]),
        ...(command.stringFlags ?? []).map((flag) => [flag, { type: "string" as const }]),
      ]),
    });
  } catch {
    return null;
  }
  const flags = Object.fromEntries(
    Object.entries(parsed.values).filter(
      (entry): entry is [string, string | boolean] =>
        typeof entry[1] === "string" || typeof entry[1] === "boolean",
    ),
  );
  const run = command.parse(parsed.positionals.slice(command.path.length), flags);
  return run ? { json: flags.json === true, run } : null;
}

export function formatAdminResult(result: AdminResult, json: boolean): string {
  return json ? `${JSON.stringify(result.json)}\n` : `${result.text}\n`;
}
