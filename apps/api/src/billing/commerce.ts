import type { BillingStatus, CommerceBenefits } from "@rakazo/contracts";
import { readCommerceConfig } from "@rakazo/contracts/commerce-config.server";

export async function commerceBenefits(status: BillingStatus | null): Promise<CommerceBenefits> {
  const { benefits, launchOffers } = await readCommerceConfig(true);
  const active = launchOffers.find((offer) => Date.parse(offer.endsAt) > Date.now());
  const offer =
    active ?? launchOffers.find((offer) => offer.coupon === status?.demoPioneer?.coupon);
  const plan =
    status?.prepaid &&
    status.state === "active" &&
    (status.byokTier === "standard" || status.byokTier === "pro")
      ? status.byokTier === "pro"
        ? "team"
        : "starter"
      : "free";
  return {
    plan,
    ...(status?.prepaid &&
      offer?.demo && {
        demoCoupon: offer.coupon,
        demoMonthlyVnd: offer.monthlyVnd,
        ...(active?.demo && {
          demoEndsAt: active.endsAt,
          demoPercent: active.firstPaymentDiscountPercent,
        }),
      }),
    ...(status?.demoPioneer && {
      pioneer: {
        gifts: status.demoPioneer.gifts,
        protectedUntil: status.demoPioneer.protectedUntil,
      },
    }),
    renewal:
      plan === "free" || status?.cancelAtPeriodEnd ? null : (status?.currentPeriodEndsAt ?? null),
    usagePercent: status?.computerUsagePercent ?? null,
    resetAt: status?.computerHoursResetAt ?? null,
    items: benefits.filter((item) => item.plans.includes(plan)),
    teamPreview:
      plan === "starter"
        ? benefits
            .filter(
              (item) =>
                item.group === "privilege" &&
                item.plans.includes("team") &&
                !item.plans.includes("starter"),
            )
            .map(({ id, title, description, demo }) => ({ id, title, description, demo }))
        : [],
    offers: benefits
      .filter((item) => item.group === "gift" || item.group === "partner")
      .map(({ title, plans, group, demo, conditions }) => ({
        title,
        plans,
        group,
        demo,
        conditions,
      })),
  };
}
