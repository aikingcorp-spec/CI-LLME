import { ORPCError } from "@orpc/server";
import type {
  BillingByokCatalog,
  BillingByokPlan,
  BillingPrice,
  BillingProvider,
  BillingSubscriptionSnapshot,
  BillingSubscriptionStatus,
  JobPublisher,
  MediaGenerationProvider,
  PartnerProgram,
  PhoneVerificationSender,
  ProductAnalytics,
  RealtimeFanout,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import {
  BillingCheckoutCompletedError,
  BillingCustomerNotFoundError,
  BillingNoMonthlyCreditsError,
  BillingPaymentNotCompletedError,
} from "@rakazo/adapter-kit";
import {
  holdsBillingSubscription,
  mediaBalance,
  mediaWithinAllowance,
  sandboxAllowance,
  sandboxDisplayedHourMicros,
  sandboxHoursLeft,
  sandboxKindCapabilities,
} from "@rakazo/adapters";
import type { Actor, BillingStatus, ByokInterval, ByokTier } from "@rakazo/contracts";
import {
  BYOK_TIERS,
  byokTierPriceCents,
  INVITED_TRIAL_WEEKS,
  PREPAID_HOSTED_MEDIA,
  prepaidTierTerms,
  SANDBOX_SIZE_HOURLY_COST_MICROS,
  TRIAL_DAYS,
} from "@rakazo/contracts";
import { ClientError, retry } from "@rakazo/core";
import type { BillingAccount, PrismaClient } from "@rakazo/db";
import {
  billingAccountForOrganization,
  byokFreeUntil,
  createBillingAccount,
  creditAccount,
  effectiveBillingStatus,
  expireModelCredits,
  extendByokTrialCheckout,
  hasBillingAccess,
  hasModelAccess,
  isOwnerRole,
  MICROS_PER_DOLLAR,
  needsBillingPortal,
  organizationForMember,
  organizationOwnerHadTrial,
  organizationRole,
  organizationSeatCount,
  ownedBillingAccounts,
  personalOrganizationIds,
  prepaidRetentionEndsAt,
  publishOrganizationChange,
  releaseByokTrialCheckout,
  releaseByokTrialCheckouts,
  replaceBillingCustomer,
  reserveByokTrialCheckout,
  syncBillingSnapshot,
  syncCreditPurchases,
  unexpiredCreditAccount,
} from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import { applyAccessGrants } from "../auth/access-grants.js";
import type { ScheduleLifecycleEmail } from "../email/lifecycle-email.js";
import { createBillingAnalytics } from "./billing-analytics.js";
import type { BillingClient, BillingService } from "./billing-service.js";
import {
  byokTierOffers,
  byokTrialAvailable,
  catalogTierPrice,
  subscribedByokPrice,
  subscriptionStarted,
} from "./byok-terms.js";
import type { UnderLease } from "./checkout-lease.js";
import { withCheckoutLease } from "./checkout-lease.js";
import { readCloudComputers, readComputerUsage, saveCloudComputerSize } from "./computer-usage.js";
import { demoPioneer } from "./demo-launch.js";
import { createPartnerSales } from "./partner-sales.js";
import { schedulePlanStartEmails } from "./plan-start-emails.js";
import { createPrepaidBilling } from "./prepaid-billing.js";
import { createReferrals } from "./referrals.js";

export type { BillingClient, BillingService } from "./billing-service.js";
export { TRIAL_DAYS };
/** An invited organization's first trial. */
export const INVITED_TRIAL_DAYS = INVITED_TRIAL_WEEKS * 7;
const PRICE_CACHE_MS = 60 * 60 * 1000;

/** Stripe returns here after checkout; served by the API through the web origin. */
export const BILLING_RETURN_PATH = "/api/v1/billing/return";

export function createBillingService(deps: {
  prisma: PrismaClient;
  provider: BillingProvider;
  /** Optional one-time code sender for phone-verified cardless free trials. */
  phoneVerification?: PhoneVerificationSender;
  /** Prices computer time for the monthly allowance; without it none is shown. */
  sandbox?: SandboxProvider;
  /** The deployment's hosted media provider; without one no media balance is shown. */
  mediaGeneration?: MediaGenerationProvider;
  realtime?: RealtimeFanout;
  managedModelsAvailable?: boolean;
  /** The session cookie lives on the web origin, which also proxies /api to this server. */
  webOrigin: string;
  analytics?: ProductAnalytics;
  partnerProgram?: PartnerProgram;
  scheduleLifecycleEmail?: ScheduleLifecycleEmail;
  /** Queues a prepaid plan that starts when the running one ends; required to sell plan changes. */
  jobs?: Pick<JobPublisher, "enqueueIn">;
}): BillingService {
  const { prisma, provider } = deps;
  const appUrl = `${deps.webOrigin}/app`;
  const returnUrl = `${deps.webOrigin}${BILLING_RETURN_PATH}`;
  /** A mobile checkout returns through the API either way, which hands back to the app. */
  const mobileReturnUrl = `${returnUrl}?client=mobile`;
  const capabilities = provider.describe().capabilities;
  const prepaid = capabilities.prepaid === true;
  const modelCredits = capabilities.modelCredits === true && !prepaid;
  const ownKeyPlans = prepaid || modelCredits;
  const fallbackCurrency = capabilities.currency ?? "usd";
  const phoneTrialRequired = prepaid && Boolean(deps.phoneVerification);
  const referrals = createReferrals(deps);
  const partnerSales = createPartnerSales({ ...deps, program: deps.partnerProgram });
  const billingAnalytics = createBillingAnalytics({
    prisma,
    analytics: deps.analytics,
    ownerUserId,
  });
  const supportsComputerSizing = () =>
    deps.sandbox && sandboxKindCapabilities(deps.sandbox.describe().id).sizedUsage === true;
  let cachedPrice: { value: BillingPrice; expiresAt: number } | undefined;
  let cachedCatalog: { value: BillingByokCatalog; expiresAt: number } | undefined;

  async function loadByokCatalog(): Promise<BillingByokCatalog | null> {
    if (!provider.getByokCatalog) return null;
    if (cachedCatalog && cachedCatalog.expiresAt > Date.now()) return cachedCatalog.value;
    const value = await provider.getByokCatalog();
    cachedCatalog = { value, expiresAt: Date.now() + PRICE_CACHE_MS };
    return value;
  }

  async function price(): Promise<BillingPrice | null> {
    if (cachedPrice && cachedPrice.expiresAt > Date.now()) return cachedPrice.value;
    try {
      const value = await provider.getPrice();
      cachedPrice = { value, expiresAt: Date.now() + PRICE_CACHE_MS };
      return value;
    } catch (error) {
      getLogger().error("billing price lookup failed", error);
      return null;
    }
  }

  async function organization(actor: Actor) {
    const found = await organizationForMember(prisma, {
      spaceId: actor.spaceId,
      userId: actor.userId,
    });
    if (!found) throw new ORPCError("FORBIDDEN");
    return found;
  }

  async function managedOrganization(actor: Actor) {
    const found = await organization(actor);
    if (!found.isOwner) throw new ORPCError("FORBIDDEN");
    // Deletion cancels billing once, so nothing may start a charge after it claims the org.
    if (await organizationBeingDeleted(found.organizationId))
      throw new ORPCError("CONFLICT", { message: "Organization is being deleted" });
    return found;
  }

  async function organizationBeingDeleted(organizationId: string) {
    const deleting = await prisma.space.findFirst({
      where: { organizationId, isDefault: true, deletingAt: { not: null } },
      select: { id: true },
    });
    return deleting !== null;
  }

  async function sync(customerId: string): Promise<void> {
    await pull(customerId);
    await bestEffort("seat count after a billing change", reconcileSeats({ customerId }));
  }

  /** Bills the member count to a seat plan that stores another, unpaid and paused ones too. */
  async function reconcileSeats(where: { customerId: string } | { organizationId: string }) {
    const account = await prisma.billingAccount.findUnique({ where });
    const status = account?.status as BillingSubscriptionStatus | null | undefined;
    if (!account || !status || !holdsBillingSubscription(status)) return;
    if (account.creditAmountCents || account.byokPriceCents) return;
    const seats = await organizationSeatCount(prisma, account.organizationId);
    if (account.seats === seats) return;
    await provider.updateSeats(account.customerId, seats);
    await pull(account.customerId);
  }

  /** Reads the provider's subscription and credit purchases into the account. */
  async function pull(customerId: string): Promise<void> {
    if (modelCredits && provider.listCreditPurchases) {
      const account = await prisma.billingAccount.findUnique({ where: { customerId } });
      if (account) {
        const listCreditPurchases = provider.listCreditPurchases.bind(provider);
        const added = await syncCreditPurchases(prisma, account.organizationId, () =>
          listCreditPurchases(customerId),
        );
        const funded = { organizationId: account.organizationId, balanceMicros: { gt: 0n } };
        const data = { mode: "credits", pendingCreditCheckout: false };
        const first = await prisma.modelCreditAccount.updateMany({
          where: { ...funded, mode: null },
          data,
        });
        if (added)
          await prisma.modelCreditAccount.updateMany({
            where: { ...funded, pendingCreditCheckout: true },
            data,
          });
        if (first.count > 0)
          await bestEffort(
            "credits connect analytics",
            billingAnalytics.reportCreditsConnected(account.organizationId),
          );
      }
    }
    const previous = await prisma.billingAccount.findUnique({ where: { customerId } });
    // Assigned in the callback, which control-flow narrowing does not follow.
    let snapshot = null as BillingSubscriptionSnapshot | null;
    const written = await syncBillingSnapshot(prisma, customerId, async () => {
      snapshot = await provider.getCustomerSubscription(customerId);
      return snapshot;
    });
    if (!written || !previous) {
      getLogger().warn("billing sync for unknown customer", { "billing.customer_id": customerId });
      return;
    }
    const live = snapshot;
    // Measurement never decides whether a paid plan activates.
    if (live)
      try {
        await billingAnalytics.reportCancellation(previous, live);
        await billingAnalytics.reportPlanChange(previous, live);
      } catch (error) {
        getLogger().warn("billing analytics failed", {
          "error.message": error instanceof Error ? error.message : String(error),
        });
      }
    if (live && subscriptionStarted(previous, live))
      await schedulePlanStartEmails(
        { schedule: deps.scheduleLifecycleEmail, modelCredits, ownerUserId },
        previous.organizationId,
        live,
      );
    if (live && hasBillingAccess(live.status))
      await referrals.settle(previous.organizationId, live.cardFingerprint);
    if (!modelCredits || !live) return;
    // A newly paid own-key plan becomes the funding, wherever its checkout returned.
    if (
      live.byokPlan &&
      hasBillingAccess(live.status) &&
      live.subscriptionId !== previous.subscriptionId
    )
      // Only while this snapshot is still the stored one: a newer sync's write wins.
      await prisma.modelCreditAccount.updateMany({
        where: {
          organizationId: previous.organizationId,
          organization: { billing: { subscriptionId: live.subscriptionId } },
        },
        data: { mode: "byok", pendingCreditCheckout: false },
      });
    // Monthly credits include the own-key plan, even when they will not renew, and a free plan
    // bills nothing.
    if (
      provider.endByokPlans &&
      hasBillingAccess(live.status) &&
      (live.creditAmountCents ||
        (BYOK_TIERS.standard.monthlyPriceCents === null &&
          live.byokPlan &&
          !live.cancelAtPeriodEnd))
    )
      await provider.endByokPlans(customerId);
  }

  async function ownerUserId(organizationId: string) {
    const members = await prisma.member.findMany({
      where: { organizationId, role: { contains: "owner" } },
      orderBy: { createdAt: "asc" },
      select: { userId: true, role: true },
    });
    return members.find((member) => isOwnerRole(member.role))?.userId;
  }

  async function cancel(organizationId: string, expectedCustomerId?: string) {
    // Holds the organization's checkout lease, so a checkout still opening finishes first and
    // the session it leaves is expired here instead of outliving the cancellation. The account
    // is read under the lease: that checkout may have replaced its customer.
    await withCheckoutLease(prisma, organizationId, async (underLease) => {
      const account = await billingAccountForOrganization(prisma, organizationId);
      if (expectedCustomerId && account?.customerId !== expectedCustomerId)
        throw new ClientError(
          "CONFLICT",
          "The billing account changed. Preview the cancellation again.",
        );
      if (!account) return;
      await provider.cancelCustomerSubscriptions(account.customerId);
      // A checkout may have completed before expiration. Sync the resulting subscription before
      // releasing the hold, so another organization cannot offer that owner a second trial.
      await sync(account.customerId);
      await underLease((tx) => releaseByokTrialCheckouts(tx, organizationId));
    });
  }

  async function newCustomer(actor: Actor, organizationId: string) {
    return (await provider.createCustomer({ email: actor.email, organizationId })).customerId;
  }

  /** Runs `call`; if the provider deleted the customer, swaps in a new one and runs it again. */
  async function withLiveCustomer<T>(
    actor: Actor,
    account: BillingAccount,
    call: (customerId: string) => Promise<T>,
  ): Promise<T> {
    try {
      return await call(account.customerId);
    } catch (error) {
      if (!(error instanceof BillingCustomerNotFoundError)) throw error;
      const replaced = await replaceBillingCustomer(prisma, {
        organizationId: account.organizationId,
        previousCustomerId: account.customerId,
        customerId: await newCustomer(actor, account.organizationId),
      });
      return call(replaced.customerId);
    }
  }

  /** Opens a checkout, one per organization at a time across API instances. */
  async function openCheckout(
    actor: Actor,
    account: BillingAccount,
    call: (customerId: string, underLease: UnderLease) => Promise<{ id: string; url: string }>,
  ) {
    // Opening another recurring checkout expires the old one.
    const session = await withCheckoutLease(
      prisma,
      account.organizationId,
      async (underLease) => {
        // The entry check ran before this request waited for the lease, and a deletion's
        // cancellation holds the same lease: re-check, so no session opens that the
        // cancellation cannot see and the organization cannot outlive.
        if (await organizationBeingDeleted(account.organizationId))
          throw new ORPCError("CONFLICT", { message: "Organization is being deleted" });
        return withLiveCustomer(actor, account, (customerId) => call(customerId, underLease));
      },
      // A cancellation that took the lease over may have run before this session existed, so
      // it would stay payable after the cancellation.
      (late) =>
        bestEffort(
          "expire late checkout",
          retry(() => provider.expireCheckout(late.id), { attempts: 3 }),
        ),
    );
    return { url: session.url };
  }

  async function trialDays(organizationId: string) {
    return (await referrals.invited(organizationId)) ? INVITED_TRIAL_DAYS : TRIAL_DAYS;
  }

  async function billingAccountFor(actor: Actor, organizationId: string) {
    return (
      (await billingAccountForOrganization(prisma, organizationId)) ??
      createBillingAccount(prisma, {
        organizationId,
        customerId: await newCustomer(actor, organizationId),
      })
    );
  }

  const prepaidBilling = createPrepaidBilling({
    ...deps,
    prepaid,
    loadByokCatalog,
    organization,
    managedOrganization,
    organizationBeingDeleted,
    billingAccountFor,
    ownerUserId,
    trialDays,
    readStatus,
  });

  async function byokCheckout(
    actor: Actor,
    organizationId: string,
    client: BillingClient,
    interval: ByokInterval = "month",
    tier: ByokTier = "standard",
  ) {
    if (prepaid) {
      const order = await prepaidBilling.createPrepaidOrderForOrganization(
        actor,
        organizationId,
        tier,
        interval,
      );
      return { url: `${deps.webOrigin}/billing/pay/${order.id}` };
    }
    const amountCents = byokTierPriceCents(tier, interval);
    if (amountCents === null || !provider.createByokCheckout) throw new ORPCError("NOT_FOUND");
    const [account, credits, days, hadTrial] = await Promise.all([
      billingAccountFor(actor, organizationId),
      creditAccount(prisma, organizationId),
      trialDays(organizationId),
      organizationOwnerHadTrial(prisma, organizationId, "byok"),
    ]);
    try {
      const session = await openCheckout(actor, account, async (customerId, underLease) => {
        // Expire the open sessions first: once none is payable none holds the trial, so a
        // failure after this step gives this attempt's hold back in full. A failure while
        // expiring keeps the earlier hold, since its session may still be payable.
        await provider.expireOpenCheckouts(customerId);
        // A session paid before it could be expired leaves a subscription whose webhook may
        // not have arrived: record it, using up the owners' trial, while the earlier hold
        // still protects it. A failed sync keeps that hold.
        await sync(customerId);
        // One trial per owner: the sync can outlast the lease, after which a newer request
        // may hold a newer session's hold, so release and reserve only while the lease is
        // still this request's and its row stays locked.
        const hold = await underLease(async (tx) => {
          await releaseByokTrialCheckouts(tx, organizationId);
          return byokTrialAvailable(account, credits, hadTrial)
            ? reserveByokTrialCheckout(tx, organizationId)
            : null;
        });
        let session: { id: string; url: string };
        try {
          session = await provider.createByokCheckout!({
            customerId,
            amountCents,
            interval,
            tier,
            ...(hold ? { trialDays: days } : {}),
            successUrl: client === "mobile" ? mobileReturnUrl : returnUrl,
            cancelUrl: client === "mobile" ? mobileReturnUrl : appUrl,
          });
        } catch (error) {
          // No session came out of this attempt, so its hold goes back; a newer payable
          // session's hold keeps its own expiry and survives.
          if (hold && !(error instanceof BillingCheckoutCompletedError))
            await releaseByokTrialCheckout(prisma, organizationId, hold);
          throw error;
        }
        // The session starts expiring at its creation, so the hold lasts from there too. A
        // failure here must not give the hold back: the session exists and stays payable.
        if (hold) await extendByokTrialCheckout(prisma, organizationId, hold);
        return session;
      });
      deps.analytics?.capture(actor.userId, {
        name: "checkout_opened",
        plan: "own_key",
        tier,
        interval,
        amountCents,
      });
      return session;
    } catch (error) {
      if (!(error instanceof BillingCheckoutCompletedError)) throw error;
      await sync(account.customerId);
      throw new ORPCError("CONFLICT", { message: "Manage your existing subscription in Billing" });
    }
  }

  /**
   * Moves the organization's live own-key plan to the plan `target` picks for it, charging the
   * difference now. Conflicts when there is no such plan or `target` offers no change.
   */
  async function changeByokPlan(
    actor: Actor,
    target: (from: BillingByokPlan) => BillingByokPlan | null,
  ) {
    if (!provider.changeByokPlan) throw new ORPCError("NOT_FOUND");
    const { organizationId } = await managedOrganization(actor);
    const stored = await billingAccountForOrganization(prisma, organizationId);
    if (!stored) throw new ORPCError("NOT_FOUND", { message: "No billing account" });
    // One change at a time, so a second owner's change is decided from the first one's result.
    await withCheckoutLease(prisma, organizationId, async () => {
      // Decide from the provider, not a snapshot a missed webhook may have left stale.
      await sync(stored.customerId);
      const account = await billingAccountForOrganization(prisma, organizationId);
      const conflict = () => new ORPCError("CONFLICT", { message: "No own-key plan to change" });
      const subscribed = subscribedByokPrice(account);
      if (
        !account?.subscriptionId ||
        !subscribed ||
        account.creditAmountCents ||
        account.cancelAtPeriodEnd ||
        // Paid up: an overdue period must not be credited against the new plan.
        (account.status !== "active" && account.status !== "trialing")
      )
        throw conflict();
      const from = {
        tier: subscribed.tier,
        interval: subscribed.interval,
        amountCents: subscribed.cents,
      };
      const to = target(from);
      if (!to) throw conflict();
      // A smaller allowance takes effect at once, so this period's computer use must already fit it;
      // otherwise an upgrade could buy a period's hours and a downgrade refund almost all of it.
      const allowanceCents = BYOK_TIERS[to.tier].computerAllowanceCents;
      if (allowanceCents < BYOK_TIERS[from.tier].computerAllowanceCents && deps.sandbox) {
        const allowance = await sandboxAllowance({ prisma, sandbox: deps.sandbox }, organizationId);
        if (allowance && allowance.usedMicros > (allowanceCents * MICROS_PER_DOLLAR) / 100)
          throw new ORPCError("CONFLICT", {
            message: "This month's computer use is more than the smaller plan includes",
          });
      }
      const changed = await provider.changeByokPlan!(account.customerId, account.subscriptionId, {
        from,
        to,
      });
      await sync(account.customerId);
      if (!changed) throw conflict();
    });
  }

  async function readStatus(actor: Actor): Promise<BillingStatus> {
    if (ownKeyPlans) {
      const { organizationId, isOwner } = await organization(actor);
      if (isOwner)
        await applyAccessGrants(prisma, { ...actor, organizationId }).catch((error) =>
          getLogger().error("access grant failed", error),
        );
      const sized = supportsComputerSizing();
      const media = prepaid ? undefined : deps.mediaGeneration;
      const fits = media && mediaWithinAllowance(media);
      const [credits, account, computerAllowance, mediaLeft, days, hadTrial, catalog] =
        await Promise.all([
          unexpiredCreditAccount(prisma, organizationId),
          billingAccountForOrganization(prisma, organizationId),
          deps.sandbox ? sandboxAllowance({ prisma, sandbox: deps.sandbox }, organizationId) : null,
          media &&
          ((fits?.images && media.prices.imageMicros > 0) ||
            (fits?.video && media.prices.videoMicros > 0))
            ? mediaBalance(prisma, organizationId)
            : null,
          trialDays(organizationId),
          organizationOwnerHadTrial(prisma, organizationId, "byok"),
          loadByokCatalog(),
        ]);
      const retentionDeadline = prepaidRetentionEndsAt(account);
      const effectiveStatus = effectiveBillingStatus(account);
      const catalogCurrency = catalog?.currency ?? fallbackCurrency;
      const defaultMonthlyPrice =
        prepaid && !catalog ? null : catalogTierPrice("standard", "month", catalog);
      const freeUntil =
        credits.mode === "byok" &&
        defaultMonthlyPrice !== null &&
        !hasBillingAccess(effectiveStatus)
          ? byokFreeUntil(credits)
          : null;
      const subscribed = subscribedByokPrice(account);
      const tier = subscribed?.tier ?? "standard";
      const hourMicros = prepaid
        ? SANDBOX_SIZE_HOURLY_COST_MICROS.standard
        : deps.sandbox && sandboxDisplayedHourMicros(deps.sandbox);
      const offers = byokTierOffers(Boolean(sized), hourMicros, catalog, prepaid);
      const plan = prepaid && prepaidTierTerms(tier);
      const seats = prepaid ? await organizationSeatCount(prisma, organizationId) : 1;
      const member =
        prepaid && !isOwner
          ? await prisma.member.findUnique({
              where: { organizationId_userId: { organizationId, userId: actor.userId } },
              select: { role: true },
            })
          : null;
      const showRawUsage =
        isOwner || actor.isDeploymentOwner || (member && organizationRole(member.role) === "admin");
      return {
        access: hasModelAccess(credits, effectiveStatus),
        funding: prepaid
          ? hasBillingAccess(effectiveStatus) || credits.mode === "byok"
            ? "byok"
            : null
          : credits.mode === "byok"
            ? "byok"
            : credits.balanceMicros > 0n || credits.mode === "credits"
              ? "credits"
              : null,
        balanceUsd: prepaid ? 0 : Number(credits.balanceMicros) / MICROS_PER_DOLLAR,
        monthlyAmountCents: prepaid ? null : (account?.creditAmountCents ?? null),
        creditPurchasesEnabled:
          modelCredits &&
          Boolean(provider.createCreditCheckout) &&
          (deps.managedModelsAvailable ?? true),
        byokPriceCents: defaultMonthlyPrice && (subscribed?.cents ?? defaultMonthlyPrice),
        byokInterval: subscribed?.interval ?? "month",
        byokAnnualPriceCents: catalogTierPrice(tier, "year", catalog),
        byokTier: tier,
        ...(offers.length ? { byokTiers: offers } : {}),
        byokFreeUntil: freeUntil?.toISOString() ?? null,
        canManage: isOwner,
        ...(prepaid
          ? { canPay: isOwner || (!!member && organizationRole(member.role) === "admin") }
          : {}),
        trialAvailable:
          defaultMonthlyPrice !== null && byokTrialAvailable(account, credits, hadTrial),
        trialDays: days,
        state: (effectiveStatus ?? "none") as BillingStatus["state"],
        price:
          !prepaid && account?.creditAmountCents
            ? {
                amount: account.creditAmountCents,
                currency: "usd",
                interval: "month" as const,
                intervalCount: 1,
              }
            : catalog && (subscribed?.cents ?? defaultMonthlyPrice)
              ? {
                  amount: (subscribed?.cents ?? defaultMonthlyPrice)!,
                  currency: catalogCurrency,
                  interval: subscribed?.interval ?? ("month" as const),
                  intervalCount: 1,
                }
              : null,
        seats,
        ...(plan && { memberUsagePercent: Math.round((seats * 100) / plan.memberLimit) }),
        ...(prepaid && {
          demoPioneer: await demoPioneer(prisma, organizationId),
          ...(retentionDeadline && {
            retentionEndsAt: retentionDeadline.toISOString(),
          }),
          contactPlan: { name: "Business" as const, checkout: false as const, price: null },
          hostedMedia: PREPAID_HOSTED_MEDIA,
          ...(computerAllowance && {
            ...(showRawUsage && {
              computerUsageMicros: {
                used: computerAllowance.usedMicros,
                limit: computerAllowance.limitMicros,
              },
            }),
            ...(computerAllowance.limitMicros > 0 && {
              computerUsagePercent: Math.floor(
                (computerAllowance.usedMicros * 100) / computerAllowance.limitMicros,
              ),
            }),
          }),
        }),
        trialEndsAt: account?.trialEndsAt?.toISOString() ?? null,
        currentPeriodEndsAt: account?.currentPeriodEndsAt?.toISOString() ?? null,
        cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
        hasCustomer: Boolean(account),
        computerHoursLeft:
          computerAllowance &&
          sandboxHoursLeft(
            computerAllowance,
            sized ? SANDBOX_SIZE_HOURLY_COST_MICROS.standard : hourMicros,
          ),
        ...((prepaid || sized) && { standardComputerHours: true as const }),
        computerHoursResetAt: computerAllowance?.resetsAt?.toISOString() ?? null,
        ...(mediaLeft?.limitMicros && {
          media: {
            // A cent is 10,000 micros; a part-spent cent shows as spent.
            leftCents: Math.max(
              0,
              Math.floor((mediaLeft.limitMicros - mediaLeft.usedMicros) / 10_000),
            ),
            limitCents: mediaLeft.limitMicros / 10_000,
          },
        }),
        referral: await referrals.status(organizationId, isOwner),
        ...(prepaid ? { prepaid: true } : {}),
        ...(phoneTrialRequired ? { phoneTrialRequired: true } : {}),
      };
    }
    const { organizationId, isOwner } = await organization(actor);
    const [account, currentPrice, days, hadTrial] = await Promise.all([
      billingAccountForOrganization(prisma, organizationId),
      price(),
      trialDays(organizationId),
      organizationOwnerHadTrial(prisma, organizationId, "managed"),
    ]);
    const status = effectiveBillingStatus(account);
    return {
      access: hasBillingAccess(status),
      canManage: isOwner,
      trialAvailable: !account?.subscribedAt && !hadTrial,
      trialDays: days,
      state: (status ?? "none") as BillingStatus["state"],
      price: currentPrice,
      seats: account?.seats ?? (await organizationSeatCount(prisma, organizationId)),
      trialEndsAt: account?.trialEndsAt?.toISOString() ?? null,
      currentPeriodEndsAt: account?.currentPeriodEndsAt?.toISOString() ?? null,
      cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
      hasCustomer: Boolean(account),
      ...(prepaid ? { prepaid: true } : {}),
      ...(phoneTrialRequired ? { phoneTrialRequired: true } : {}),
    };
  }

  return {
    modelCreditsEnabled: modelCredits,
    referralsEnabled: referrals.enabled,
    async selectFunding(actor, funding, client, interval, tier) {
      const { organizationId, isOwner } =
        prepaid && funding === "byok"
          ? await prepaidBilling.invoiceOrganization(actor)
          : await managedOrganization(actor);
      // Choosing credits must see the balance left after any lapsed monthly credits expire.
      if (funding === "credits" && prepaid)
        throw new ClientError("NOT_FOUND", "Gói tín dụng model không khả dụng.");
      if (funding === "credits") await expireModelCredits(prisma, organizationId);
      const account = await creditAccount(prisma, organizationId);
      const subscription = await billingAccountForOrganization(prisma, organizationId);
      const effectiveStatus = effectiveBillingStatus(subscription);
      if (
        funding === "byok" &&
        subscription?.creditAmountCents &&
        !subscription.cancelAtPeriodEnd &&
        !["canceled", "incomplete_expired"].includes(effectiveStatus ?? "")
      )
        throw new ORPCError("CONFLICT", {
          message: "Cancel monthly credits in Billing before switching to your API key.",
        });
      // An unpaid own-key choice keeps the current funding until checkout completes.
      if (funding === "byok" && !hasModelAccess({ ...account, mode: "byok" }, effectiveStatus))
        return { ok: true, ...(await byokCheckout(actor, organizationId, client, interval, tier)) };
      if (!isOwner) throw new ORPCError("FORBIDDEN");
      await prisma.modelCreditAccount.update({
        where: { organizationId },
        data: {
          mode: funding === "byok" ? "byok" : account.balanceMicros > 0n ? "credits" : null,
          pendingCreditCheckout: false,
        },
      });
      return { ok: true };
    },

    async purchaseCredits(actor, { client, ...input }) {
      if (!modelCredits || !provider.createCreditCheckout) throw new ORPCError("NOT_FOUND");
      if (deps.managedModelsAvailable === false) throw new ORPCError("PRECONDITION_FAILED");
      const { organizationId } = await managedOrganization(actor);
      const account = await billingAccountFor(actor, organizationId);
      await creditAccount(prisma, organizationId);
      try {
        const checkout = await openCheckout(actor, account, (customerId) =>
          provider.createCreditCheckout!({
            customerId,
            ...input,
            successUrl: client === "mobile" ? mobileReturnUrl : returnUrl,
            cancelUrl: client === "mobile" ? mobileReturnUrl : `${appUrl}?billing=canceled`,
          }),
        );
        await prisma.modelCreditAccount.update({
          where: { organizationId },
          data: { pendingCreditCheckout: true },
        });
        if (input.monthly)
          deps.analytics?.capture(actor.userId, {
            name: "checkout_opened",
            plan: "credits",
            interval: "month",
            amountCents: input.amountCents,
          });
        return checkout;
      } catch (error) {
        if (error instanceof BillingCheckoutCompletedError)
          throw new ORPCError("CONFLICT", {
            message: "Manage your existing subscription in Billing",
          });
        throw error;
      }
    },

    async setMonthlyCredits(actor, amountCents) {
      if (!modelCredits || !provider.setMonthlyCredits) throw new ORPCError("NOT_FOUND");
      const { organizationId } = await managedOrganization(actor);
      const account = await billingAccountForOrganization(prisma, organizationId);
      if (!account) throw new ORPCError("NOT_FOUND");
      try {
        await provider.setMonthlyCredits(account.customerId, amountCents);
      } catch (error) {
        if (error instanceof BillingPaymentNotCompletedError)
          throw new ORPCError("PAYMENT_REQUIRED", { status: 402, message: error.message });
        if (!(error instanceof BillingNoMonthlyCreditsError)) throw error;
        // The plan ended after the page loaded; syncing lets the next status offer Subscribe.
        await sync(account.customerId);
        throw new ORPCError("CONFLICT", { message: error.message, cause: error });
      }
      await sync(account.customerId);
      return { ok: true };
    },

    async computerUsage(actor) {
      const { organizationId, isOwner } = await organization(actor);
      if (!isOwner) throw new ORPCError("FORBIDDEN");
      if (!ownKeyPlans || !deps.sandbox) return { computers: [], otherHours: 0 };
      return readComputerUsage(prisma, deps.sandbox, organizationId, actor.spaceId);
    },

    async cloudComputers(actor) {
      if (!ownKeyPlans || !supportsComputerSizing()) return null;
      const { organizationId, isOwner } = await organization(actor);
      return readCloudComputers(prisma, organizationId, actor.spaceId, isOwner);
    },

    async setComputerSize(actor, computerId, size) {
      const { organizationId } = await managedOrganization(actor);
      if (!ownKeyPlans || !supportsComputerSizing())
        throw new ClientError("NOT_FOUND", "Computer size settings are unavailable");
      await saveCloudComputerSize(prisma, organizationId, actor.spaceId, computerId, size);
      await publishOrganizationChange(prisma, deps.realtime, organizationId);
    },

    status: readStatus,
    createOrder: prepaidBilling.createOrder,
    requestCompanyInvoice: prepaidBilling.requestCompanyInvoice,
    getOrder: prepaidBilling.getOrder,
    createDemoOrder: prepaidBilling.createDemoOrder,
    demoQuote: prepaidBilling.demoQuote,
    listInvoices: prepaidBilling.listInvoices,
    settlePrepaidTransfer: prepaidBilling.settlePrepaidTransfer,
    requestTrialCode: prepaidBilling.requestTrialCode,
    verifyTrialCode: prepaidBilling.verifyTrialCode,

    async checkout(actor, client, interval, tier) {
      const { organizationId } =
        prepaid && ownKeyPlans
          ? await prepaidBilling.invoiceOrganization(actor)
          : await managedOrganization(actor);
      if (ownKeyPlans) return byokCheckout(actor, organizationId, client, interval, tier);
      let account = await billingAccountForOrganization(prisma, organizationId);
      if (account && !prepaid) {
        // Decide from the provider, not a snapshot a missed webhook may have left stale.
        await sync(account.customerId);
        account = await billingAccountForOrganization(prisma, organizationId);
      }
      const effectiveStatus = effectiveBillingStatus(account);
      if (hasBillingAccess(effectiveStatus)) {
        throw new ORPCError("CONFLICT", { message: "Already subscribed" });
      }
      // The existing subscription resumes once paid; a new checkout would bill twice.
      if (needsBillingPortal(effectiveStatus)) {
        throw new ORPCError("CONFLICT", { message: "Resume the subscription in billing" });
      }
      account ??= await createBillingAccount(prisma, {
        organizationId,
        customerId: await newCustomer(actor, organizationId),
      });
      const seats = await organizationSeatCount(prisma, organizationId);
      const trial =
        account.subscribedAt || (await organizationOwnerHadTrial(prisma, organizationId, "managed"))
          ? {}
          : { trialDays: await trialDays(organizationId) };
      try {
        return await openCheckout(actor, account, (customerId) =>
          provider.createCheckout({
            customerId,
            seats,
            ...trial,
            successUrl: client === "mobile" ? mobileReturnUrl : returnUrl,
            cancelUrl: client === "mobile" ? mobileReturnUrl : appUrl,
          }),
        );
      } catch (error) {
        if (!(error instanceof BillingCheckoutCompletedError)) throw error;
        await sync(account.customerId);
        throw new ORPCError("CONFLICT", { message: "Already subscribed" });
      }
    },

    async portal(actor, client) {
      if (prepaid) {
        throw new ClientError("NOT_FOUND", "Billing portal is not available for prepaid plans");
      }
      const { organizationId } = await managedOrganization(actor);
      const account = await billingAccountForOrganization(prisma, organizationId);
      if (!account) throw new ORPCError("NOT_FOUND", { message: "No billing account" });
      return withLiveCustomer(actor, account, (customerId) =>
        provider.createPortal({
          customerId,
          returnUrl: client === "mobile" ? mobileReturnUrl : appUrl,
        }),
      );
    },

    async endTrial(actor) {
      if (!provider.endTrial) throw new ORPCError("NOT_FOUND");
      const { organizationId } = await managedOrganization(actor);
      const account = await billingAccountForOrganization(prisma, organizationId);
      if (!account) throw new ORPCError("NOT_FOUND", { message: "No billing account" });
      try {
        await provider.endTrial(account.customerId);
      } catch (error) {
        if (!(error instanceof BillingPaymentNotCompletedError)) throw error;
        throw new ORPCError("PAYMENT_REQUIRED", { status: 402, message: error.message });
      }
      await sync(account.customerId);
    },

    async switchToYearly(actor) {
      await changeByokPlan(actor, (from) => {
        const amountCents = byokTierPriceCents(from.tier, "year");
        // A subscriber on an older, cheaper price would pay more.
        return from.interval === "month" &&
          amountCents !== null &&
          from.amountCents * 12 > amountCents
          ? { tier: from.tier, interval: "year", amountCents }
          : null;
      });
    },

    async changeTier(actor, tier) {
      await changeByokPlan(actor, (from) => {
        const amountCents = byokTierPriceCents(tier, from.interval);
        return tier !== from.tier && amountCents !== null
          ? { tier, interval: from.interval, amountCents }
          : null;
      });
    },

    // Each billing event fixes missed seat counts; a failed update fails it, so it is redelivered.
    async sync(customerId) {
      if (prepaid) return;
      await pull(customerId);
      await reconcileSeats({ customerId });
    },
    async reportPartnerSales(customerId) {
      const account = await prisma.billingAccount.findUnique({
        where: { customerId },
        select: { organizationId: true },
      });
      await partnerSales.report(customerId, account?.organizationId ?? null);
    },

    async syncForActor(actor) {
      if (prepaid) return;
      const { organizationId } = await organization(actor);
      const account = await billingAccountForOrganization(prisma, organizationId);
      if (account) await sync(account.customerId);
    },

    syncSeats: (organizationId) =>
      prepaid ? Promise.resolve() : reconcileSeats({ organizationId }),

    async claimReferral(actor, code) {
      const { organizationId, isOwner } = await organization(actor);
      if (isOwner) await referrals.claim(organizationId, code, actor.userId);
    },

    async cancelForDeletedUser(userId) {
      const departing = new Set(await personalOrganizationIds(prisma, userId));
      for (const account of await ownedBillingAccounts(prisma, userId))
        if (departing.has(account.organizationId)) await cancel(account.organizationId);
    },

    async cancelOrganizationSubscriptions(organizationId, expectedCustomerId) {
      if (expectedCustomerId || (await billingAccountForOrganization(prisma, organizationId)))
        await cancel(organizationId, expectedCustomerId);
    },
  };
}
