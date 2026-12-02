import { readTemplateCatalog } from "../../bots/template-catalog.js";
import type { AdminCommand } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";

export const catalogGiftCommand: AdminCommand = {
  path: ["catalog", "gift"],
  usage:
    "<organization-id> <template-id|collection:collection-id> <owns|no-ownership> <none|while-plan|forever|YYYY-MM-DD>",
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
      const catalog = await readTemplateCatalog();
      const collectionId = packageRef.startsWith("collection:")
        ? packageRef.slice("collection:".length)
        : packageRef;
      const isTemplate = catalog.some((t) => t.id === packageRef);
      const isCollection =
        Boolean(collectionId) && catalog.some((t) => t.collectionIds?.includes(collectionId));
      if (!isTemplate && !isCollection)
        throw new AdminCommandError("Không tìm thấy Mẫu bot hoặc Bộ bot.");
      const ref = isTemplate ? packageRef : `collection:${collectionId}`;
      await prisma.$executeRaw`INSERT INTO catalog_content_gifts ("organizationId","packageRef",owns,updates,"updatesUntil")
        VALUES (${organizationId}, ${ref}, ${ownership === "owns"}, ${until ? "until" : policy}, ${until})
        ON CONFLICT ("organizationId","packageRef") DO UPDATE SET owns=EXCLUDED.owns, updates=EXCLUDED.updates,"updatesUntil"=EXCLUDED."updatesUntil"`;
      return {
        text: "Đã lưu Quà.",
        json: { packageRef: ref, owns: ownership === "owns", updates: policy },
      };
    };
  },
};
