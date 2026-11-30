import { randomInt } from "node:crypto";
import type { BillingPrepaidPaymentInstruction, BillingPrepaidTransfer } from "@rakazo/adapter-kit";
import type { ByokInterval, ByokTier } from "@rakazo/contracts";
import type { BillingOrder, PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { isUniqueViolation } from "../database/prisma-errors.js";
import { runAsSystem, runAsSystemInTransaction } from "../database/row-security.js";
import { boundLockWaits, markOwnersTrialUsed } from "./billing.js";

/** Suggested window shown on the payment screen; late verified transfers still grant access. */
export const PREPAID_ORDER_TTL_MS = 30 * 60 * 1000;
const ORDER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ORDER_CODE_SUFFIX_LENGTH = 8;

/** Generates a short unambiguous order transfer code such as `VNB7K2Q9XM4`. */
export function generatePrepaidOrderCode(prefix = "VNB"): string {
  let suffix = "";
  for (let i = 0; i < ORDER_CODE_SUFFIX_LENGTH; i += 1) {
    suffix += ORDER_CODE_ALPHABET[randomInt(0, ORDER_CODE_ALPHABET.length)];
  }
  return `${prefix.toUpperCase()}${suffix}`;
}

/** Adds 1 UTC calendar month or 1 UTC calendar year, clamping end-of-month dates. */
export function addBillingPeriod(start: Date, interval: ByokInterval): Date {
  const months = interval === "year" ? 12 : 1;
  const targetYear = start.getUTCFullYear();
  const targetMonth = start.getUTCMonth() + months;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(start.getUTCDate(), lastDayOfTargetMonth);
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      day,
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
      start.getUTCMilliseconds(),
    ),
  );
}

/** Computes effective display status for an order (pending orders past `expiresAt` show as expired). */
export function effectiveOrderStatus(
  order: Pick<BillingOrder, "status" | "expiresAt">,
  now = new Date(),
): "pending" | "underpaid" | "paid" | "expired" {
  if (order.status === "paid") return "paid";
  if (order.status === "underpaid") return "underpaid";
  if (order.status === "expired" || order.expiresAt <= now) return "expired";
  return "pending";
}

const TIER_RANK: Record<ByokTier, number> = { standard: 0, pro: 1, max: 2, ultra: 3 };

export type PrepaidPlan = { tier: ByokTier; interval: ByokInterval };

/**
 * How a newly paid plan relates to the one running, following the usual subscription rules:
 * an upgrade (higher tier, or monthly to yearly) starts now and deducts what is left of the running
 * plan; a downgrade (lower tier, or yearly to monthly) and a renewal start when the running plan
 * ends. A yearly plan moves to a higher monthly tier only when it ends, since its remaining value
 * can exceed the new price.
 */
export function prepaidPlanChange(
  current: PrepaidPlan | null,
  next: PrepaidPlan,
): "start" | "renew" | "upgrade" | "downgrade" | "after_current" {
  if (!current) return "start";
  if (current.tier === next.tier && current.interval === next.interval) return "renew";
  const rank = TIER_RANK[next.tier] - TIER_RANK[current.tier];
  if (rank > 0) {
    return current.interval === "year" && next.interval === "month" ? "after_current" : "upgrade";
  }
  if (rank < 0) return "downgrade";
  return next.interval === "year" ? "upgrade" : "downgrade";
}

/** The paid plan running now; a trial or a lapsed plan is none. */
export function runningPrepaidPlan(
  account: {
    prepaid: boolean;
    status: string | null;
    byokTier: string | null;
    byokInterval: string | null;
    currentPeriodEndsAt: Date | null;
  } | null,
  now = new Date(),
): PrepaidPlan | null {
  if (!account?.prepaid || account.status !== "active") return null;
  if (!account.currentPeriodEndsAt || account.currentPeriodEndsAt <= now) return null;
  return { tier: planTier(account.byokTier), interval: planInterval(account.byokInterval) };
}

function planTier(value: string | null): ByokTier {
  return value === "pro" || value === "max" || value === "ultra" ? value : "standard";
}

function planInterval(value: string | null): ByokInterval {
  return value === "year" ? "year" : "month";
}

/**
 * What is left of the organization's paid periods, at each plan's price, rounded down to a whole
 * thousand đồng. Periods that have not started yet count in full.
 */
export async function prepaidRemainingValue(
  db: Pick<PrismaClient, "billingOrder">,
  organizationId: string,
  now = new Date(),
): Promise<number> {
  const orders = await runAsSystem("read remaining prepaid plan value", () =>
    db.billingOrder.findMany({
      where: { organizationId, status: "paid", supersededAt: null, periodEndsAt: { gt: now } },
      select: { amountMinor: true, creditMinor: true, periodStartsAt: true, periodEndsAt: true },
    }),
  );
  let value = 0;
  for (const order of orders) {
    if (!order.periodStartsAt || !order.periodEndsAt) continue;
    const length = order.periodEndsAt.getTime() - order.periodStartsAt.getTime();
    if (length <= 0) continue;
    const left =
      order.periodEndsAt.getTime() - Math.max(now.getTime(), order.periodStartsAt.getTime());
    value += ((order.amountMinor + order.creditMinor) * left) / length;
  }
  return Math.floor(value / 1000) * 1000;
}

export async function createPrepaidOrder(
  prisma: PrismaClient,
  input: {
    organizationId: string;
    createdByUserId?: string;
    tier: ByokTier;
    interval: ByokInterval;
    amountMinor: number;
    /** Value of the running plan an upgrade deducts; amountMinor is the price less it. */
    creditMinor?: number;
    currency: string;
    prefix?: string;
    buildInstruction: (draft: {
      orderId: string;
      orderCode: string;
    }) => Promise<BillingPrepaidPaymentInstruction>;
    now?: Date;
  },
): Promise<BillingOrder> {
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + PREPAID_ORDER_TTL_MS);

  for (let round = 0; round < 5; round += 1) {
    const orderCode = generatePrepaidOrderCode(input.prefix);
    try {
      const created = await runAsSystem("create prepaid billing order", () =>
        prisma.billingOrder.create({
          data: {
            organizationId: input.organizationId,
            createdByUserId: input.createdByUserId ?? null,
            orderCode,
            tier: input.tier,
            interval: input.interval,
            amountMinor: input.amountMinor,
            creditMinor: input.creditMinor ?? 0,
            currency: input.currency.toLowerCase(),
            status: "pending",
            receivedMinor: 0,
            expiresAt,
            createdAt: now,
          },
        }),
      );
      const instruction = await input.buildInstruction({
        orderId: created.id,
        orderCode: created.orderCode,
      });
      return await runAsSystem("store prepaid payment instructions", () =>
        prisma.billingOrder.update({
          where: { id: created.id },
          data: {
            qrImageUrl: instruction.qrImageUrl,
            bankCode: instruction.bankCode,
            bankName: instruction.bankName,
            accountNumber: instruction.accountNumber,
            accountHolder: instruction.accountHolder,
            transferContent: instruction.transferContent,
          },
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error) && round < 4) continue;
      throw error;
    }
  }
  throw new Error("Could not allocate a unique prepaid order code");
}

export async function findPrepaidOrderForOrganization(
  prisma: PrismaClient,
  input: { organizationId: string; orderId: string },
): Promise<BillingOrder | null> {
  return runAsSystem("read organization prepaid billing order", () =>
    prisma.billingOrder.findFirst({
      where: { id: input.orderId, organizationId: input.organizationId },
    }),
  );
}

export async function findPrepaidOrderByCode(
  prisma: PrismaClient,
  orderCode: string,
): Promise<BillingOrder | null> {
  return runAsSystem("find prepaid billing order by code", () =>
    prisma.billingOrder.findUnique({
      where: { orderCode: orderCode.trim().toUpperCase() },
    }),
  );
}

export async function listPrepaidOrdersForOrganization(
  prisma: PrismaClient,
  organizationId: string,
  limit = 50,
): Promise<BillingOrder[]> {
  return runAsSystem("list organization prepaid billing orders", () =>
    prisma.billingOrder.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
  );
}

export type RecordPrepaidTransferResult =
  | {
      outcome: "applied";
      granted: true;
      orderId: string;
      organizationId: string;
      tier: ByokTier;
      interval: ByokInterval;
      periodStartsAt: Date;
      periodEndsAt: Date;
      receivedMinor: number;
      amountMinor: number;
    }
  | {
      outcome: "underpaid";
      granted: false;
      orderId: string;
      organizationId: string;
      receivedMinor: number;
      amountMinor: number;
    }
  | {
      outcome: "duplicate_event" | "duplicate_order" | "unmatched";
      granted: false;
      orderId: string | null;
      organizationId: string | null;
    };

/**
 * Idempotently records a verified inbound bank transfer and settles any matching prepaid order.
 *
 * Guarantees:
 * - Webhook replay on `(provider, providerEventId)` is a no-op even under concurrency.
 * - A second transfer for an already-paid order is recorded as `duplicate_order` without extending.
 * - An underpayment is recorded without granting access; cumulative matching transfers grant once
 *   `receivedMinor >= amountMinor`.
 * - A transfer arriving after `order.expiresAt` still grants access because the buyer paid.
 * - Plan changes follow `prepaidPlanChange`: an upgrade starts now and replaces the periods it
 *   deducted; a renewal or downgrade starts when the paid periods end, switched by
 *   `scheduleOrderStart` and `applyPrepaidOrderPeriod`.
 * - An upgrade paid after the running plan lapsed owes its full price, so it is underpaid until then.
 */
export async function recordPrepaidTransfer(
  prisma: PrismaClient,
  input: {
    provider: string;
    transfer: BillingPrepaidTransfer;
    /**
     * Queues, in the settling transaction, the switch to a paid plan that starts later (a renewal
     * or a downgrade). See applyPrepaidOrderPeriod.
     */
    scheduleOrderStart?: (
      tx: Prisma.TransactionClient,
      start: { organizationId: string; orderId: string; startsAt: Date },
    ) => Promise<void>;
    now?: Date;
  },
): Promise<RecordPrepaidTransferResult> {
  const now = input.now ?? new Date();
  const { provider, transfer } = input;
  const matchedCode = transfer.orderCode?.trim().toUpperCase() || null;

  try {
    return await prisma.$transaction((tx) =>
      runAsSystemInTransaction(tx, "record prepaid billing transfer", async () => {
        await boundLockWaits(tx);

        // Lock matching order first (when present) so concurrent webhooks for the same order
        // serialize cleanly before inspecting payment dedupe and order state.
        let order: BillingOrder | null = null;
        if (matchedCode && transfer.direction === "in") {
          const lockedOrder = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT id
            FROM billing_orders
            WHERE "orderCode" = ${matchedCode}
            FOR UPDATE
          `);
          if (lockedOrder[0]?.id) {
            order = await tx.billingOrder.findUnique({ where: { id: lockedOrder[0].id } });
          }
        }

        const existingEvent = await tx.billingPayment.findUnique({
          where: {
            provider_providerEventId: {
              provider,
              providerEventId: transfer.providerEventId,
            },
          },
          select: { id: true, orderId: true },
        });
        if (existingEvent) {
          return {
            outcome: "duplicate_event" as const,
            granted: false as const,
            orderId: existingEvent.orderId,
            organizationId: order?.organizationId ?? null,
          };
        }

        const paymentBase = {
          provider,
          providerEventId: transfer.providerEventId,
          matchedCode,
          amountMinor: transfer.amountMinor,
          currency: transfer.currency.toLowerCase(),
          direction: transfer.direction,
          content: transfer.content,
          referenceCode: transfer.referenceCode ?? null,
          gateway: transfer.gateway ?? null,
          accountNumber: transfer.accountNumber ?? null,
          occurredAt: transfer.occurredAt ?? null,
          receivedAt: now,
        };

        if (!order || transfer.direction !== "in") {
          await tx.billingPayment.create({
            data: {
              ...paymentBase,
              orderId: null,
              outcome: "unmatched",
            },
          });
          return {
            outcome: "unmatched" as const,
            granted: false as const,
            orderId: null,
            organizationId: null,
          };
        }

        if (order.status === "paid") {
          await tx.billingPayment.create({
            data: {
              ...paymentBase,
              orderId: order.id,
              outcome: "duplicate_order",
            },
          });
          return {
            outcome: "duplicate_order" as const,
            granted: false as const,
            orderId: order.id,
            organizationId: order.organizationId,
          };
        }

        // Lock the account first: whether the running plan still has value decides what is due.
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO billing_accounts ("organizationId", "customerId", "prepaid", "createdAt", "updatedAt")
          VALUES (${order.organizationId}, ${`prepaid_${order.organizationId}`}, true, ${now}, ${now})
          ON CONFLICT ("organizationId") DO NOTHING
        `);
        await tx.$queryRaw(Prisma.sql`
          SELECT "organizationId"
          FROM billing_accounts
          WHERE "organizationId" = ${order.organizationId}
          FOR UPDATE
        `);
        const account = await tx.billingAccount.findUniqueOrThrow({
          where: { organizationId: order.organizationId },
        });

        const tier = planTier(order.tier);
        const interval = planInterval(order.interval);
        const running = runningPrepaidPlan(account, now);
        const change = prepaidPlanChange(running, { tier, interval });
        // An upgrade's deduction holds only while it is still an upgrade: paid after the running
        // plan lapsed or changed, the full price is due.
        let amountMinor = order.amountMinor;
        let creditMinor = order.creditMinor;
        if (creditMinor > 0 && change !== "upgrade") {
          amountMinor += creditMinor;
          creditMinor = 0;
        }

        const newReceivedMinor = order.receivedMinor + transfer.amountMinor;
        if (newReceivedMinor < amountMinor) {
          await tx.billingOrder.update({
            where: { id: order.id },
            data: {
              receivedMinor: newReceivedMinor,
              status: "underpaid",
              amountMinor,
              creditMinor,
            },
          });
          await tx.billingPayment.create({
            data: {
              ...paymentBase,
              orderId: order.id,
              outcome: "underpaid",
            },
          });
          return {
            outcome: "underpaid" as const,
            granted: false as const,
            orderId: order.id,
            organizationId: order.organizationId,
            receivedMinor: newReceivedMinor,
            amountMinor,
          };
        }

        // An upgrade restarts the cycle today; a renewal, a downgrade, and a yearly plan moving to
        // a higher monthly tier start when everything already paid for ends.
        const startsNow = change === "start" || change === "upgrade";
        const orderPeriodStart = startsNow ? now : (account.currentPeriodEndsAt ?? now);
        const orderPeriodEnd = addBillingPeriod(orderPeriodStart, interval);
        const planPrice = amountMinor + creditMinor;

        if (change === "upgrade") {
          // Their remaining value paid for part of this plan, so they no longer apply.
          await tx.billingOrder.updateMany({
            where: {
              organizationId: order.organizationId,
              status: "paid",
              supersededAt: null,
              periodEndsAt: { gt: now },
            },
            data: { supersededAt: now },
          });
        }

        await tx.billingAccount.update({
          where: { organizationId: order.organizationId },
          data: {
            prepaid: true,
            status: "active",
            ...(startsNow
              ? {
                  byokTier: tier,
                  byokInterval: interval,
                  byokPriceCents: planPrice,
                  subscriptionId: `prepaid_${order.id}`,
                  currentPeriodStartsAt: now,
                }
              : {}),
            seats: account.seats ?? 1,
            trialEndsAt: null,
            currentPeriodEndsAt: orderPeriodEnd,
            cancelAtPeriodEnd: false,
            endedAt: null,
            subscribedAt: account.subscribedAt ?? now,
            paidAt: account.paidAt ?? now,
            syncedAt: now,
          },
        });

        await tx.modelCreditAccount.upsert({
          where: { organizationId: order.organizationId },
          create: { organizationId: order.organizationId, mode: "byok" },
          update: { mode: "byok" },
        });

        await markOwnersTrialUsed(tx, { id: order.organizationId });

        await tx.billingOrder.update({
          where: { id: order.id },
          data: {
            status: "paid",
            amountMinor,
            creditMinor,
            receivedMinor: newReceivedMinor,
            paidAt: now,
            periodStartsAt: orderPeriodStart,
            periodEndsAt: orderPeriodEnd,
          },
        });

        await tx.billingPayment.create({
          data: {
            ...paymentBase,
            orderId: order.id,
            outcome: "applied",
          },
        });

        // The plan this order pays for takes over when its period starts.
        if (!startsNow) {
          await input.scheduleOrderStart?.(tx, {
            organizationId: order.organizationId,
            orderId: order.id,
            startsAt: orderPeriodStart,
          });
        }

        return {
          outcome: "applied" as const,
          granted: true as const,
          orderId: order.id,
          organizationId: order.organizationId,
          tier,
          interval,
          periodStartsAt: orderPeriodStart,
          periodEndsAt: orderPeriodEnd,
          receivedMinor: newReceivedMinor,
          amountMinor,
        };
      }),
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        outcome: "duplicate_event",
        granted: false,
        orderId: null,
        organizationId: null,
      };
    }
    throw error;
  }
}

/**
 * Switches the organization to the plan a paid order bought once that order's period has started.
 * A renewal or downgrade starts when the running plan ends, so until then the account keeps the
 * running plan. Safe to run more than once, and does nothing for an order an upgrade replaced.
 */
export async function applyPrepaidOrderPeriod(
  prisma: PrismaClient,
  input: { orderId: string; now?: Date },
): Promise<"applied" | "not_started" | "skipped"> {
  const now = input.now ?? new Date();
  return prisma.$transaction((tx) =>
    runAsSystemInTransaction(tx, "start a paid prepaid period", async () => {
      await boundLockWaits(tx);
      const order = await tx.billingOrder.findUnique({ where: { id: input.orderId } });
      if (
        order?.status !== "paid" ||
        order.supersededAt ||
        !order.periodStartsAt ||
        !order.periodEndsAt ||
        order.periodEndsAt <= now
      )
        return "skipped" as const;
      if (order.periodStartsAt > now) return "not_started" as const;
      await tx.$queryRaw(Prisma.sql`
        SELECT "organizationId"
        FROM billing_accounts
        WHERE "organizationId" = ${order.organizationId}
        FOR UPDATE
      `);
      const account = await tx.billingAccount.findUnique({
        where: { organizationId: order.organizationId },
      });
      if (!account) return "skipped" as const;
      // A later order may already have taken over.
      if (account.currentPeriodStartsAt && account.currentPeriodStartsAt > order.periodStartsAt)
        return "skipped" as const;
      await tx.billingAccount.update({
        where: { organizationId: order.organizationId },
        data: {
          status: "active",
          byokTier: planTier(order.tier),
          byokInterval: planInterval(order.interval),
          byokPriceCents: order.amountMinor + order.creditMinor,
          subscriptionId: `prepaid_${order.id}`,
          currentPeriodStartsAt: order.periodStartsAt,
          syncedAt: now,
        },
      });
      return "applied" as const;
    }),
  );
}
