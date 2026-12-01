import type {
  BillingByokCatalog,
  BillingPrepaidTransfer,
  BillingProvider,
  JobPublisher,
  PhoneVerificationSender,
  ProductAnalytics,
  RealtimeFanout,
} from "@rakazo/adapter-kit";
import { settleIncomingTransfer } from "@rakazo/adapters";
import type {
  Actor,
  BillingInvoice,
  BillingOrder,
  BillingStatus,
  ByokInterval,
  ByokTier,
} from "@rakazo/contracts";
import {
  BYOK_TIERS,
  ByokTierSchema,
  PLAN_MEMBER_LIMIT,
  PREPAID_PLAN_WORTH_MORE,
  prepaidTierTerms,
} from "@rakazo/contracts";
import { ClientError, RetryAfterError } from "@rakazo/core";
import type {
  BillingAccount,
  BillingOrder as DbBillingOrder,
  PrismaClient,
  RecordPrepaidTransferResult,
} from "@rakazo/db";
import {
  billingAccountForOrganization,
  createPrepaidOrder,
  discardPhoneVerificationChallenge,
  effectiveOrderStatus,
  findPrepaidOrderForOrganization,
  issuePhoneVerificationChallenge,
  listPrepaidOrdersForOrganization,
  organizationRole,
  organizationSeatCount,
  PHONE_CODE_RESEND_COOLDOWN_MS,
  PHONE_CODE_TTL_MS,
  prepaidPlanChange,
  publishOrganizationChange,
  quotePrepaidPlan,
  runningPrepaidPlan,
  verifyPhoneAndGrantTrial,
} from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import type { ScheduleLifecycleEmail } from "../email/lifecycle-email.js";
import { catalogTierPrice } from "./byok-terms.js";
import { withCheckoutLease } from "./checkout-lease.js";
import { schedulePlanExpiryReminder } from "./plan-start-emails.js";

export interface PrepaidBillingMethods {
  /** Creates a prepaid bank-transfer order for the caller's organization. */
  createOrder(
    actor: Actor,
    input: { tier: ByokTier; interval: ByokInterval },
  ): Promise<BillingOrder>;
  /** Reads one prepaid order belonging to the caller's organization. */
  getOrder(actor: Actor, orderId: string): Promise<BillingOrder>;
  /** Lists prepaid orders/invoices for the caller's organization, newest first. */
  listInvoices(actor: Actor): Promise<BillingInvoice[]>;
  /** Idempotently records and settles a verified inbound prepaid transfer webhook. */
  settlePrepaidTransfer(transfer: BillingPrepaidTransfer): Promise<RecordPrepaidTransferResult>;
  /** Sends a one-time phone verification code to unlock a cardless free trial. */
  requestTrialCode(
    actor: Actor,
    phone: string,
  ): Promise<{ ok: true; expiresInSeconds: number; resendAfterSeconds: number }>;
  /** Verifies a one-time phone code and grants the cardless free trial. */
  verifyTrialCode(actor: Actor, input: { phone: string; code: string }): Promise<BillingStatus>;
}

export interface PrepaidBillingHandlers extends PrepaidBillingMethods {
  invoiceOrganization(actor: Actor): Promise<{ organizationId: string; isOwner: boolean }>;
  createPrepaidOrderForOrganization(
    actor: Actor,
    organizationId: string,
    tier: ByokTier,
    interval: ByokInterval,
  ): Promise<BillingOrder>;
}

function orderTier(value: string): ByokTier {
  return ByokTierSchema.catch("standard").parse(value);
}

function orderInterval(value: string): ByokInterval {
  return value === "year" ? "year" : "month";
}

function toInvoiceDto(order: DbBillingOrder): BillingInvoice {
  const tier = orderTier(order.tier);
  const interval = orderInterval(order.interval);
  return {
    id: order.id,
    code: order.orderCode,
    tier,
    tierName: BYOK_TIERS[tier].name,
    interval,
    amount: order.amountMinor,
    receivedAmount: order.receivedMinor,
    currency: order.currency,
    status: effectiveOrderStatus(order),
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    periodStartsAt: order.periodStartsAt?.toISOString() ?? null,
    periodEndsAt: order.periodEndsAt?.toISOString() ?? null,
  };
}

export function createPrepaidBilling(deps: {
  prisma: PrismaClient;
  provider: BillingProvider;
  phoneVerification?: PhoneVerificationSender;
  realtime?: RealtimeFanout;
  analytics?: ProductAnalytics;
  scheduleLifecycleEmail?: ScheduleLifecycleEmail;
  jobs?: Pick<JobPublisher, "enqueueIn">;
  prepaid: boolean;
  fallbackCurrency: string;
  loadByokCatalog: () => Promise<BillingByokCatalog | null>;
  organization: (actor: Actor) => Promise<{ organizationId: string; isOwner: boolean }>;
  managedOrganization: (actor: Actor) => Promise<{ organizationId: string; isOwner: boolean }>;
  organizationBeingDeleted: (organizationId: string) => Promise<boolean>;
  billingAccountFor: (actor: Actor, organizationId: string) => Promise<BillingAccount>;
  ownerUserId: (organizationId: string) => Promise<string | undefined>;
  trialDays: (organizationId: string) => Promise<number>;
  readStatus: (actor: Actor) => Promise<BillingStatus>;
}): PrepaidBillingHandlers {
  const { prisma, provider, prepaid, fallbackCurrency } = deps;

  async function invoiceOrganization(actor: Actor) {
    const org = await deps.organization(actor);
    if (org.isOwner) return deps.managedOrganization(actor);
    const member = await prisma.member.findUnique({
      where: {
        organizationId_userId: { organizationId: org.organizationId, userId: actor.userId },
      },
      select: { role: true },
    });
    if (!member || organizationRole(member.role) !== "admin") {
      throw new ClientError(
        "FORBIDDEN",
        "Chỉ chủ sở hữu và quản trị viên được xem thông tin thanh toán.",
      );
    }
    return org;
  }

  async function toOrderDto(order: DbBillingOrder): Promise<BillingOrder> {
    const tier = orderTier(order.tier);
    const interval = orderInterval(order.interval);
    const status = effectiveOrderStatus(order);
    let qrUrl = order.qrImageUrl ?? "";
    let bankCode = order.bankCode ?? "";
    let bankName = order.bankName ?? "";
    let accountNumber = order.accountNumber ?? "";
    let accountHolder = order.accountHolder ?? "";
    let transferContent = order.transferContent ?? order.orderCode;
    if (provider.createPrepaidPayment && (status === "underpaid" || !qrUrl)) {
      const remainingMinor =
        status === "underpaid"
          ? Math.max(1, order.amountMinor - order.receivedMinor)
          : order.amountMinor;
      const instruction = await provider.createPrepaidPayment({
        orderId: order.id,
        orderCode: order.orderCode,
        tier,
        interval,
        amountMinor: remainingMinor,
        currency: order.currency,
      });
      qrUrl = instruction.qrImageUrl;
      bankCode = instruction.bankCode;
      bankName = instruction.bankName;
      accountNumber = instruction.accountNumber;
      accountHolder = instruction.accountHolder;
      transferContent = instruction.transferContent;
    }
    // What paying now would do, against the plan running now; settlement decides it again.
    let startsAt: string | null = null;
    let endsTrial = false;
    if (status !== "paid") {
      const account = await billingAccountForOrganization(prisma, order.organizationId);
      const now = new Date();
      const change = prepaidPlanChange(runningPrepaidPlan(account, now), { tier, interval });
      if (change !== "start" && change !== "upgrade")
        startsAt = account?.currentPeriodEndsAt?.toISOString() ?? null;
      endsTrial =
        change === "start" &&
        account?.status === "trialing" &&
        Boolean(account.trialEndsAt && account.trialEndsAt > now);
    }
    return {
      id: order.id,
      code: order.orderCode,
      tier,
      tierName: BYOK_TIERS[tier].name,
      interval,
      amount: order.amountMinor,
      receivedAmount: order.receivedMinor,
      currency: order.currency,
      status,
      ...(order.creditMinor > 0 ? { credit: order.creditMinor } : {}),
      ...(startsAt ? { startsAt } : {}),
      ...(endsTrial ? { endsTrial: true } : {}),
      expiresAt: order.expiresAt.toISOString(),
      paidAt: order.paidAt?.toISOString() ?? null,
      periodStartsAt: order.periodStartsAt?.toISOString() ?? null,
      periodEndsAt: order.periodEndsAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      payment: {
        bankCode,
        bankName,
        accountNumber,
        accountHolder,
        transferContent,
        qrUrl,
      },
    };
  }

  async function createPrepaidOrderForOrganization(
    actor: Actor,
    organizationId: string,
    tier: ByokTier,
    interval: ByokInterval,
  ): Promise<BillingOrder> {
    if (!prepaid || !provider.createPrepaidPayment) {
      throw new ClientError("NOT_FOUND", "Prepaid billing is not enabled");
    }
    const catalog = await deps.loadByokCatalog();
    const amountMinor = catalogTierPrice(tier, interval, catalog);
    const plan = prepaidTierTerms(tier);
    if (!plan || amountMinor === null) {
      throw new ClientError("NOT_FOUND", "Plan option is unavailable");
    }
    const orderCurrency = catalog?.currency ?? fallbackCurrency;
    const created = await withCheckoutLease(prisma, organizationId, async () => {
      if (await deps.organizationBeingDeleted(organizationId)) {
        throw new ClientError("CONFLICT", "Organization is being deleted");
      }
      await deps.billingAccountFor(actor, organizationId);
      const { now, change, creditMinor } = await quotePrepaidPlan(prisma, organizationId, {
        tier,
        interval,
      });
      if (change === "downgrade") {
        const excess = (await organizationSeatCount(prisma, organizationId)) - plan.memberLimit;
        if (excess > 0)
          throw new ClientError(
            "CONFLICT",
            `Cần bớt ${excess} người trước khi chuyển sang gói ${plan.name}.`,
            PLAN_MEMBER_LIMIT,
          );
      }
      // A plan that starts later switches by a queued job; a renewal keeps the same plan.
      if ((change === "downgrade" || change === "after_current") && !deps.jobs) {
        throw new ClientError("CONFLICT", "Plan changes are not available on this server");
      }
      if (creditMinor >= amountMinor) {
        throw new ClientError(
          "CONFLICT",
          "Your current plan is worth more than this one. Choose a yearly plan or switch when it ends.",
          PREPAID_PLAN_WORTH_MORE,
        );
      }
      return createPrepaidOrder(prisma, {
        organizationId,
        createdByUserId: actor.userId,
        tier,
        interval,
        amountMinor: amountMinor - creditMinor,
        creditMinor,
        now,
        currency: orderCurrency,
        ...(provider.prepaidOrderCodePrefix ? { prefix: provider.prepaidOrderCodePrefix } : {}),
        buildInstruction: ({ orderId, orderCode }) =>
          provider.createPrepaidPayment!({
            orderId,
            orderCode,
            tier,
            interval,
            amountMinor: amountMinor - creditMinor,
            currency: orderCurrency,
          }),
      });
    });
    deps.analytics?.capture(actor.userId, {
      name: "checkout_opened",
      plan: "own_key",
      tier,
      interval,
      amountCents: amountMinor,
    });
    return toOrderDto(created);
  }

  return {
    invoiceOrganization,
    createPrepaidOrderForOrganization,

    async createOrder(actor, input) {
      const { organizationId } = await invoiceOrganization(actor);
      return createPrepaidOrderForOrganization(actor, organizationId, input.tier, input.interval);
    },

    async getOrder(actor, orderId) {
      if (!prepaid || !provider.createPrepaidPayment) {
        throw new ClientError("NOT_FOUND", "Prepaid billing is not enabled");
      }
      const { organizationId } = await invoiceOrganization(actor);
      const order = await findPrepaidOrderForOrganization(prisma, { organizationId, orderId });
      if (!order) throw new ClientError("NOT_FOUND", "Order not found");
      const overpaidAmount = order.payments.reduce((sum, payment) => sum + payment.amountMinor, 0);
      return { ...(await toOrderDto(order)), ...(overpaidAmount ? { overpaidAmount } : {}) };
    },

    async listInvoices(actor) {
      const { organizationId } = await invoiceOrganization(actor);
      const orders = await listPrepaidOrdersForOrganization(prisma, organizationId);
      return orders.map(toInvoiceDto);
    },

    async settlePrepaidTransfer(transfer) {
      const result = await settleIncomingTransfer(deps, transfer);
      // Money arrived that no order took in full: an operator reconciles it from the list.
      if (result.outcome === "unmatched" || result.outcome === "duplicate_order") {
        getLogger().warn("prepaid transfer needs reconciliation", {
          "billing.outcome": result.outcome,
          "billing.event_id": transfer.providerEventId,
          "billing.amount": transfer.amountMinor,
          "billing.order_id": result.orderId ?? undefined,
        });
      }
      if (result.outcome === "applied") {
        if (deps.analytics) {
          await bestEffort(
            "prepaid payment analytics",
            (async () => {
              const owner = await deps.ownerUserId(result.organizationId);
              if (owner) {
                deps.analytics!.capture(
                  owner,
                  {
                    name: "subscription_started",
                    plan: "own_key",
                    tier: result.tier,
                    interval: result.interval,
                    amountCents: result.amountMinor,
                    trial: false,
                  },
                  { id: result.orderId, at: result.periodStartsAt },
                );
              }
            })(),
          );
        }
      }
      return result;
    },

    async requestTrialCode(actor, phone) {
      if (!deps.phoneVerification) {
        throw new ClientError("NOT_FOUND", "Phone verification is not enabled");
      }
      const { organizationId } = await deps.managedOrganization(actor);
      const user = await prisma.user.findUnique({
        where: { id: actor.userId },
        select: { locale: true },
      });
      const issued = await issuePhoneVerificationChallenge(prisma, {
        userId: actor.userId,
        organizationId,
        rawPhone: phone,
      });
      if (!issued.ok) {
        switch (issued.reason) {
          case "invalid_phone":
            throw new ClientError(
              "BAD_REQUEST",
              "Số điện thoại không hợp lệ.",
              "PHONE_NUMBER_INVALID",
            );
          case "too_many_checks":
          case "cooldown":
          case "phone_rate_limited":
          case "account_rate_limited":
            throw new RetryAfterError(issued.retryAfterSeconds);
        }
      }
      try {
        await deps.phoneVerification.send({
          phoneNumber: issued.phoneNumber,
          trackingId: issued.challengeId,
          code: issued.code,
          expiresInMinutes: issued.expiresInMinutes,
          locale: user?.locale ?? "vi",
        });
      } catch (error) {
        await bestEffort(
          "discard failed phone verification challenge",
          discardPhoneVerificationChallenge(prisma, issued.challengeId),
        );
        if (error instanceof ClientError && error.kind === "BAD_REQUEST") throw error;
        getLogger().error("phone verification delivery failed", error);
        throw new ClientError(
          "SERVICE_UNAVAILABLE",
          "Gửi mã thất bại. Vui lòng thử lại.",
          "PHONE_DELIVERY_UNAVAILABLE",
        );
      }
      return {
        ok: true as const,
        expiresInSeconds: Math.round(PHONE_CODE_TTL_MS / 1000),
        resendAfterSeconds: Math.round(PHONE_CODE_RESEND_COOLDOWN_MS / 1000),
      };
    },

    async verifyTrialCode(actor, input) {
      if (!deps.phoneVerification) {
        throw new ClientError("NOT_FOUND", "Phone verification is not enabled");
      }
      const { organizationId } = await deps.managedOrganization(actor);
      const [days, catalog] = await Promise.all([
        deps.trialDays(organizationId),
        deps.loadByokCatalog(),
      ]);
      const standardMonthlyAmount =
        catalogTierPrice("standard", "month", catalog) ??
        BYOK_TIERS.standard.monthlyPriceCents ??
        1500;
      const result = await withCheckoutLease(prisma, organizationId, async () => {
        if (await deps.organizationBeingDeleted(organizationId)) {
          throw new ClientError("CONFLICT", "Organization is being deleted");
        }
        return verifyPhoneAndGrantTrial(prisma, {
          userId: actor.userId,
          organizationId,
          rawPhone: input.phone,
          code: input.code,
          trialDays: days,
          standardMonthlyAmount,
        });
      });
      if (!result.ok) {
        switch (result.reason) {
          case "invalid_phone":
            throw new ClientError("BAD_REQUEST", "Số điện thoại không hợp lệ.");
          case "challenge_missing":
            throw new ClientError("BAD_REQUEST", "Hãy yêu cầu mã xác minh mới.");
          case "challenge_expired":
            throw new ClientError("BAD_REQUEST", "Mã đã hết hạn. Hãy yêu cầu mã mới.");
          case "too_many_checks":
            throw new RetryAfterError(result.retryAfterSeconds);
          case "invalid_code":
            throw new ClientError("BAD_REQUEST", "Mã xác minh không đúng.");
          case "trial_unavailable":
            throw new ClientError("CONFLICT", "Không thể mở gói dùng thử.");
        }
      }
      await publishOrganizationChange(prisma, deps.realtime, organizationId);
      await schedulePlanExpiryReminder(
        { schedule: deps.scheduleLifecycleEmail, ownerUserId: deps.ownerUserId },
        organizationId,
        {
          expiresAt: result.trialEndsAt,
          tierName: BYOK_TIERS.standard.name,
        },
      );
      if (deps.analytics) {
        deps.analytics.capture(actor.userId, {
          name: "subscription_started",
          plan: "own_key",
          tier: "standard",
          interval: "month",
          amountCents: standardMonthlyAmount,
          trial: true,
        });
      }
      return deps.readStatus(actor);
    },
  };
}
