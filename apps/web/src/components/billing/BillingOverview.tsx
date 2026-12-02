import { t } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus, ByokTier } from "@rakazo/contracts";
import {
  byokTierChangeOffered,
  byokYearlySwitchSavings,
  COMPUTER_SIZE_SPECS,
  PLAN_CURRENCY,
  prepaidContinuationAvailable,
} from "@rakazo/contracts";
import { ownKeySubscriptionCents, subscribedTier, tierPriceCents } from "@rakazo/core";
import {
  billingDateLabel,
  formatBillingAmount,
  formatBillingDate,
  formatBillingPrice,
} from "@rakazo/i18n/billing";
import { computerLabel, computerName } from "@rakazo/i18n/computer-usage";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Skeleton,
} from "@rakazo/ui-web";
import { Disclosure } from "@rakazo/ui-web/components/ui/disclosure";
import { Progress, ProgressLabel, ProgressValue } from "@rakazo/ui-web/components/ui/progress";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { useState } from "react";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { useOrganizations } from "../../lib/spaces/organizations";
import { ContinuePrepaid } from "./ContinuePrepaid";
import { ByokTierSelect } from "./ModelCredits";
import { useBilling } from "./SubscriptionGate";

type TierOffer = NonNullable<BillingStatus["byokTiers"]>[number];

/**
 * One payment's receipt. The billing provider supplies these; until it does the panel passes
 * `null` and the history says so instead of guessing.
 */
export interface BillingInvoice {
  id: string;
  /** The number on the receipt, when the provider gives one. */
  number: string | null;
  issuedAt: string;
  amountMinor: number;
  receivedAmount?: number;
  currency: string;
  /** A bank-transfer order can also be partly paid or past its payment window. */
  status: "paid" | "pending" | "refunded" | "failed" | "underpaid" | "expired";
}

/**
 * The own-key plan's billing page for a deployment that sells no model credits, laid out like
 * the credits page: the plan with its price, date and controls, then how much of the computer
 * allowance is used, then the receipts.
 */
export function BillingOverview({
  status,
  invoices,
  refresh,
}: {
  status: BillingStatus;
  invoices: readonly BillingInvoice[] | null;
  refresh: () => Promise<void>;
}) {
  const { showPlans } = useBilling();
  return (
    <div data-testid="billing-overview" className="space-y-4">
      {prepaidContinuationAvailable(status) && (
        <ContinuePrepaid status={status} onPlans={showPlans} />
      )}
      <PlanSummary status={status} refresh={refresh} />
      {status.prepaid ? (
        <PrepaidUsage status={status} />
      ) : status.computerHoursLeft != null ? (
        <ComputerAllowance status={status} />
      ) : null}
      <InvoiceHistory invoices={invoices} />
    </div>
  );
}

function PrepaidUsage({ status }: { status: BillingStatus }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const storage = useQuery(queries.billing.storageUsage.queryOptions());
  const usage = storage.data;
  const compute = status.computerUsagePercent;
  const warning = usage?.limitBytes != null && usage.usedBytes >= usage.limitBytes * 0.8;
  return (
    <section className="space-y-4 rounded-xl border border-border p-5">
      {compute != null && (
        <Progress aria-label={t`Hạn mức bot làm việc tháng này`} value={Math.min(100, compute)}>
          <ProgressLabel>{t`Hạn mức bot làm việc tháng này`}</ProgressLabel>
          <span>{compute}%</span>
        </Progress>
      )}
      {usage?.limitBytes != null && (
        <Progress
          aria-label={t`Lưu trữ`}
          value={Math.min(100, (100 * usage.usedBytes) / usage.limitBytes)}
          className={warning ? "[&_[data-slot=progress-indicator]]:bg-warning" : undefined}
        >
          <ProgressLabel>{t`Lưu trữ`}</ProgressLabel>
          <ProgressValue>
            {() =>
              t`${(usage.usedBytes / 1e9).toLocaleString("vi-VN")} / ${(usage.limitBytes ?? 0) / 1e9} GB`
            }
          </ProgressValue>
        </Progress>
      )}
      {usage?.computerBytes != null && usage.fileBytes != null && (
        <p className="flex flex-wrap gap-x-3 text-body-sm text-muted-foreground">
          <span>{t`Máy bot ${(usage.computerBytes / 1e9).toLocaleString("vi-VN")} GB`}</span>
          <span>{t`File ${(usage.fileBytes / 1e9).toLocaleString("vi-VN")} GB`}</span>
        </p>
      )}
      {warning && <p className="text-warning">{t`Sắp đầy: xóa bớt file hoặc nâng gói`}</p>}
    </section>
  );
}

/** Only a state that needs attention is marked; a plan running normally shows its renewal date. */
function PlanStatusBadge({ status }: { status: BillingStatus }) {
  if (status.state === "past_due" || status.state === "unpaid")
    return (
      <Badge variant="destructive">
        <Trans>Payment due</Trans>
      </Badge>
    );
  if (status.state === "trialing")
    return (
      <Badge variant="secondary">
        <Trans>Trial</Trans>
      </Badge>
    );
  if (status.state === "active" && status.cancelAtPeriodEnd)
    return (
      <Badge className="bg-warning/10 text-warning">
        <Trans>Ending</Trans>
      </Badge>
    );
  if (status.state === "canceled")
    return (
      <Badge variant="outline">
        <Trans>Canceled</Trans>
      </Badge>
    );
  return null;
}

/** The tier's largest computer, as "8 vCPU and 16 GB RAM". */
function machineSpec(offer: TierOffer) {
  const { vcpus, memoryGb } = COMPUTER_SIZE_SPECS[offer.computerSize];
  return t`${vcpus} vCPU and ${memoryGb} GB RAM`;
}

function SubscribeLabel({ price }: { price: string }) {
  return <Trans>Subscribe for {price} / month</Trans>;
}

function PlanSummary({ status, refresh }: { status: BillingStatus; refresh: () => Promise<void> }) {
  const { i18n } = useLingui();
  const locale = i18n.locale || "en";
  const { showPlans } = useBilling();
  const expiry = status.state === "trialing" ? status.trialEndsAt : status.currentPeriodEndsAt;
  const days = expiry ? Math.max(0, Math.ceil((Date.parse(expiry) - Date.now()) / 86400000)) : null;
  const tiers = status.byokTiers ?? [];
  const tier = subscribedTier(status);
  const canChangePlan = status.canPay ?? status.canManage;
  const { organizations, activeOrganizationId } = useOrganizations();
  // Someone in several organizations needs to know which one this plan is for.
  const organizationName =
    organizations.length > 1
      ? organizations.find((organization) => organization.id === activeOrganizationId)?.name
      : undefined;
  const live = byokTierChangeOffered(status, canChangePlan);
  const interval = status.byokInterval ?? "month";
  const currency = status.price?.currency ?? PLAN_CURRENCY;
  const ownKeyCents = ownKeySubscriptionCents(status);
  const price = ownKeyCents
    ? formatBillingPrice({ amount: ownKeyCents, currency, interval, intervalCount: 1 }, locale)
    : null;
  const date = billingDateLabel(status, locale);
  const savings = byokYearlySwitchSavings(status, canChangePlan);
  const annualCents = tier ? tierPriceCents(tier, "year") : null;
  const [target, setTarget] = useState<TierOffer | null>(null);
  const [yearlyOpen, setYearlyOpen] = useState(false);
  const [checkoutTier, setCheckoutTier] = useState<ByokTier>(tier?.tier ?? "standard");
  const checkoutOffer = tiers.find((offer) => offer.tier === checkoutTier);
  const checkoutCents = checkoutOffer ? tierPriceCents(checkoutOffer, "month") : null;
  // Through the space the panel opened for; a checkout leaves for payment.
  const change = useSave({
    save: (work: (client: RpcClient) => Promise<void>, client) => work(client),
  });
  const targetName = target?.name;
  const targetCents = target ? tierPriceCents(target, interval) : null;

  return (
    <section aria-labelledby="billing-plan-heading" className="rounded-xl border border-border p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="billing-plan-heading"
          className="flex items-center gap-2 text-body text-muted-foreground"
        >
          {status.prepaid ? (
            <Trans>Gói và thanh toán</Trans>
          ) : (
            <Trans>Your subscription or API key</Trans>
          )}
          {tier && price ? (
            <Badge variant="outline" className="bg-background text-foreground">
              {tier.name}
            </Badge>
          ) : null}
        </h3>
        <PlanStatusBadge status={status} />
      </div>
      {organizationName ? (
        <p data-testid="billing-organization" className="mt-1 text-body-sm text-muted-foreground">
          <Trans>Gói của {organizationName}</Trans>
        </p>
      ) : null}
      <p className="mt-2 text-display font-medium tabular-nums">
        {price ?? <Trans>No plan yet</Trans>}
      </p>
      {status.prepaid && days != null && (
        <p>
          <Trans>Còn {days} ngày</Trans>
        </p>
      )}
      {status.prepaid && (
        <Button variant="outline" onClick={showPlans}>
          <Trans>Xem gói</Trans>
        </Button>
      )}
      {date ? <p className="mt-2 text-body text-muted-foreground">{date}</p> : null}
      {tier && price ? (
        <p className="mt-2 text-body text-muted-foreground">{machineSpec(tier)}</p>
      ) : null}
      {canChangePlan ? (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {status.prepaid && live && tier ? (
            <Button
              disabled={change.pending}
              onClick={() =>
                change.run(async (client) => {
                  const order = await client.billing.createOrder({
                    tier: tier.tier,
                    interval,
                  });
                  window.location.assign(`/billing/pay/${encodeURIComponent(order.id)}`);
                })
              }
            >
              <Trans>Gia hạn</Trans>
            </Button>
          ) : null}
          {live && tier ? (
            <ByokTierSelect
              tiers={tiers}
              interval={interval}
              value={tier.tier}
              disabled={change.pending}
              currency={currency}
              summarize={machineSpec}
              onChange={(offer) => {
                if (offer.tier !== tier.tier) setTarget(offer);
              }}
            />
          ) : (
            <>
              {tiers.length > 1 ? (
                <ByokTierSelect
                  tiers={tiers}
                  interval="month"
                  value={checkoutTier}
                  disabled={change.pending}
                  currency={currency}
                  summarize={machineSpec}
                  onChange={(offer) => setCheckoutTier(offer.tier)}
                />
              ) : null}
              {checkoutCents ? (
                <Button
                  disabled={change.pending}
                  onClick={() =>
                    change.run(async (client) => {
                      if (status.prepaid) {
                        const order = await client.billing.createOrder({
                          tier: checkoutTier,
                          interval: "month",
                        });
                        window.location.assign(`/billing/pay/${encodeURIComponent(order.id)}`);
                        return;
                      }
                      const { url } = await client.billing.checkout({
                        interval: "month",
                        tier: checkoutTier,
                      });
                      window.location.assign(url);
                    })
                  }
                >
                  <SubscribeLabel price={formatBillingAmount(checkoutCents, currency, locale)} />
                </Button>
              ) : null}
            </>
          )}
          {savings !== null ? (
            <Button
              variant="secondary"
              disabled={change.pending}
              onClick={() => setYearlyOpen(true)}
            >
              <Trans>Switch to yearly</Trans>
              <span className="text-success">−{savings}%</span>
            </Button>
          ) : null}
        </div>
      ) : null}
      {change.error ? (
        <p role="alert" className="mt-3 text-body text-destructive">
          <Trans>Could not change the plan</Trans>
        </p>
      ) : null}
      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Switch to {targetName}?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {status.prepaid ? (
                <Trans>
                  Pay by bank transfer to switch to {targetName}. Your new period extends from your
                  current expiry date.
                </Trans>
              ) : (targetCents ?? 0) > (ownKeyCents ?? 0) ? (
                <Trans>The new plan starts now; you pay the difference for this period.</Trans>
              ) : (
                <Trans>The unused difference is credited to your next invoice.</Trans>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <Trans>Cancel</Trans>
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={change.pending}
              onClick={() =>
                change.run(async (client) => {
                  const next = target?.tier;
                  setTarget(null);
                  if (!next) return;
                  if (status.prepaid) {
                    const order = await client.billing.createOrder({
                      tier: next,
                      interval,
                    });
                    window.location.assign(`/billing/pay/${encodeURIComponent(order.id)}`);
                    return;
                  }
                  await client.billing.changeTier({ tier: next });
                  await refresh();
                })
              }
            >
              {status.prepaid ? <Trans>Continue to payment</Trans> : <Trans>Switch</Trans>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={yearlyOpen} onOpenChange={setYearlyOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Switch to yearly?</Trans>
            </AlertDialogTitle>
            {annualCents ? (
              <AlertDialogDescription>
                {status.prepaid ? (
                  <PrepaidYearlyPrice price={formatBillingAmount(annualCents, currency, locale)} />
                ) : (
                  <YearlyPrice price={formatBillingAmount(annualCents, currency, locale)} />
                )}
              </AlertDialogDescription>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <Trans>Cancel</Trans>
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={change.pending}
              onClick={() =>
                change.run(async (client) => {
                  setYearlyOpen(false);
                  if (status.prepaid && tier) {
                    const order = await client.billing.createOrder({
                      tier: tier.tier,
                      interval: "year",
                    });
                    window.location.assign(`/billing/pay/${encodeURIComponent(order.id)}`);
                    return;
                  }
                  await client.billing.switchToYearly();
                  await refresh();
                })
              }
            >
              {status.prepaid ? <Trans>Continue to payment</Trans> : <Trans>Switch</Trans>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function YearlyPrice({ price }: { price: string }) {
  return <Trans>Your plan becomes {price} / year.</Trans>;
}

function PrepaidYearlyPrice({ price }: { price: string }) {
  return <Trans>Pay {price} by bank transfer to extend your plan for one year.</Trans>;
}

/** Share of `part` in `whole`, as a whole percent within 0–100. */
function percent(part: number, whole: number) {
  if (whole <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((part / whole) * 100)));
}

/**
 * Rakazo's computer hours card, as a share left, which reads the same at any computer size: hours are
 * an accounting unit people do not think in. The whole is what is used plus what is left.
 */
function ComputerAllowance({ status }: { status: BillingStatus }) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const usage = useQuery(queries.billing.computerUsage.queryOptions());
  const left = status.computerHoursLeft ?? 0;
  const computers = usage.data?.computers ?? [];
  const used =
    computers.reduce((sum, computer) => sum + computer.hours, 0) + (usage.data?.otherHours ?? 0);
  const whole = used + left;
  const leftPercent = 100 - percent(used, whole);
  const resets = status.computerHoursResetAt
    ? formatBillingDate(status.computerHoursResetAt, i18n.locale || "en")
    : null;

  return (
    <section
      aria-labelledby="billing-usage-heading"
      className="rounded-xl border border-border p-5"
    >
      <h3 id="billing-usage-heading" className="text-body text-muted-foreground">
        <Trans>Computer allowance left</Trans>
      </h3>
      {usage.data ? (
        <p className="mt-2 text-display font-medium tabular-nums">{leftPercent}%</p>
      ) : usage.isError ? null : (
        <Skeleton className="mt-2 h-9 w-32" />
      )}
      {resets ? (
        <p className="mt-2 text-body text-muted-foreground">
          <Trans>Resets {resets}</Trans>
        </p>
      ) : null}
      {usage.isError ? (
        <p role="alert" className="mt-3 text-body text-destructive">
          <Trans>Could not load computer usage</Trans>
        </p>
      ) : computers.length > 0 ? (
        <Disclosure className="mt-3" summaryClassName="text-body" summary={t`By computer`}>
          <dl className="mt-2 divide-y divide-border text-body">
            {computers.map((computer) => (
              <div key={computer.id} className="flex justify-between gap-4 py-2">
                <dt className="min-w-0 break-words">
                  {computer.scope === "dedicated" && computer.botName
                    ? computerLabel("dedicated", computer.botName)
                    : computerName(computer)}
                </dt>
                <dd className="shrink-0 text-muted-foreground tabular-nums">
                  {percent(computer.hours, whole)}%
                </dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      ) : null}
    </section>
  );
}

/** A paid receipt is the normal case and carries no mark; the others say what happened. */
function InvoiceStatus({ status }: { status: BillingInvoice["status"] }) {
  if (status === "paid") return null;
  if (status === "pending")
    return (
      <Badge className="bg-warning/10 text-warning">
        <Trans>Pending</Trans>
      </Badge>
    );
  if (status === "refunded")
    return (
      <Badge variant="outline">
        <Trans>Refunded</Trans>
      </Badge>
    );
  if (status === "underpaid")
    return (
      <Badge className="bg-warning/10 text-warning">
        <Trans>Underpaid</Trans>
      </Badge>
    );
  if (status === "expired")
    return (
      <Badge variant="outline">
        <Trans>Expired</Trans>
      </Badge>
    );
  return (
    <Badge variant="destructive">
      <Trans>Failed</Trans>
    </Badge>
  );
}

function InvoiceHistory({ invoices }: { invoices: readonly BillingInvoice[] | null }) {
  const { i18n } = useLingui();
  const locale = i18n.locale || "en";
  return (
    <section
      aria-labelledby="billing-invoices-heading"
      className="rounded-xl border border-border p-5"
    >
      <h3 id="billing-invoices-heading" className="text-body text-muted-foreground">
        <Trans>Invoices</Trans>
      </h3>
      {invoices && invoices.length > 0 ? (
        <ul className="mt-2 divide-y divide-border">
          {invoices.map((invoice) => {
            const date = new Date(invoice.issuedAt).toLocaleDateString(locale, {
              day: "numeric",
              month: "short",
              year: "numeric",
            });
            const amount = formatBillingAmount(invoice.amountMinor, invoice.currency, locale);
            return (
              // Amount over status on the right keeps one line per receipt at phone width.
              <li key={invoice.id} className="flex items-center gap-3 py-3 text-body">
                <div className="min-w-0 flex-1">
                  <p className="tabular-nums">{date}</p>
                  {invoice.number ? (
                    <p className="truncate text-body-sm text-muted-foreground">{invoice.number}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <p className="tabular-nums">{amount}</p>
                  {invoice.status === "underpaid" && invoice.receivedAmount != null ? (
                    <a
                      className="text-warning underline"
                      href={`/billing/pay/${encodeURIComponent(invoice.id)}`}
                    >
                      <Trans>
                        Còn thiếu{" "}
                        {(invoice.amountMinor - invoice.receivedAmount).toLocaleString("vi-VN")} đ
                      </Trans>
                    </a>
                  ) : (
                    <InvoiceStatus status={invoice.status} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-3 flex items-center gap-3 text-body text-muted-foreground">
          <FileText aria-hidden className="size-4 shrink-0" />
          <p>
            {invoices ? (
              <Trans>No invoices yet.</Trans>
            ) : (
              <Trans>Invoices appear here after each payment.</Trans>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
