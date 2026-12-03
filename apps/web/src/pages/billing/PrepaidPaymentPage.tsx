import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { BillingOrder } from "@rakazo/contracts";
import { formatBillingAmount, formatBillingDate } from "@rakazo/i18n/billing";
import { Badge, Button, Card, CardContent, CardHeader, Skeleton } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Copy, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { VnbotWordmark } from "../../components/VnbotWordmark";
import { botShareDestination } from "../../lib/auth/sign-in-next";
import { followStream } from "../../lib/query/follow-stream";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { errorText } from "../../lib/query/user-error";
import { useEventListener } from "../../lib/use-event-listener";

import { CompanyInvoiceForm } from "./CompanyInvoiceForm";

type CopyField = "account" | "amount" | "content";

function TransferRow({
  label,
  value,
  mono = false,
  copied = false,
  onCopy,
}: {
  label: string;
  value: string;
  mono?: boolean;
  copied?: boolean;
  onCopy?: () => void;
}) {
  const { t } = useLingui();
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 text-body-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={
            mono
              ? "truncate font-mono font-medium text-foreground"
              : "truncate font-medium text-foreground"
          }
        >
          {value}
        </span>
        {onCopy ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t`Copy ${label}`}
            onClick={onCopy}
          >
            {copied ? (
              <Check aria-hidden className="size-3.5 text-success" />
            ) : (
              <Copy aria-hidden className="size-3.5 text-muted-foreground" />
            )}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function PrepaidPaymentPage() {
  const { orderId = "" } = useParams();
  const [params] = useSearchParams();
  const next = botShareDestination(params.get("next"));
  const navigate = useNavigate();
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "vi";
  const client = useSpaceRpc();
  const queries = useSpaceQueries();

  const [copiedField, setCopiedField] = useState<CopyField | null>(null);

  useTimeout(
    () => setCopiedField(null),
    copiedField !== null ? 2000 : null,
    copiedField ?? undefined,
  );

  const orderQuery = useQuery({
    ...queries.billing.getOrder.queryOptions({ input: { orderId } }),
    enabled: Boolean(orderId),
  });
  const order = orderQuery.data;
  useEffect(() => {
    if (next && order?.status === "paid") navigate(next, { replace: true });
  }, [next, order?.status, navigate]);
  const refetchOrder = orderQuery.refetch;

  // Realtime confirmation: refetch immediately whenever the organization's billing changes.
  useEffect(() => {
    if (!orderId) return;
    return followStream(
      (signal) => client.notifications.subscribe(undefined, { signal }),
      (frame) => {
        if (frame.type === "organizations") {
          void refetchOrder();
        }
      },
    );
  }, [client, orderId, refetchOrder]);

  // Also refresh when returning from a mobile banking app or another tab.
  const refreshIfPending = () => {
    if (document.visibilityState === "hidden") return;
    void refetchOrder();
  };
  useEventListener(window, "focus", refreshIfPending);
  useEventListener(document, "visibilitychange", refreshIfPending);

  function copyValue(field: CopyField, value: string) {
    void navigator.clipboard?.writeText(value).then(
      () => setCopiedField(field),
      () => undefined,
    );
  }

  const recreateOrder = useSave({
    save: (current: BillingOrder, rpc) =>
      rpc.billing.createOrder({
        tier: current.tier,
        interval: current.interval,
      }),
    stale: [queries.billing.getOrder.queryKey({ input: { orderId } })],
    closesScreen: true,
    onSaved: (next) => {
      navigate(
        `/billing/pay/${encodeURIComponent(next.id)}${params.toString() ? "?" + params.toString() : ""}`,
        { replace: true },
      );
    },
  });

  const tierName = order?.tierName ?? "";
  const intervalLabel =
    order?.interval === "year" ? t`Yearly` : order?.interval === "month" ? t`Monthly` : "";
  const remainingAmount = order ? Math.max(0, order.amount - order.receivedAmount) : 0;
  const displayAmount =
    order?.status === "underpaid" && remainingAmount > 0 ? remainingAmount : (order?.amount ?? 0);

  return (
    <div
      data-testid="prepaid-payment-page"
      className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10"
    >
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img src="/icon-192.png" alt="" className="size-7 rounded-lg" />
          <VnbotWordmark variant="wordmark" className="h-5 w-auto" />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate("/app?settings=billing")}
        >
          <ArrowLeft aria-hidden className="size-4" />
          <Trans>Back</Trans>
        </Button>
      </div>

      {orderQuery.isLoading ? (
        <Card>
          <CardHeader className="space-y-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-9 w-44" />
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="mx-auto size-56 rounded-xl" />
            <Skeleton className="h-24 w-full" />
          </CardContent>
        </Card>
      ) : orderQuery.isError || !order ? (
        <Card>
          <CardContent className="space-y-4 py-8 text-center">
            <p role="alert" className="text-body text-destructive">
              {errorText(orderQuery.error, t`Payment order not found`)}
            </p>
            <Button type="button" variant="secondary" onClick={() => navigate("/app")}>
              <Trans>Back to VNBot</Trans>
            </Button>
          </CardContent>
        </Card>
      ) : order.status === "paid" ? (
        <Card data-testid="prepaid-payment-paid">
          <CardContent className="space-y-5 py-8 text-center">
            <CheckCircle2 aria-hidden className="mx-auto size-12 text-success" />
            <div className="space-y-1.5">
              <h1 className="text-heading2 font-medium">
                <Trans>Payment confirmed</Trans>
              </h1>
              <div className="flex flex-wrap items-center justify-center gap-2 text-body text-muted-foreground">
                <Badge variant="outline">{tierName}</Badge>
                <span>{intervalLabel}</span>
                <span className="tabular-nums">
                  {formatBillingAmount(order.amount, order.currency, locale)}
                </span>
              </div>
              {order.overpaidAmount && (
                <p role="status">{t`Đã nhận thừa ${order.overpaidAmount.toLocaleString("vi-VN")} đ. AIKING sẽ liên hệ để hoàn lại.`}</p>
              )}
              {order.periodStartsAt && new Date(order.periodStartsAt) > new Date() ? (
                <p className="text-body-sm text-muted-foreground">
                  <Trans>
                    Starts {formatBillingDate(order.periodStartsAt, locale)}, when your current plan
                    ends.
                  </Trans>
                </p>
              ) : order.periodEndsAt ? (
                <p className="text-body-sm text-muted-foreground">
                  <Trans>Active until {formatBillingDate(order.periodEndsAt, locale)}</Trans>
                </p>
              ) : null}
            </div>
            <CompanyInvoiceForm key={order.id} order={order} />
            <Button type="button" className="w-full" onClick={() => navigate("/app")}>
              <Trans>Continue to VNBot</Trans>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="space-y-2 pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="outline">{tierName}</Badge>
                <span className="text-body-sm text-muted-foreground">{intervalLabel}</span>
              </div>
              {order.status === "underpaid" ? (
                <Badge variant="destructive">
                  <Trans>Underpaid</Trans>
                </Badge>
              ) : order.status === "expired" ? (
                <Badge variant="secondary">
                  <Trans>Expired</Trans>
                </Badge>
              ) : null}
            </div>
            <h1 className="text-display font-medium tabular-nums">
              {formatBillingAmount(displayAmount, order.currency, locale)}
            </h1>
            {order.status === "underpaid" ? (
              <p className="text-body-sm text-muted-foreground">
                <Trans>Còn thiếu {remainingAmount.toLocaleString("vi-VN")} đ</Trans>
              </p>
            ) : (
              <p className="text-body-sm text-muted-foreground">
                <Trans>Bank transfer activates automatically after confirmation.</Trans>
              </p>
            )}
            {order.credit ? (
              <p
                data-testid="prepaid-payment-credit"
                className="text-body-sm text-muted-foreground"
              >
                <Trans>
                  {formatBillingAmount(order.credit, order.currency, locale)} off for the time left
                  on your current plan.
                </Trans>
              </p>
            ) : null}
            {order.startsAt ? (
              <p
                data-testid="prepaid-payment-starts"
                className="text-body-sm text-muted-foreground"
              >
                <Trans>
                  Starts {formatBillingDate(order.startsAt, locale)}, when your current plan ends.
                </Trans>
              </p>
            ) : order.endsTrial ? (
              <p
                data-testid="prepaid-payment-ends-trial"
                className="text-body-sm text-muted-foreground"
              >
                <Trans>Starts now. The rest of your free trial ends.</Trans>
              </p>
            ) : null}
          </CardHeader>

          <CardContent className="space-y-5">
            {order.status === "underpaid" ? (
              <div
                role="alert"
                className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-body-sm text-foreground"
              >
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="space-y-1">
                  <p className="font-medium">
                    <Trans>
                      We received{" "}
                      {formatBillingAmount(order.receivedAmount, order.currency, locale)} of{" "}
                      {formatBillingAmount(order.amount, order.currency, locale)}.
                    </Trans>
                  </p>
                  <p className="text-muted-foreground">
                    <Trans>
                      Transfer the remaining{" "}
                      {formatBillingAmount(remainingAmount, order.currency, locale)} with the same
                      transfer content below to activate your plan.
                    </Trans>
                  </p>
                </div>
              </div>
            ) : null}

            {order.status === "expired" ? (
              <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-body-sm">
                <p className="text-foreground">
                  <Trans>
                    This payment order has expired. If you already transferred, your plan will still
                    activate automatically once the transfer arrives.
                  </Trans>
                </p>
                {recreateOrder.error ? (
                  <p role="alert" className="text-destructive">
                    {errorText(recreateOrder.error, t`Could not create a new payment order`)}
                  </p>
                ) : null}
                <Button
                  type="button"
                  className="w-full"
                  disabled={recreateOrder.pending}
                  onClick={() => recreateOrder.run(order)}
                >
                  {recreateOrder.pending ? (
                    <Trans>Creating order…</Trans>
                  ) : (
                    <Trans>Create new payment order</Trans>
                  )}
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2.5">
                <div className="rounded-xl border border-border bg-white p-3 shadow-xs">
                  <img
                    src={order.payment.qrUrl}
                    alt={t`Bank transfer QR code`}
                    className="size-56 object-contain"
                  />
                </div>
                <p className="text-body-sm text-muted-foreground">
                  <Trans>Scan with any Vietnamese banking app</Trans>
                </p>
              </div>
            )}

            <div className="divide-y divide-border rounded-lg border border-border px-3.5">
              <TransferRow label={t`Bank`} value={order.payment.bankName} />
              <TransferRow
                label={t`Account number`}
                value={order.payment.accountNumber}
                mono
                copied={copiedField === "account"}
                onCopy={() => copyValue("account", order.payment.accountNumber)}
              />
              <TransferRow label={t`Account holder`} value={order.payment.accountHolder} />
              <TransferRow
                label={t`Amount`}
                value={formatBillingAmount(displayAmount, order.currency, locale)}
                mono
                copied={copiedField === "amount"}
                onCopy={() => copyValue("amount", String(displayAmount))}
              />
              <TransferRow
                label={t`Transfer content`}
                value={order.payment.transferContent}
                mono
                copied={copiedField === "content"}
                onCopy={() => copyValue("content", order.payment.transferContent)}
              />
            </div>

            {order.status !== "expired" && <CompanyInvoiceForm key={order.id} order={order} />}
            {order.status !== "expired" ? (
              <div className="flex items-center justify-between gap-2 text-body-sm text-muted-foreground">
                <span className="flex items-center gap-2">
                  <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  <Trans>Waiting for transfer confirmation…</Trans>
                </span>
                <span className="tabular-nums">
                  {new Date(order.expiresAt).toLocaleString(locale, {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
