import type { BillingByokCatalog, BillingSubscriptionSnapshot } from "@rakazo/adapter-kit";
import type { AnalyticsEvent, ByokInterval, ByokTier } from "@rakazo/contracts";
import {
  BYOK_TIERS,
  ByokTierSchema,
  byokTierPriceCents,
  prepaidTierTerms,
  SANDBOX_SIZE_HOURLY_COST_MICROS,
  sandboxAllowanceHours,
} from "@rakazo/contracts";
import type { BillingAccount } from "@rakazo/db";
import { effectiveBillingStatus, hasBillingAccess, needsBillingPortal } from "@rakazo/db";

/**
 * Only the own-key plan has a trial: credits are resold at cost. An organization that has
 * subscribed before, or was given a free own-key period, has had its trial, and so has its owner
 * when any organization of theirs has.
 */
export function byokTrialAvailable(
  account: { subscribedAt: Date | null } | null,
  credits: { byokFreeUntil: Date | null },
  ownerHadOne: boolean,
) {
  return !ownerHadOne && !account?.subscribedAt && !credits.byokFreeUntil;
}

type PlanTerms = Omit<Extract<AnalyticsEvent, { name: "checkout_opened" }>, "name">;

/** The plan a subscription bills, as analytics reports it; monthly credits include own-key. */
export function planTerms(live: BillingSubscriptionSnapshot): PlanTerms | null {
  if (live.creditAmountCents)
    return { plan: "credits", interval: "month", amountCents: live.creditAmountCents };
  if (live.byokPlan && live.byokPriceCents)
    return {
      plan: "own_key",
      tier: live.byokTier ?? "standard",
      interval: live.byokInterval ?? "month",
      amountCents: live.byokPriceCents,
    };
  return null;
}

/** Whether this sync is the one that records a subscription starting, trial or paid. */
export function subscriptionStarted(previous: BillingAccount, live: BillingSubscriptionSnapshot) {
  // A checkout whose first payment was still pending syncs as incomplete before it starts.
  return (
    hasBillingAccess(live.status) &&
    (live.subscriptionId !== previous.subscriptionId || previous.status === "incomplete")
  );
}

/** A subscriber keeps the own-key price they signed up at until the subscription ends. */
export function subscribedByokPrice(account: BillingAccount | null) {
  const status = effectiveBillingStatus(account);
  if (!account?.byokPriceCents || !(hasBillingAccess(status) || needsBillingPortal(status)))
    return null;
  const interval: ByokInterval = account.byokInterval === "year" ? "year" : "month";
  const tier = ByokTierSchema.catch("standard").parse(account.byokTier ?? "standard");
  return { cents: account.byokPriceCents, interval, tier };
}

/** Resolves the price of `tier` at `interval`, using the provider's catalog when supplied. */
export function catalogTierPrice(
  tier: ByokTier,
  interval: ByokInterval,
  catalog?: BillingByokCatalog | null,
): number | null {
  if (catalog) {
    const entry = catalog.tiers[tier];
    if (!entry) return null;
    return interval === "year" ? entry.annualAmount : entry.monthlyAmount;
  }
  return byokTierPriceCents(tier, interval);
}

/** The tiers on offer, in order; empty when the own-key plan is free. */
export function byokTierOffers(
  sizeChoice: boolean,
  hourMicros?: number,
  catalog?: BillingByokCatalog | null,
  prepaid = false,
) {
  if (prepaid && !catalog) return [];
  return ByokTierSchema.options.flatMap((tier) => {
    const monthlyPriceCents = catalogTierPrice(tier, "month", catalog);
    if (monthlyPriceCents === null) return [];
    const plan = prepaid ? prepaidTierTerms(tier) : null;
    if (prepaid && !plan) return [];
    const terms = plan ?? BYOK_TIERS[tier];
    return [
      {
        tier,
        name: terms.name,
        monthlyPriceCents,
        annualPriceCents: catalogTierPrice(tier, "year", catalog),
        computerSize: terms.computerSize,
        computerHours: sandboxAllowanceHours(terms.computerAllowanceCents, hourMicros),
        ...(plan && {
          hoursAtPlanSize: sandboxAllowanceHours(
            plan.computerAllowanceCents,
            SANDBOX_SIZE_HOURLY_COST_MICROS[plan.computerSize],
          ),
          memberLimit: plan.memberLimit,
          storageLimitBytes: plan.storageLimitBytes,
        }),
        ...(sizeChoice ? { computerSizeChoice: true as const } : {}),
      },
    ];
  });
}
