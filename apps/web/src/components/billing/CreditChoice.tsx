import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus, ByokInterval, ByokTier } from "@rakazo/contracts";
import {
  COMPUTER_SIZE_SPECS,
  DEFAULT_MONTHLY_CREDIT_AMOUNT,
  ModelCreditAmountSchema,
  PLAN_CURRENCY,
  PREPAID_PLAN_WORTH_MORE,
} from "@rakazo/contracts";
import { subscribedTier } from "@rakazo/core";
import { formatBillingAmount, formatMonthlyPrice } from "@rakazo/i18n/billing";
import { bestEffort } from "@rakazo/logging/best-effort";
import { Badge, Button, Card, CardContent, CardFooter, CardHeader } from "@rakazo/ui-web";
import { cn } from "@rakazo/ui-web/lib/utils";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useSignOut } from "../../lib/auth/sign-out";
import { desktopBridge } from "../../lib/platform/desktop";
import type { RpcClient } from "../../lib/query/rpc";
import { rpc } from "../../lib/query/rpc";
import { errorCode } from "../../lib/query/user-error";
import { AccountMenu } from "../account/AccountMenu";
import { InfoTooltip } from "../InfoTooltip";
import { VnbotWordmark } from "../VnbotWordmark";
import { PhoneTrialDialog } from "./PhoneTrialDialog";
import type { CreditAmount } from "./PlanControls";
import { ByokIntervalToggle, CreditAmountSelect } from "./PlanControls";

/** A checked line on a plan, with more about it behind an info button when it needs it. */
type PlanFeature = string | { text: string; info: { label: string; text: string } };

/** One plan to choose: its name, price, what it includes and the button that picks it. */
function PlanCard({
  title,
  price,
  detail,
  features,
  action,
  highlighted = false,
}: {
  title: ReactNode;
  price: ReactNode;
  detail?: ReactNode;
  features: PlanFeature[];
  action: ReactNode;
  highlighted?: boolean;
}) {
  return (
    <Card
      className={
        highlighted
          ? "bg-primary/10 shadow-primary/25 shadow-xl ring-2 ring-primary dark:bg-primary/15 [&_[data-plan-price]]:text-primary"
          : undefined
      }
    >
      <CardHeader>
        <h2 className="text-heading3 font-medium">{title}</h2>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {price}
        {detail ? <p className="text-body text-muted-foreground">{detail}</p> : null}
        <ul className="space-y-3 text-body">
          {features.map((feature) => {
            const text = typeof feature === "string" ? feature : feature.text;
            return (
              <li key={text} className="flex gap-2">
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span>{text}</span>
                {typeof feature === "string" ? null : (
                  <InfoTooltip label={feature.info.label}>{feature.info.text}</InfoTooltip>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
      <CardFooter className="border-t-0 bg-transparent">{action}</CardFooter>
    </Card>
  );
}

/** "$12 / month", the way a plan card shows its price. */
function MonthlyPrice({ cents, currency = "usd" }: { cents: number; currency?: string }) {
  const { i18n } = useLingui();
  return (
    <p className="flex items-baseline gap-1">
      <span data-plan-price className="text-display font-medium tracking-tight">
        {formatBillingAmount(cents, currency, i18n.locale)}
      </span>
      <span className="text-body text-muted-foreground">
        <Trans>/ month</Trans>
      </span>
    </p>
  );
}

export function CreditChoice({
  status,
  client,
  dismissible = false,
  onTrialStarted,
}: {
  status: BillingStatus;
  client: RpcClient;
  dismissible?: boolean;
  onTrialStarted?: () => void;
}) {
  const { t, i18n } = useLingui();
  const features = [
    t`Bots and browser automation`,
    t`Scheduled routines`,
    t`Web, desktop and mobile`,
  ];
  const trialDays = status.trialDays;
  // A deployment that sells no model credits offers only the own-key plan, so it shows one card
  // per tier instead of the own-key and credits pair.
  const tierChoice = !status.creditPurchasesEnabled && (status.byokTiers?.length ?? 0) > 1;
  const [amount, setAmount] = useState<CreditAmount>(DEFAULT_MONTHLY_CREDIT_AMOUNT);
  const [interval, setByokInterval] = useState<ByokInterval>("month");
  const credit = formatBillingAmount(amount, "usd", i18n.locale);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phoneTrialOpen, setPhoneTrialOpen] = useState(false);
  const { logOut, signingOut } = useSignOut("/sign-in", setError);
  // A choice that answers after the plans were closed must not leave the app.
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  function go(url: string) {
    if (!closed.current) window.location.assign(url);
  }
  // Reported once, as first shown, and only when required: opened from the app it is not a
  // first plan choice.
  useEffect(() => {
    if (dismissible) return;
    void bestEffort(
      "report the plans screen",
      Promise.resolve().then(() =>
        rpc.analytics.screen({
          screen: "plans",
          surface: desktopBridge() ? "desktop" : "web",
        }),
      ),
    );
  }, []);
  async function choose(ownKey: boolean, tier?: ByokTier) {
    setPending(true);
    setError(null);
    const terms = { interval, ...(tier ? { tier } : {}) };
    try {
      if (ownKey && status.byokFreeUntil) {
        go((await client.billing.checkout(terms)).url);
      } else if (ownKey) {
        const { url } = await client.billing.selectFunding({ funding: "byok", ...terms });
        go(url ?? "/onboarding");
      } else {
        const { url } = await client.billing.purchaseCredits({
          amountCents: amount,
          monthly: true,
        });
        go(url);
      }
    } catch (cause) {
      setError(
        errorCode(cause) === PREPAID_PLAN_WORTH_MORE
          ? t`Your current plan is worth more than this one. Choose a yearly plan, or switch when it ends.`
          : t`Could not open billing`,
      );
    } finally {
      // Desktop opens the URL in the system browser and this page stays, so re-enable.
      setPending(false);
    }
  }
  return (
    <div
      data-testid="billing-paywall"
      className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-6 py-12"
    >
      {dismissible ? null : (
        <AccountMenu disabled={pending} signingOut={signingOut} onLogOut={() => void logOut()} />
      )}
      {tierChoice ? (
        <TierChoice
          status={status}
          interval={interval}
          onInterval={setByokInterval}
          pending={pending}
          current={dismissible && status.access ? subscribedTier(status)?.tier : undefined}
          onChoose={(tier) => void choose(true, tier)}
          onStartPhoneTrial={() => setPhoneTrialOpen(true)}
        />
      ) : (
        <>
          <h1 className="text-heading1 font-medium">
            <Trans>Choose how to use VNBot</Trans>
          </h1>
          <div className="grid gap-4 min-[480px]:grid-cols-2">
            <PlanCard
              title={<Trans>Your subscription or API key</Trans>}
              price={
                status.byokPriceCents && status.byokAnnualPriceCents ? (
                  <div className="flex h-12 items-center justify-between gap-3">
                    <MonthlyPrice
                      cents={
                        interval === "year"
                          ? Math.round(status.byokAnnualPriceCents / 12)
                          : status.byokPriceCents
                      }
                    />
                    <ByokIntervalToggle
                      monthlyCents={status.byokPriceCents}
                      annualCents={status.byokAnnualPriceCents}
                      value={interval}
                      onChange={setByokInterval}
                    />
                  </div>
                ) : (
                  <p className="flex h-12 items-center text-display font-medium tracking-tight">
                    {status.byokPriceCents ? (
                      formatMonthlyPrice(status.byokPriceCents, i18n.locale)
                    ) : (
                      <Trans>Free</Trans>
                    )}
                  </p>
                )
              }
              detail={<Trans>Works with your ChatGPT or Claude plan.</Trans>}
              features={features}
              action={
                <Button
                  className="w-full bg-background dark:bg-transparent"
                  variant="outline"
                  disabled={pending || !status.canManage}
                  aria-label={
                    status.byokPriceCents && !status.trialAvailable
                      ? t`Subscribe with your own AI`
                      : undefined
                  }
                  onClick={() => void choose(true)}
                >
                  {!status.byokPriceCents ? (
                    <Trans>Connect my own</Trans>
                  ) : status.trialAvailable ? (
                    <Trans>Start {trialDays}-day free trial</Trans>
                  ) : (
                    <Trans>Subscribe</Trans>
                  )}
                </Button>
              }
            />
            <PlanCard
              title={<Trans>Credits</Trans>}
              price={
                <CreditAmountSelect
                  monthly
                  value={amount}
                  onChange={(next) => setAmount(ModelCreditAmountSchema.parse(next))}
                />
              }
              detail={<Trans>All {credit} goes to model usage.</Trans>}
              features={[...features, t`Models at provider cost`]}
              action={
                <Button
                  className="w-full"
                  disabled={pending || !status.canManage || !status.creditPurchasesEnabled}
                  aria-label={t`Subscribe to credits`}
                  onClick={() => void choose(false)}
                >
                  <Trans>Subscribe</Trans>
                </Button>
              }
            />
          </div>
        </>
      )}
      {error ? (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      ) : null}
      {phoneTrialOpen ? (
        <PhoneTrialDialog
          open={phoneTrialOpen}
          onOpenChange={setPhoneTrialOpen}
          trialDays={trialDays}
          client={client}
          onGranted={() => {
            if (onTrialStarted) onTrialStarted();
            else go("/onboarding");
          }}
        />
      ) : null}
    </div>
  );
}

/** The tier marked as the one to pick when the organization has none yet. */
const RECOMMENDED_TIER: ByokTier = "pro";

/**
 * The own-key plan's tiers side by side. Each card names only what sets the tier apart (its
 * computer and allowance); what every tier includes is listed once under the cards.
 */
function TierChoice({
  status,
  interval,
  onInterval,
  pending,
  current,
  onChoose,
  onStartPhoneTrial,
}: {
  status: BillingStatus;
  interval: ByokInterval;
  onInterval: (interval: ByokInterval) => void;
  pending: boolean;
  /** The organization's tier when it already has the plan and opened this from the app. */
  current: ByokTier | undefined;
  onChoose: (tier: ByokTier) => void;
  onStartPhoneTrial: () => void;
}) {
  const { t, i18n } = useLingui();
  const tiers = status.byokTiers ?? [];
  const currency = status.price?.currency ?? PLAN_CURRENCY;
  const base = tiers[0]!;
  const yearly = tiers.every((offer) => offer.annualPriceCents !== null);
  const trialDays = status.trialDays;
  const showPhoneTrial =
    Boolean(status.prepaid) &&
    Boolean(status.phoneTrialRequired) &&
    status.trialAvailable &&
    current === undefined;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-4 flex items-center gap-2.5">
            <img src="/icon-192.png" alt="" className="size-8 rounded-lg" />
            <VnbotWordmark variant="wordmark" className="h-6 w-auto" />
          </div>
          <h1 className="text-heading1 font-medium">
            <Trans>Choose your VNBot plan</Trans>
          </h1>
        </div>
        {yearly && base.monthlyPriceCents && base.annualPriceCents ? (
          <ByokIntervalToggle
            monthlyCents={base.monthlyPriceCents}
            annualCents={base.annualPriceCents}
            value={interval}
            onChange={onInterval}
          />
        ) : null}
      </div>
      {showPhoneTrial ? (
        <div
          data-testid="phone-trial-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3.5"
        >
          <div className="space-y-0.5">
            <p className="text-body font-medium text-foreground">
              <Trans>Try VNBot free for {trialDays} days</Trans>
            </p>
            <p className="text-body-sm text-muted-foreground">
              <Trans>No card required. Verify your phone number to start immediately.</Trans>
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={pending || !status.canManage}
            onClick={onStartPhoneTrial}
          >
            <Trans>Start {trialDays}-day free trial</Trans>
          </Button>
        </div>
      ) : null}
      <div className="grid gap-3 min-[480px]:grid-cols-2">
        {tiers.map((offer) => {
          const { vcpus, memoryGb } = COMPUTER_SIZE_SPECS[offer.computerSize];
          const multiple = base.computerHours
            ? Math.round(offer.computerHours / base.computerHours)
            : 1;
          const annual = interval === "year" ? offer.annualPriceCents : null;
          const yearPrice = annual ? formatBillingAmount(annual, currency, i18n.locale) : "";
          const monthly = annual ? Math.round(annual / 12) : offer.monthlyPriceCents;
          const recommended = offer.tier === RECOMMENDED_TIER && current === undefined;
          const name = offer.name;
          const baseName = base.name;
          return (
            <PlanCard
              key={offer.tier}
              highlighted={recommended}
              title={
                <span className="flex items-center justify-between gap-2">
                  {name}
                  {offer.tier === current ? (
                    <Badge variant="secondary">
                      <Trans>Current plan</Trans>
                    </Badge>
                  ) : recommended ? (
                    <Badge>
                      <Trans context="plan card badge">Recommended</Trans>
                    </Badge>
                  ) : null}
                </span>
              }
              price={
                monthly ? (
                  <div>
                    <MonthlyPrice cents={monthly} currency={currency} />
                    {annual ? (
                      <p className="text-body-sm text-muted-foreground">
                        <Trans>Billed {yearPrice} once a year</Trans>
                      </p>
                    ) : null}
                  </div>
                ) : null
              }
              features={[
                t`Cloud computer with ${vcpus} vCPU and ${memoryGb} GB RAM`,
                multiple > 1
                  ? t`${multiple}× the ${baseName} computer allowance`
                  : t`Computer allowance for everyday work`,
              ]}
              action={
                <Button
                  className={cn("w-full", !recommended && "bg-background dark:bg-transparent")}
                  variant={recommended ? "default" : "outline"}
                  disabled={pending || !status.canManage || offer.tier === current}
                  aria-label={t`Subscribe to ${name}`}
                  onClick={() => onChoose(offer.tier)}
                >
                  {status.trialAvailable && !status.prepaid ? (
                    <Trans>Start {trialDays}-day free trial</Trans>
                  ) : (
                    <Trans>Subscribe</Trans>
                  )}
                </Button>
              }
            />
          );
        })}
      </div>
      <div className="text-body-sm text-muted-foreground">
        <p className="font-medium text-foreground">
          <Trans>Every plan includes</Trans>
        </p>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {[t`Bots and browser automation`, t`Scheduled routines`, t`Web, desktop and mobile`].map(
            (feature) => (
              <li key={feature} className="flex items-center gap-1.5">
                <Check aria-hidden className="size-4 shrink-0" />
                {feature}
              </li>
            ),
          )}
        </ul>
      </div>
    </>
  );
}
