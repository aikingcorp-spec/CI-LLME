import type { BillingSubscriptionSnapshot, ProductAnalytics } from "@rakazo/adapter-kit";
import type { BillingAccount, PrismaClient } from "@rakazo/db";
import { needsBillingPortal } from "@rakazo/db";
import { planTerms, subscriptionStarted } from "./byok-terms.js";
import { trialOutcome } from "./trial-outcome.js";

export function createBillingAnalytics(deps: {
  prisma: PrismaClient;
  analytics?: ProductAnalytics;
  ownerUserId: (organizationId: string) => Promise<string | undefined>;
}) {
  const { prisma, analytics, ownerUserId } = deps;

  return {
    async reportCancellation(previous: BillingAccount, live: BillingSubscriptionSnapshot) {
      if (
        !analytics ||
        !(live.cancellationReason || live.cancellationComment) ||
        (live.cancellationReason === (previous.cancellationReason ?? undefined) &&
          live.cancellationComment === (previous.cancellationComment ?? undefined))
      )
        return;
      const owner = await ownerUserId(previous.organizationId);
      if (!owner) return;
      analytics.capture(owner, {
        name: "subscription_cancel_feedback",
        ...(live.cancellationReason ? { reason: live.cancellationReason } : {}),
        commented: Boolean(live.cancellationComment),
      });
    },

    /**
     * Reports a new subscription, or how its trial ended, when a sync records it. A trial's charge
     * is collected after the subscription turns active, so the trial ends for reporting once that
     * charge is paid or the subscription stops being active. Concurrent syncs can both see the
     * change, so each event carries the subscription and a time from its snapshot, which the
     * analytics provider deduplicates on.
     */
    async reportPlanChange(previous: BillingAccount, live: BillingSubscriptionSnapshot) {
      const same = live.subscriptionId === previous.subscriptionId;
      const started = subscriptionStarted(previous, live);
      const converted = same ? trialOutcome(previous, live) : null;
      const trialEnded = converted !== null;
      const terms = planTerms(live);
      if (!analytics || !terms || !(started || trialEnded)) return;
      const owner = await ownerUserId(previous.organizationId);
      if (!owner) return;
      // A payment that settles a failed first charge is a second report for the same subscription,
      // so it gets its own identity instead of being deduplicated against the first.
      const settled = converted === true && needsBillingPortal(previous.status);
      const at =
        (started ? live.currentPeriodStartsAt : settled ? live.paidAt : live.trialEndsAt) ??
        new Date();
      analytics.capture(
        owner,
        started
          ? { name: "subscription_started", ...terms, trial: live.status === "trialing" }
          : { name: "trial_ended", ...terms, converted: converted === true },
        { id: settled ? `${live.subscriptionId}:settled` : live.subscriptionId, at },
      );
    },

    /**
     * The outcome of choosing credits with none on the account: the purchase that funds it.
     * Only an owner whose latest try at connecting a first model was that choice is counted,
     * once. It lands from the payment provider, so no app is named.
     */
    async reportCreditsConnected(organizationId: string) {
      if (!analytics) return;
      const waiting = await prisma.user.findFirst({
        where: {
          pendingCreditsConnect: { not: null },
          members: { some: { organizationId, role: { contains: "owner" } } },
        },
        select: { id: true, pendingCreditsConnect: true },
      });
      const attempt = waiting?.pendingCreditsConnect;
      if (!waiting || !attempt) return;
      const taken = await prisma.user.updateMany({
        where: { id: waiting.id, pendingCreditsConnect: attempt },
        data: { pendingCreditsConnect: null },
      });
      if (taken.count === 1)
        analytics.capture(waiting.id, { name: "model_connected", method: "credits", attempt });
    },
  };
}
