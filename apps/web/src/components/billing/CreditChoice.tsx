import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus, ByokInterval, ByokTier } from "@rakazo/contracts";
import {
  COMPUTER_SIZE_SPECS,
  DEFAULT_MONTHLY_CREDIT_AMOUNT,
  ModelCreditAmountSchema,
  PLAN_CURRENCY,
  PREPAID_PLAN_WORTH_MORE,
  prepaidContinuationAvailable,
} from "@rakazo/contracts";
import { subscribedTier } from "@rakazo/core";
import { formatBillingAmount, formatMonthlyPrice } from "@rakazo/i18n/billing";
import { isBillingUnavailable } from "@rakazo/i18n/user-error";
import { bestEffort } from "@rakazo/logging/best-effort";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  SectionHeading,
} from "@rakazo/ui-web";
import { Disclosure } from "@rakazo/ui-web/components/ui/disclosure";
import { cn } from "@rakazo/ui-web/lib/utils";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { botShareDestination } from "../../lib/auth/sign-in-next";
import { useSignOut } from "../../lib/auth/sign-out";
import { desktopBridge } from "../../lib/platform/desktop";
import type { RpcClient } from "../../lib/query/rpc";
import { rpc } from "../../lib/query/rpc";
import { errorCode } from "../../lib/query/user-error";
import { VNBOT_CATALOG_URL, VNBOT_CONTACT_URL, VNBOT_DOWNLOAD_URL } from "../../lib/vnbot-links";
import { AccountMenu } from "../account/AccountMenu";
import { InfoTooltip } from "../InfoTooltip";
import { VnbotWordmark } from "../VnbotWordmark";
import { PlanGifts, useCommerceBenefits } from "./Benefits";
import { ContinuePrepaid } from "./ContinuePrepaid";
import { DemoCheckout } from "./DemoCheckout";
import { PhoneTrialDialog, PhoneTrialTerms } from "./PhoneTrialDialog";
import type { CreditAmount } from "./PlanControls";
import { ByokIntervalToggle, CreditAmountSelect } from "./PlanControls";
import { planText } from "./plan-text";

/** A checked line on a plan, with more about it behind an info button when it needs it. */
type PlanFeature = string | { text: string; info: { label: string; text: string } };

/** One plan to choose: its name, price, what it includes and the button that picks it. */
function PlanCard({
  title,
  price,
  detail,
  features,
  action,
  commerce,
  highlighted = false,
}: {
  title: ReactNode;
  price: ReactNode;
  detail?: ReactNode;
  features: PlanFeature[];
  action: ReactNode;
  commerce?: ReactNode;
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
        {commerce !== undefined && (
          <SectionHeading variant="label">
            <Trans>What’s included</Trans>
          </SectionHeading>
        )}
        <ul className="space-y-3 text-body">
          {features.map((feature) => {
            const text = typeof feature === "string" ? feature : feature.text;
            return (
              <li key={text} className="flex gap-2">
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="text-pretty">{planText(text)}</span>
                {typeof feature === "string" ? null : (
                  <InfoTooltip label={feature.info.label}>{feature.info.text}</InfoTooltip>
                )}
              </li>
            );
          })}
        </ul>
        {commerce}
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
  billingEnabled,
}: {
  status: BillingStatus;
  client: RpcClient;
  dismissible?: boolean;
  onTrialStarted?: () => void;
  billingEnabled?: boolean;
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
  const tierChoice =
    !status.creditPurchasesEnabled && (status.byokTiers?.length ?? 0) >= (status.prepaid ? 1 : 2);
  const [amount, setAmount] = useState<CreditAmount>(DEFAULT_MONTHLY_CREDIT_AMOUNT);
  const [interval, setByokInterval] = useState<ByokInterval>(() =>
    (new URLSearchParams(window.location.search).get("interval") ??
      (status.prepaid && status.state === "active" ? status.byokInterval : "month")) === "year" &&
    status.byokTiers?.some((tier) => tier.annualPriceCents != null)
      ? "year"
      : "month",
  );
  const credit = formatBillingAmount(amount, "usd", i18n.locale);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkoutUnavailable, setCheckoutUnavailable] = useState(false);
  const unavailable =
    billingEnabled === false || checkoutUnavailable || (status.prepaid && !tierChoice);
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
    if (unavailable) return;
    setPending(true);
    setError(null);
    const terms = { interval, ...(tier ? { tier } : {}) };
    try {
      if (ownKey && status.prepaid && tier) {
        const order = await client.billing.createOrder({ tier, interval });
        const next = botShareDestination(new URLSearchParams(window.location.search).get("next"));
        go(
          `/billing/pay/${encodeURIComponent(order.id)}${next ? `?next=${encodeURIComponent(next)}` : ""}`,
        );
        return;
      }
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
      if (isBillingUnavailable(cause)) {
        setCheckoutUnavailable(true);
        return;
      }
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
      className={cn(
        "mx-auto flex min-h-dvh flex-col justify-center gap-8 px-6 py-12",
        status.prepaid ? "max-w-6xl" : "max-w-3xl",
      )}
    >
      {dismissible ? null : (
        <AccountMenu disabled={pending} signingOut={signingOut} onLogOut={() => void logOut()} />
      )}
      {!unavailable && prepaidContinuationAvailable(status) && (
        <ContinuePrepaid
          status={status}
          onPlans={() =>
            document.getElementById("prepaid-plan-options")?.scrollIntoView({ block: "start" })
          }
        />
      )}
      {unavailable ? (
        <p role="status" className="text-muted-foreground">
          <Trans>Billing is not available yet</Trans>
        </p>
      ) : tierChoice ? (
        <TierChoice
          client={client}
          status={status}
          interval={interval}
          onInterval={setByokInterval}
          pending={pending}
          current={
            dismissible && status.access && (!status.prepaid || status.state === "active")
              ? subscribedTier(status)?.tier
              : undefined
          }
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
      {phoneTrialOpen && !unavailable ? (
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
  client,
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
  client: RpcClient;
  onInterval: (interval: ByokInterval) => void;
  pending: boolean;
  /** The organization's tier when it already has the plan and opened this from the app. */
  current: ByokTier | undefined;
  onChoose: (tier: ByokTier) => void;
  onStartPhoneTrial: () => void;
}) {
  const { t, i18n } = useLingui();
  const commerce = useCommerceBenefits(client, Boolean(status.prepaid));
  const offers = commerce.data?.offers ?? [];
  const selectedPlan = new URLSearchParams(window.location.search).get("plan");
  const partners = offers.filter((item) => item.group === "partner");
  const tiers = status.byokTiers ?? [];
  const currency = status.price?.currency ?? PLAN_CURRENCY;
  const base = tiers.find((offer) => offer.annualPriceCents != null) ?? tiers[0]!;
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
            {status.prepaid ? (
              planText(t`Choose how your AI team works`)
            ) : (
              <Trans>Choose your VNBot plan</Trans>
            )}
          </h1>
          {status.prepaid && (
            <p className="flex flex-wrap gap-x-4 text-body text-muted-foreground">
              <span>
                <Trans>
                  Start free on your computer. Upgrade to VNBot Cloud to keep bots working when your
                  computer is off.
                </Trans>
              </span>
              <span>{planText(t`Pay by QR bank transfer`)}</span>
              <span>{t`No automatic charges`}</span>
            </p>
          )}
        </div>
        {base.monthlyPriceCents && base.annualPriceCents ? (
          <ByokIntervalToggle
            prepaid={status.prepaid}
            monthlyCents={base.monthlyPriceCents}
            annualCents={base.annualPriceCents}
            value={interval}
            onChange={onInterval}
          />
        ) : null}
      </div>
      {commerce.data?.demoPercent && (
        <p>
          <Trans>Launch offer</Trans>{" "}
          <Badge variant="outline">
            <Trans>Sample</Trans>
          </Badge>
          <span className="block">
            <Trans>
              {commerce.data.demoPercent}% off your first payment. Pay for 10 months with annual
              billing.
            </Trans>
          </span>{" "}
          {commerce.data.demoEndsAt && (
            <Trans>
              Until {i18n.date(new Date(commerce.data.demoEndsAt), { dateStyle: "medium" })}.
            </Trans>
          )}
        </p>
      )}
      {showPhoneTrial ? (
        <div
          data-testid="phone-trial-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3.5"
        >
          <p className="text-body text-foreground">
            <PhoneTrialTerms trialDays={trialDays} />
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={pending || !status.canManage}
            onClick={onStartPhoneTrial}
          >
            <Trans>Start trial</Trans>
          </Button>
        </div>
      ) : null}
      {status.prepaid ? (
        <>
          <div
            id="prepaid-plan-options"
            className="grid gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4"
          >
            <PlanCard
              commerce={<PlanGifts offers={offers} plan="free" />}
              title={t`Free`}
              detail={planText(t`Runs on your computer`)}
              price={
                <strong className="text-display">
                  {formatBillingAmount(0, currency, i18n.locale)}
                </strong>
              }
              features={[
                t`Bots run on your computer`,
                t`Use your existing AI subscription`,
                t`Community bot catalog`,
              ]}
              action={
                <Button
                  variant="outline"
                  render={<a href={VNBOT_DOWNLOAD_URL} />}
                >{t`Download the free app`}</Button>
              }
            />
            {tiers.map((offer) => {
              const team = offer.tier === "pro";
              const sample = commerce.data?.demoMonthlyVnd?.[team ? "team" : "starter"];
              const price = sample
                ? sample * (interval === "year" ? 10 : 1)
                : interval === "year"
                  ? offer.annualPriceCents
                  : offer.monthlyPriceCents;
              if (price === null) return null;
              const daily = Math.round(price / (interval === "year" ? 365 : 30) / 100) * 100;
              const members = offer.memberLimit;
              return (
                <PlanCard
                  key={offer.tier}
                  commerce={<PlanGifts offers={offers} plan={team ? "team" : "starter"} />}
                  highlighted={selectedPlan === "starter" ? !team : team}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {offer.name}
                      {selectedPlan === (team ? "team" : "starter") ? (
                        <Badge>
                          <Trans>Selected</Trans>
                        </Badge>
                      ) : (
                        team && (
                          <Badge>
                            <Trans context="plan card badge">Recommended</Trans>
                          </Badge>
                        )
                      )}
                    </span>
                  }
                  detail={planText(
                    team ? t`Sales and marketing teams` : t`Individuals and small teams`,
                  )}
                  price={
                    <div>
                      <strong className="text-heading2" data-plan-price>
                        {price.toLocaleString(i18n.locale)}đ
                      </strong>{" "}
                      {interval === "year" ? t`/ year` : t`/ month`}{" "}
                      {sample && (
                        <Badge variant="outline">
                          <Trans>Sample</Trans>
                        </Badge>
                      )}
                      <p className="text-muted-foreground">
                        {planText(t`≈ ${daily.toLocaleString(i18n.locale)} VND per day`)}
                      </p>
                    </div>
                  }
                  features={[
                    ...(team
                      ? [
                          t`Large cloud bot computer`,
                          t`All premium bot collections`,
                          t`A separate Space for each department`,
                        ]
                      : [
                          t`Cloud bot computer that runs even when your computer is off`,
                          t`Premium bot collections with official updates`,
                          t`Share bots with coworkers and students by link`,
                        ]),
                    ...(offer.storageLimitBytes != null
                      ? [t`${offer.storageLimitBytes / 1e9} GB storage allowance`]
                      : []),
                    ...(members ? [t`Up to ${members} people`] : []),
                  ]}
                  action={
                    commerce.data?.demoCoupon ? (
                      <DemoCheckout
                        client={client}
                        plan={team ? "team" : "starter"}
                        interval={interval}
                        coupon={commerce.data.demoCoupon}
                        enabled={Boolean(status.canPay ?? status.canManage)}
                      />
                    ) : (
                      <Button
                        variant={team ? "default" : "outline"}
                        disabled={
                          pending ||
                          commerce.isPending ||
                          commerce.isError ||
                          !(status.canPay ?? status.canManage)
                        }
                        onClick={() => onChoose(offer.tier)}
                      >
                        {offer.tier === current && interval === status.byokInterval
                          ? t`Renew ${offer.name}`
                          : t`Choose ${offer.name}`}
                      </Button>
                    )
                  }
                />
              );
            })}
            <PlanCard
              commerce={<PlanGifts offers={offers} plan="business" />}
              title={status.contactPlan?.name ?? t`Business`}
              detail={planText(t`For businesses`)}
              price={<strong className="text-heading2">{t`Contact us`}</strong>}
              features={[
                t`VNBot for teams on your infrastructure`,
                t`Bot collections for your workflows`,
                t`Seats and limits tailored to your needs`,
                t`Deployment support from AIKING`,
              ]}
              action={
                <Button
                  variant="outline"
                  render={<a href={VNBOT_CONTACT_URL} />}
                >{t`Contact AIKING`}</Button>
              }
            />
          </div>
          <footer className="space-y-2 text-body-sm text-muted-foreground">
            <SectionHeading>
              <Trans>Included with every plan</Trans>
            </SectionHeading>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <strong>
                  <Trans>Available to everyone</Trans>
                </strong>
                <ul>
                  <li>
                    <Trans>Free app</Trans>
                  </li>
                  <li>
                    <a className="underline" href={VNBOT_CATALOG_URL}>
                      <Trans>Community bot catalog</Trans>
                    </a>
                  </li>
                  <li>
                    <Trans>AIKING community</Trans>
                  </li>
                  <li>
                    <Trans>Vietnamese documentation</Trans>
                  </li>
                </ul>
              </div>
              <div>
                <strong>
                  <Trans>Paid plans also include</Trans>
                </strong>
                <ul>
                  <li>VNBot Cloud</li>
                  <li>
                    <Trans>Premium bot collections and official updates</Trans>
                  </li>
                  <li>
                    <Trans>Earlier access to new AIKING bot collections</Trans>
                  </li>
                </ul>
              </div>
              <div>
                <strong>
                  <Trans>Partner offers with eligibility requirements</Trans>
                </strong>
                {partners.length ? (
                  partners.map((item) => (
                    <Disclosure
                      key={item.title}
                      summary={
                        <>
                          <span>
                            {item.title}{" "}
                            {item.demo && (
                              <Badge variant="outline">
                                <Trans>Sample</Trans>
                              </Badge>
                            )}
                          </span>
                          <span className="block text-muted-foreground">
                            <Trans>See eligibility</Trans>
                          </span>
                        </>
                      }
                    >
                      {item.conditions}
                    </Disclosure>
                  ))
                ) : (
                  <p>
                    <Trans>No offers yet.</Trans>
                  </p>
                )}
              </div>
            </div>
            {status.hostedMedia?.status === "coming_soon" && (
              <p>
                <Trans>Voice, images and video with VNBot’s key are coming soon</Trans>
              </p>
            )}
            <Disclosure summary={t`Technical details`}>
              {tiers.map((offer) => {
                const spec = COMPUTER_SIZE_SPECS[offer.computerSize];
                return (
                  <p key={offer.tier} className="flex flex-wrap gap-x-3">
                    <span>{offer.name}</span>
                    <span>{t`${spec.vcpus} vCPU`}</span>
                    <span>{t`${spec.memoryGb} GB RAM`}</span>
                    {offer.storageLimitBytes != null && (
                      <span>{t`${offer.storageLimitBytes / 1e9} GB storage`}</span>
                    )}
                  </p>
                );
              })}
            </Disclosure>
          </footer>
        </>
      ) : (
        <>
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
              {[
                t`Bots and browser automation`,
                t`Scheduled routines`,
                t`Web, desktop and mobile`,
              ].map((feature) => (
                <li key={feature} className="flex items-center gap-1.5">
                  <Check aria-hidden className="size-4 shrink-0" />
                  {feature}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  );
}
