import type { DemoQuoteInput } from "@rakazo/contracts";
import { Badge, Button, Input } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { useSave, useSpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";

export function DemoCheckout({
  client,
  plan,
  interval,
  coupon,
  enabled,
}: DemoQuoteInput & { client: RpcClient; enabled: boolean }) {
  const inputId = useId();
  const [code, setCode] = useState(coupon);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const queries = useSpaceQueries();
  const input = { plan, interval, coupon: submitted ?? "" };
  const query = useQuery({
    ...queries.billing.demoQuote.queryOptions({ input }),
    queryFn: () => client.billing.demoQuote(input),
    enabled: enabled && submitted !== null,
    retry: false,
  });
  const quote = submitted !== null && enabled && !query.isError ? query.data : undefined;
  const money = (n: number) => n.toLocaleString("vi-VN") + " đ";
  const size = quote?.qr.size ?? 0;
  return (
    <div className="w-full space-y-2">
      <label htmlFor={inputId}>
        Mã ưu đãi ra mắt <Badge variant="outline">Mẫu</Badge>
        <Input
          id={inputId}
          maxLength={32}
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setSubmitted(null);
          }}
        />
      </label>
      <Button
        disabled={!enabled || !code.trim()}
        onClick={() =>
          submitted === code.trim() ? void query.refetch() : setSubmitted(code.trim())
        }
      >
        Xem đơn mẫu
      </Button>
      {submitted !== null && query.isError && (
        <p role="alert">Không xem được đơn mẫu. Kiểm tra mã ưu đãi và thử lại.</p>
      )}
      {quote && (
        <div className="space-y-1 text-body-sm">
          <p>Giá gốc kỳ này: {money(quote.originalVnd)}</p>
          <p>Giảm lần đầu: {money(quote.discountVnd)}</p>
          {Boolean(quote.protectedSavingsVnd) && (
            <p>Giảm nhờ giữ giá: {money(quote.protectedSavingsVnd ?? 0)}</p>
          )}
          {Boolean(quote.creditVnd) && (
            <p>Trừ giá trị gói còn lại: {money(quote.creditVnd ?? 0)}</p>
          )}
          {quote.gifts.map((gift) => (
            <p key={gift} className="flex flex-wrap justify-between gap-x-3">
              <span>Quà mẫu: {gift}</span>
              <span className="text-muted-foreground">0 đ</span>
            </p>
          ))}
          <p>Tổng mẫu: {money(quote.totalVnd)}</p>
          <p>
            Gia hạn: {money(quote.renewalVnd)} / {interval === "year" ? "năm" : "tháng"}
          </p>
          <svg
            role="img"
            aria-label="QR mẫu, không chuyển khoản"
            viewBox={[-4, -4, size + 8, size + 8].join(" ")}
            className="size-32"
            shapeRendering="crispEdges"
          >
            <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="white" />
            <path fill="black" d={quote.qr.path} />
          </svg>
          <p>QR mẫu chỉ chứa thông tin đơn. Không chuyển tiền.</p>
          <OpenDemoOrder
            key={JSON.stringify([plan, interval, submitted, quote.totalVnd])}
            input={input}
            total={quote.totalVnd}
          />
        </div>
      )}
    </div>
  );
}

function OpenDemoOrder({ input, total }: { input: DemoQuoteInput; total: number }) {
  const [code, setCode] = useState("");
  const save = useSave({
    save: (_: void, rpc) => rpc.billing.createDemoOrder({ ...input, expectedTotalVnd: total }),
    onSaved: (result) => setCode(result.code),
  });
  return code ? (
    <p>Mã đơn mô phỏng: {code}</p>
  ) : (
    <>
      <Button disabled={save.pending} onClick={() => save.run()}>
        Tạo đơn mô phỏng
      </Button>
      {save.error && <p role="alert">Không tạo được đơn mẫu. Hãy xem lại giá.</p>}
    </>
  );
}
