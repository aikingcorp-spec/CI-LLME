import { readTemplateCatalog } from "../../bots/template-catalog.js";
import type { AdminCommand } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";

export const catalogGiftCommand: AdminCommand = {
  path: ["catalog", "gift"],
  usage: "<organization-id> <template-id> <owns|no-ownership> <none|while-plan|forever|YYYY-MM-DD>",
  flags: [],
  parse: ([organizationId, packageRef, ownership, policy, ...extra]) => {
    if (
      !organizationId ||
      !packageRef ||
      !policy ||
      extra.length ||
      !["owns", "no-ownership"].includes(ownership ?? "")
    )
      return null;
    const until = /^\d{4}-\d{2}-\d{2}$/.test(policy) ? new Date(policy + "T00:00:00.000Z") : null;
    if (
      until
        ? !Number.isFinite(until.getTime()) || !until.toISOString().startsWith(policy)
        : !["none", "forever", "while-plan"].includes(policy)
    )
      return null;
    return async ({ prisma }) => {
      if (!(await readTemplateCatalog()).some((t) => t.id === packageRef))
        throw new AdminCommandError("Không tìm thấy Mẫu bot.");
      await prisma.$executeRaw`INSERT INTO catalog_content_gifts ("organizationId","packageRef",owns,updates,"updatesUntil")
        VALUES (${organizationId}, ${packageRef}, ${ownership === "owns"}, ${until ? "until" : policy}, ${until})
        ON CONFLICT ("organizationId","packageRef") DO UPDATE SET owns=EXCLUDED.owns, updates=EXCLUDED.updates,"updatesUntil"=EXCLUDED."updatesUntil"`;
      return {
        text: "Đã lưu Quà.",
        json: { packageRef, owns: ownership === "owns", updates: policy },
      };
    };
  },
};
