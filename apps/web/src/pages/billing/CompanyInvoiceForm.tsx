import type { BillingOrder, CompanyInvoiceRequest } from "@rakazo/contracts";
import { CompanyInvoiceRequestSchema } from "@rakazo/contracts";
import { Button, Input } from "@rakazo/ui-web";
import { useState } from "react";
import { useSave, useSpaceQueries } from "../../lib/query/query";

export function CompanyInvoiceForm({ order }: { order: BillingOrder }) {
  const queries = useSpaceQueries();
  const [validation, setValidation] = useState("");
  const save = useSave({
    save: (details: CompanyInvoiceRequest, client) =>
      client.billing.requestCompanyInvoice({ orderId: order.id, details }),
    stale: [queries.billing.getOrder.queryKey({ input: { orderId: order.id } })],
  });
  if (order.companyInvoice)
    return (
      <p role="status">
        {order.companyInvoice === "issued"
          ? "Đã xuất hóa đơn công ty."
          : "Đã nhận yêu cầu hóa đơn công ty."}
      </p>
    );
  return (
    <details className="text-body-sm">
      <summary>Cần hóa đơn công ty</summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const details = CompanyInvoiceRequestSchema.safeParse(Object.fromEntries(form));
          setValidation(
            details.success ? "" : "Kiểm tra tên, địa chỉ, mã số thuế và email nhận hóa đơn.",
          );
          if (details.success) save.run(details.data);
        }}
      >
        <label htmlFor="invoice-company">Tên công ty</label>
        <Input id="invoice-company" name="companyName" required maxLength={200} pattern=".*\S.*" />
        <label htmlFor="invoice-tax">Mã số thuế</label>
        <Input
          id="invoice-tax"
          name="taxId"
          required
          pattern="[0-9]{10}(-[0-9]{3})?"
          title="Nhập 10 chữ số, hoặc 10 chữ số và đuôi chi nhánh -XXX."
        />
        <label htmlFor="invoice-address">Địa chỉ công ty</label>
        <Input id="invoice-address" name="address" required maxLength={500} pattern=".*\S.*" />
        <label htmlFor="invoice-email">Email nhận hóa đơn</label>
        <Input id="invoice-email" name="email" type="email" required maxLength={254} />
        {validation && <p role="alert">{validation}</p>}
        {save.error && (
          <p role="alert">Không lưu được yêu cầu hóa đơn. Hãy mở lại đơn để kiểm tra.</p>
        )}
        <Button type="submit" disabled={save.pending}>
          Gửi yêu cầu
        </Button>
      </form>
    </details>
  );
}
