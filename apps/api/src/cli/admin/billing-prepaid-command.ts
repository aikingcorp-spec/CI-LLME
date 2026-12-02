import { userInfo } from "node:os";
import { GraphileJobPublisher, PostgresRealtimeFanout } from "@rakazo/adapters";
import {
  findPrepaidOrderByCode,
  PREPAID_RETENTION_MS,
  prepaidRetentionEndsAt,
  recordAuditEvent,
  runAsSystem,
} from "@rakazo/db";
import { createBillingService } from "../../billing/billing.js";
import { simulateDemoOrder } from "../../billing/demo-launch.js";
import type { AdminCommand, AdminContext } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";
import { adminBillingProvider, publishAdminBillingChange } from "./billing-provider.js";

const ORDER_CODE_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d{0,11}$/;

export const billingSimulatePrepaidCommand: AdminCommand = {
  path: ["billing", "simulate-prepaid"],
  usage: "<order-code> [<amount-minor>] [--confirm]",
  flags: ["confirm"],
  parse: ([orderCode, rawAmount, ...extra], flags) => {
    if (!orderCode || !ORDER_CODE_PATTERN.test(orderCode) || extra.length) return null;
    let amountMinor: number | undefined;
    if (rawAmount !== undefined) {
      if (!POSITIVE_INT_PATTERN.test(rawAmount)) return null;
      amountMinor = Number.parseInt(rawAmount, 10);
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return null;
    }
    return (context) =>
      simulatePrepaidPayment(context, orderCode, amountMinor, flags.confirm === true);
  },
};

async function simulatePrepaidPayment(
  { prisma, pool, env }: AdminContext,
  orderCode: string,
  requestedAmountMinor: number | undefined,
  confirm: boolean,
) {
  const mode = env.nodeEnv ?? process.env.NODE_ENV;
  if (process.env.NODE_ENV === "production" || (mode !== "development" && mode !== "test")) {
    throw new AdminCommandError(
      "Chỉ được giả lập thanh toán trong môi trường phát triển hoặc kiểm thử.",
    );
  }
  if (/^DEMO-[0-9a-f]{24}$/.test(orderCode)) {
    const { organizationId, ...result } = await simulateDemoOrder(
      prisma,
      orderCode,
      requestedAmountMinor,
      confirm,
    );
    if (confirm && result.paid)
      await publishAdminBillingChange({ prisma, pool, env }, organizationId);
    return {
      text: [
        result.code,
        result.totalVnd + " đ",
        result.paid ? "Đã mô phỏng" : "Đơn mẫu chưa thanh toán",
      ].join(" · "),
      json: result,
    };
  }
  const provider = adminBillingProvider(env);
  if (!provider) throw new AdminCommandError("Billing is not configured");
  const buildSynthetic = provider.buildSyntheticPrepaidWebhook?.bind(provider);
  if (!buildSynthetic) {
    throw new AdminCommandError(
      "The configured billing provider does not support prepaid transfer simulation",
    );
  }
  const order = await findPrepaidOrderByCode(prisma, orderCode);
  if (!order) {
    throw new AdminCommandError(`No prepaid order matches code ${orderCode}`);
  }
  const amountMinor = requestedAmountMinor ?? Math.max(1, order.amountMinor - order.receivedMinor);

  if (!confirm) {
    return {
      text: [
        `Order ${order.orderCode} (${order.id}) for organization ${order.organizationId}: ${order.tier}/${order.interval}, status ${order.status}.`,
        `Required: ${order.amountMinor} ${order.currency.toUpperCase()}, received: ${order.receivedMinor} ${order.currency.toUpperCase()}.`,
        `Would simulate an inbound transfer of ${amountMinor} ${order.currency.toUpperCase()} through the billing webhook parser and settlement path.`,
        `Add --confirm to settle it.`,
      ].join("\n"),
      json: {
        orderId: order.id,
        orderCode: order.orderCode,
        organizationId: order.organizationId,
        tier: order.tier,
        interval: order.interval,
        status: order.status,
        currency: order.currency,
        amountMinor: order.amountMinor,
        receivedMinor: order.receivedMinor,
        simulatedAmountMinor: amountMinor,
        confirmed: false,
      },
    };
  }

  const synthetic = buildSynthetic({
    orderCode: order.orderCode,
    amountMinor,
  });
  const parsed = await provider.parseWebhook(synthetic.rawBody, synthetic.headers);
  if (typeof parsed !== "object" || parsed === null || !("prepaidTransfer" in parsed)) {
    throw new AdminCommandError("Synthetic webhook did not parse into an inbound prepaid transfer");
  }

  await recordAuditEvent({
    action: "billing.prepaid.simulation_requested",
    actor: { type: "system", label: "operator" },
    organizationId: order.organizationId,
    target: { type: "billing_order", id: order.id },
    metadata: {
      orderCode: order.orderCode,
      amountMinor,
      providerEventId: parsed.prepaidTransfer.providerEventId,
    },
  });

  const realtime = new PostgresRealtimeFanout({
    connectionString: env.realtimeDatabaseUrl,
    publisher: pool,
  });
  let settlement: Awaited<
    ReturnType<ReturnType<typeof createBillingService>["settlePrepaidTransfer"]>
  >;
  try {
    const billing = createBillingService({
      prisma,
      provider,
      realtime,
      // Only queues inside the settling transaction, so it needs no worker connection.
      jobs: new GraphileJobPublisher(pool),
      webOrigin: env.webOrigin,
    });
    settlement = await billing.settlePrepaidTransfer(parsed.prepaidTransfer);
  } finally {
    await realtime.close();
  }

  const periodEndsAt = "periodEndsAt" in settlement ? settlement.periodEndsAt : null;

  await recordAuditEvent({
    action: "billing.prepaid.simulated",
    actor: { type: "system", label: "operator" },
    organizationId: order.organizationId,
    target: { type: "billing_order", id: order.id },
    metadata: {
      orderCode: order.orderCode,
      amountMinor,
      providerEventId: parsed.prepaidTransfer.providerEventId,
      outcome: settlement.outcome,
      periodEndsAt: periodEndsAt?.toISOString() ?? null,
    },
  });

  return {
    text: `Simulated transfer of ${amountMinor} ${order.currency.toUpperCase()} for ${order.orderCode}: ${settlement.outcome}${periodEndsAt ? ` (active until ${periodEndsAt.toISOString()})` : ""}.`,
    json: {
      orderId: order.id,
      orderCode: order.orderCode,
      organizationId: order.organizationId,
      amountMinor,
      currency: order.currency,
      providerEventId: parsed.prepaidTransfer.providerEventId,
      outcome: settlement.outcome,
      periodEndsAt: periodEndsAt?.toISOString() ?? null,
      confirmed: true,
    },
  };
}

const DAYS_PATTERN = /^[1-9]\d{0,2}$/;

/**
 * Bank transfers that arrived without settling an order in full: no order matched their content, an
 * already paid order was paid again, or more than the price arrived. An operator checks each one
 * against the bank statement.
 */
export const billingPrepaidPaymentsCommand: AdminCommand = {
  path: ["billing", "prepaid-payments"],
  usage: "[<days>]",
  flags: [],
  parse: ([rawDays, ...extra]) => {
    if (extra.length || (rawDays !== undefined && !DAYS_PATTERN.test(rawDays))) return null;
    const days = rawDays === undefined ? 30 : Number.parseInt(rawDays, 10);
    return (context) => listPrepaidPaymentsToReconcile(context, days);
  },
};

async function listPrepaidPaymentsToReconcile({ prisma }: AdminContext, days: number) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [payments, overpaid, refunds] = await runAsSystem(
    "list prepaid payments to reconcile",
    () =>
      Promise.all([
        prisma.billingPayment.findMany({
          where: { outcome: { in: ["unmatched", "duplicate_order"] }, receivedAt: { gte: since } },
          orderBy: { receivedAt: "desc" },
          select: {
            id: true,
            outcome: true,
            amountMinor: true,
            currency: true,
            content: true,
            referenceCode: true,
            receivedAt: true,
            order: { select: { orderCode: true, organizationId: true } },
          },
        }),
        prisma.$queryRaw<
          Array<{
            orderCode: string;
            organizationId: string;
            amountMinor: number;
            receivedMinor: number;
          }>
        >`
        SELECT "orderCode", "organizationId", "amountMinor", "receivedMinor"
        FROM billing_orders
        WHERE status = 'paid' AND "receivedMinor" > "amountMinor" AND "paidAt" >= ${since}
        ORDER BY "paidAt" DESC
      `,
        prisma.billingRefundRecord.findMany({
          where: { recordedAt: { gte: since } },
          orderBy: { recordedAt: "desc" },
        }),
      ]),
  );
  const lines = [
    ...refunds.map(
      (r) =>
        `refunded  ${r.amountVnd} VND  payment ${r.paymentId}  ${r.recordedAt.toISOString()}  ${r.operator}  ${r.reason}`,
    ),
    ...payments.map(
      (payment) =>
        `${payment.receivedAt.toISOString()}  ${payment.outcome}  ${payment.amountMinor} ${payment.currency.toUpperCase()}  order ${payment.order?.orderCode ?? "-"}  ref ${payment.referenceCode ?? "-"}  content "${payment.content}"  payment ${payment.id}`,
    ),
    ...overpaid.map(
      (order) =>
        `overpaid  order ${order.orderCode}  received ${order.receivedMinor} of ${order.amountMinor}`,
    ),
  ];
  return {
    text: lines.length
      ? lines.join("\n")
      : `No prepaid payments to reconcile in the last ${days} days.`,
    json: { days, payments, overpaid, refunds },
  };
}

export const billingPastRetentionCommand: AdminCommand = {
  path: ["billing", "past-retention"],
  usage: "",
  flags: [],
  parse: (args) =>
    args.length
      ? null
      : async ({ prisma }) => {
          const rows = await runAsSystem("list expired prepaid data for operator review", () =>
            prisma.billingAccount.findMany({
              where: {
                OR: [
                  { retentionEndsAt: { lte: new Date() } },
                  {
                    prepaid: true,
                    status: "trialing",
                    paidAt: null,
                    trialEndsAt: { lte: new Date(Date.now() - PREPAID_RETENTION_MS) },
                  },
                ],
              },
              select: {
                organizationId: true,
                currentPeriodEndsAt: true,
                prepaid: true,
                status: true,
                paidAt: true,
                trialEndsAt: true,
                retentionEndsAt: true,
              },
              orderBy: [{ retentionEndsAt: "asc" }, { organizationId: "asc" }],
            }),
          );
          const organizations = rows.map((row) => ({
            organizationId: row.organizationId,
            currentPeriodEndsAt: row.currentPeriodEndsAt,
            retentionEndsAt: prepaidRetentionEndsAt(row),
          }));
          return {
            json: { organizations },
            text: organizations
              .map((row) => `${row.organizationId}  ${row.retentionEndsAt?.toISOString()}`)
              .join("\n"),
          };
        },
};

export const billingRefundRecordCommand: AdminCommand = {
  path: ["billing", "refund-record"],
  usage: '<paymentId|orderId> <amountVnd> --reason "<text>"',
  flags: [],
  stringFlags: ["reason"],
  parse: ([id, rawAmount, ...extra], flags) => {
    const reason = typeof flags.reason === "string" && flags.reason.trim();
    if (!id || !rawAmount || extra.length || !reason || !POSITIVE_INT_PATTERN.test(rawAmount))
      return null;
    const amountVnd = Number(rawAmount);
    return ({ prisma }) =>
      runAsSystem("record a manual prepaid refund", () =>
        prisma.$transaction(async (tx) => {
          const payments = await tx.$queryRaw<
            { id: string; amountMinor: number; outcome: string }[]
          >`
            SELECT id, "amountMinor", outcome FROM billing_payments
            WHERE (id=${id} OR "orderId"=${id}) AND direction='in' AND lower(currency)='vnd'
            ORDER BY id FOR UPDATE`;
          const candidates =
            payments.length > 1
              ? payments.filter((p) => p.outcome === "duplicate_order")
              : payments;
          if (candidates.length !== 1)
            throw new AdminCommandError("Chọn mã giao dịch nhận tiền cụ thể.");
          const payment = candidates[0]!;
          const refunded = await tx.billingRefundRecord.aggregate({
            where: { paymentId: payment.id },
            _sum: { amountVnd: true },
          });
          if (amountVnd + (refunded._sum.amountVnd ?? 0) > payment.amountMinor)
            throw new AdminCommandError("Tổng tiền hoàn vượt số tiền đã nhận.");
          const record = await tx.billingRefundRecord.create({
            data: { paymentId: payment.id, amountVnd, reason, operator: userInfo().username },
          });
          return {
            text: `Đã ghi nhận hoàn ${amountVnd} đ cho giao dịch ${payment.id}.`,
            json: record,
          };
        }),
      );
  },
};
