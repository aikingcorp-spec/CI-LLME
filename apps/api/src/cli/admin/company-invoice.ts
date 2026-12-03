import { runAsSystem } from "@rakazo/db";
import type { AdminCommand } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";
import { publishAdminBillingChange } from "./billing-provider.js";

export const companyInvoiceList: AdminCommand = {
  path: ["billing", "company-invoices"],
  usage: "[order-code]",
  flags: [],
  parse: ([code, ...rest]) =>
    rest.length
      ? null
      : async ({ prisma }) =>
          runAsSystem("read company invoice requests", async () => {
            if (code) {
              const [invoice] = await prisma.$queryRaw<
                {
                  companyName: string;
                  taxId: string;
                  address: string;
                  email: string;
                  amountMinor: number;
                  currency: string;
                  paidAt: Date;
                }[]
              >`
 SELECT i."companyName",i."taxId",i.address,i.email,o."amountMinor",o.currency,o."paidAt"
 FROM company_invoice_requests i JOIN billing_orders o ON o.id=i."orderId"
 WHERE o."orderCode"=${code} AND o.status='paid' AND i."issuedAt" IS NULL`;
              if (!invoice)
                throw new AdminCommandError(
                  "Không tìm thấy đơn đã thanh toán đang chờ xuất hóa đơn.",
                );
              return { text: JSON.stringify(invoice), json: { invoice } };
            }
            const orders = await prisma.$queryRaw<
              { orderCode: string; amountMinor: number; currency: string; paidAt: Date }[]
            >`
 SELECT o."orderCode",o."amountMinor",o.currency,o."paidAt" FROM billing_orders o
 JOIN company_invoice_requests i ON i."orderId"=o.id WHERE o.status='paid' AND i."issuedAt" IS NULL ORDER BY o."paidAt",o.id`;
            return {
              text:
                orders
                  .map((o) =>
                    [o.orderCode, o.paidAt.toISOString(), o.amountMinor, o.currency].join(" "),
                  )
                  .join("\n") || "Không có đơn chờ xuất hóa đơn.",
              json: { orders },
            };
          }),
};
export const companyInvoiceIssued: AdminCommand = {
  path: ["billing", "company-invoice-issued"],
  usage: "<order-code> --confirm",
  flags: ["confirm"],
  parse: ([code, ...rest], flags) =>
    !code || rest.length || !flags.confirm
      ? null
      : async (context) => {
          const [order] = await runAsSystem(
            "mark company invoice issued",
            () => context.prisma.$queryRaw<
              { organizationId: string }[]
            >`UPDATE company_invoice_requests i SET "issuedAt"=coalesce(i."issuedAt",CURRENT_TIMESTAMP)
             FROM billing_orders o
             WHERE o.id=i."orderId" AND o."orderCode"=${code} AND o.status='paid'
             RETURNING o."organizationId"`,
          );
          if (!order)
            throw new AdminCommandError("Không tìm thấy đơn đã thanh toán có yêu cầu hóa đơn.");
          await publishAdminBillingChange(context, order.organizationId);
          return { text: "Đã ghi nhận xuất hóa đơn.", json: { ok: true } };
        },
};
