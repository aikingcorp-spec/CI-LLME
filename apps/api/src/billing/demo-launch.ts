import { createHash } from "node:crypto";
import type { DemoQuoteInput } from "@rakazo/contracts";
import { commerceDemoEnabled, readCommerceConfig } from "@rakazo/contracts/commerce-config.server";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import {
  addBillingPeriod,
  PREPAID_ORDER_TTL_MS,
  prepaidPlanChange,
  remainingPrepaidPeriodValue,
  runAsSystem,
  runAsSystemInTransaction,
} from "@rakazo/db";
import { toQR } from "toqr";

type Store = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw" | "billingOrder">;
interface Receipt {
  code: string;
  organizationId: string;
  campaign: string;
  plan: DemoQuoteInput["plan"];
  interval: DemoQuoteInput["interval"];
  previous: string;
  originalVnd: number;
  discountVnd: number;
  creditVnd: number;
  totalVnd: number;
  renewalVnd: number;
  gifts: string[];
  expiresAt: Date;
  paidAt: Date | null;
  startsAt: Date | null;
  endsAt: Date | null;
  protectedUntil: Date | null;
  superseded: boolean;
}
const tier = (plan: Receipt["plan"]) =>
  plan === "team" ? ("pro" as const) : ("standard" as const);
function unavailable(): never {
  throw new ClientError("BAD_REQUEST", "Mã ưu đãi mẫu không hợp lệ hoặc đã hết hạn.");
}
async function history(db: Store, org: string) {
  return db.$queryRaw<
    Receipt[]
  >`SELECT * FROM demo_launch_orders WHERE "organizationId"=${org} AND "paidAt" IS NOT NULL ORDER BY sequence`;
}
function terms(rows: Receipt[], input: DemoQuoteInput, now: Date) {
  const running = rows.filter((r) => !r.superseded && r.endsAt && r.endsAt > now);
  const current = running.find((r) => r.startsAt && r.startsAt <= now);
  const change = prepaidPlanChange(
    current ? { tier: tier(current.plan), interval: current.interval } : null,
    { tier: tier(input.plan), interval: input.interval },
  );
  const creditVnd =
    change === "upgrade"
      ? remainingPrepaidPeriodValue(
          running.map((r) => ({
            amountMinor: r.totalVnd,
            receivedMinor: r.totalVnd,
            creditMinor: r.creditVnd,
            interval: r.interval,
            periodStartsAt: r.startsAt,
            periodEndsAt: r.endsAt,
          })),
          now,
        )
      : 0;
  const end = running.reduce((n, r) => Math.max(n, r.endsAt?.getTime() ?? 0), +now);
  return {
    change,
    creditVnd,
    currentEnd: current?.endsAt,
    start: change === "start" || change === "upgrade" ? now : new Date(end),
  };
}
export async function demoPioneer(db: PrismaClient, org: string) {
  if (!commerceDemoEnabled()) return undefined;
  const rows = await runAsSystem("read demo membership", () => history(db, org));
  const first = rows[0];
  if (!first) return undefined;
  const last = rows.at(-1)!;
  return {
    gifts: first.gifts,
    protectedUntil:
      last.protectedUntil &&
      last.endsAt &&
      last.endsAt > new Date() &&
      last.protectedUntil > new Date()
        ? last.protectedUntil.toISOString()
        : null,
    coupon:
      (await readCommerceConfig(true)).launchOffers.find((o) => o.id === first.campaign)?.coupon ??
      "",
  };
}
async function draft(db: Store, org: string, input: DemoQuoteInput) {
  if (!commerceDemoEnabled()) return unavailable();
  const { launchOffers, benefits } = await readCommerceConfig(true);
  const candidates = launchOffers.filter(
    (offer) =>
      offer.demo &&
      offer.plans.includes(input.plan) &&
      offer.coupon.toUpperCase() === input.coupon.toUpperCase(),
  );
  if (!candidates.length) return unavailable();
  const now = new Date();
  const rows = await history(db, org);
  const first = rows[0];
  const last = rows.at(-1);
  const activeOffer = candidates.find((offer) => now.getTime() < Date.parse(offer.endsAt));
  const offer = activeOffer ?? candidates.find((offer) => offer.id === first?.campaign);
  if (!offer) return unavailable();
  const active = Boolean(activeOffer);
  const listed = offer.monthlyVnd[input.plan] * (input.interval === "year" ? 10 : 1);
  const { creditVnd, start, currentEnd } = terms(rows, input, now);
  const protectedUntil =
    last?.campaign === offer.id &&
    last.endsAt &&
    last.endsAt > now &&
    last.protectedUntil &&
    last.protectedUntil > start
      ? last.protectedUntil
      : null;
  const previousPlan = rows.find((r) => r.campaign === offer.id && r.plan === input.plan);
  const locked =
    protectedUntil && previousPlan
      ? (previousPlan.renewalVnd / (previousPlan.interval === "year" ? 10 : 1)) *
        (input.interval === "year" ? 10 : 1)
      : listed;
  const renewalVnd = Math.min(listed, locked);
  const firstPayment =
    !first && !(await db.billingOrder.count({ where: { organizationId: org, status: "paid" } }));
  const discountVnd =
    active && firstPayment ? Math.floor((renewalVnd * offer.firstPaymentDiscountPercent) / 100) : 0;
  if (active && !first && offer.redemptionLimit !== null) {
    const [used] = await db.$queryRaw<
      { count: number }[]
    >`SELECT count(*)::int AS count FROM demo_launch_orders WHERE campaign=${offer.id} AND previous='' AND "paidAt" IS NOT NULL`;
    if ((used?.count ?? 0) >= offer.redemptionLimit)
      throw new ClientError("CONFLICT", "Đợt ưu đãi mẫu đã hết suất.");
  }
  const totalVnd = renewalVnd - discountVnd - creditVnd;
  if (totalVnd <= 0) throw new ClientError("CONFLICT", "Giá trị gói còn lại lớn hơn giá gói mới.");
  const gifts = first
    ? []
    : benefits
        .filter((i) => i.group === "gift" && i.plans.includes(input.plan))
        .map((i) => i.title);
  return {
    offer,
    now,
    continuityEnd: currentEnd,
    previous: last?.code ?? "",
    protectedUntil,
    quote: {
      ...input,
      coupon: offer.coupon,
      demo: true as const,
      originalVnd: listed,
      protectedSavingsVnd: listed - renewalVnd,
      renewalVnd,
      discountVnd,
      creditVnd,
      totalVnd,
      gifts,
    },
  };
}
export async function demoQuote(db: PrismaClient, org: string, input: DemoQuoteInput) {
  const { quote } = await runAsSystem("read demo quote", () => draft(db, org, input));
  const modules = toQR(
    ["VNBOT DEMO", input.plan, input.interval, quote.coupon, quote.totalVnd + " VND"].join(" | "),
  );
  const size = Math.sqrt(modules.length);
  const path = Array.from(modules, (bit, i) =>
    bit ? "M" + (i % size) + " " + Math.floor(i / size) + "h1v1h-1z" : "",
  ).join("");
  return { ...quote, qr: { size, path } };
}
export async function createDemoOrder(
  db: PrismaClient,
  org: string,
  input: DemoQuoteInput,
  expected: number,
) {
  if (!commerceDemoEnabled()) return unavailable();
  return db.$transaction((tx) =>
    runAsSystemInTransaction(tx, "open demo order", async () => {
      const { quote, now, offer, previous, protectedUntil, continuityEnd } = await draft(
        tx,
        org,
        input,
      );
      if (quote.totalVnd !== expected)
        throw new ClientError("CONFLICT", "Giá mẫu đã đổi. Hãy xem lại đơn.");
      const expiry = new Date(
        Math.min(
          now.getTime() + PREPAID_ORDER_TTL_MS,
          +now < Date.parse(offer.endsAt) ? Date.parse(offer.endsAt) : Infinity,
          continuityEnd?.getTime() ?? Infinity,
          protectedUntil?.getTime() ?? Infinity,
        ),
      );
      const code =
        "DEMO-" +
        createHash("sha256")
          .update(
            JSON.stringify([
              org,
              quote,
              previous,
              offer.id,
              offer.endsAt,
              protectedUntil,
              continuityEnd,
              now.toISOString().slice(0, 10),
            ]),
          )
          .digest("hex")
          .slice(0, 24);
      await tx.$executeRaw`INSERT INTO demo_launch_orders(code,"organizationId",campaign,plan,interval,previous,"originalVnd","discountVnd","creditVnd","totalVnd","renewalVnd",gifts,"expiresAt","protectedUntil")
 VALUES(${code},${org},${offer.id},${input.plan},${input.interval},${previous},${quote.originalVnd},${quote.discountVnd},${quote.creditVnd},${quote.totalVnd},${quote.renewalVnd},${quote.gifts}::text[],${expiry},${protectedUntil})
 ON CONFLICT(code) DO UPDATE
 SET "expiresAt" = EXCLUDED."expiresAt", "protectedUntil" = EXCLUDED."protectedUntil"
 WHERE demo_launch_orders."paidAt" IS NULL AND demo_launch_orders."expiresAt" <= ${now}`;
      return { code, totalVnd: quote.totalVnd };
    }),
  );
}
export async function simulateDemoOrder(
  db: PrismaClient,
  code: string,
  amount: number | undefined,
  confirm: boolean,
) {
  if (!commerceDemoEnabled()) return unavailable();
  return db.$transaction((tx) =>
    runAsSystemInTransaction(tx, "simulate demo order", async () => {
      const [order] = await tx.$queryRaw<
        Receipt[]
      >`SELECT * FROM demo_launch_orders WHERE code=${code} FOR UPDATE`;
      if (!order) throw new ClientError("NOT_FOUND", "Không tìm thấy đơn mẫu.");
      if (amount !== undefined && amount !== order.totalVnd)
        throw new ClientError("BAD_REQUEST", "Số tiền mô phỏng phải khớp đơn mẫu.");
      if (!confirm || order.paidAt)
        return {
          code,
          organizationId: order.organizationId,
          totalVnd: order.totalVnd,
          paid: Boolean(order.paidAt),
          demo: true,
        };
      await tx.$queryRaw`SELECT id FROM organization WHERE id=${order.organizationId} FOR UPDATE`;
      const config = await readCommerceConfig(true);
      const offer = config.launchOffers.find((o) => o.id === order.campaign);
      if (!offer) return unavailable();
      if (offer.redemptionLimit !== null)
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${offer.id}, 0))`;
      const rows = await history(tx, order.organizationId);
      const now = new Date();
      if (order.expiresAt <= now || (rows.at(-1)?.code ?? "") !== order.previous)
        throw new ClientError("CONFLICT", "Đơn mẫu đã cũ. Hãy tạo lại đơn.");
      if (!rows.length) {
        const current = await draft(tx, order.organizationId, {
          plan: order.plan,
          interval: order.interval,
          coupon: offer.coupon,
        });
        if (current.quote.totalVnd !== order.totalVnd)
          throw new ClientError("CONFLICT", "Giá mẫu đã đổi. Hãy tạo lại đơn.");
      }
      const { start, change } = terms(rows, { ...order, coupon: offer.coupon }, now);
      if (change === "upgrade")
        await tx.$executeRaw`UPDATE demo_launch_orders SET superseded=true WHERE "organizationId"=${order.organizationId} AND "paidAt" IS NOT NULL AND "endsAt">${now}`;
      const protectedUntil = rows.length ? order.protectedUntil : addBillingPeriod(now, "year");
      await tx.$executeRaw`UPDATE demo_launch_orders SET "paidAt"=${now},"startsAt"=${start},"endsAt"=${addBillingPeriod(start, order.interval)},"protectedUntil"=${protectedUntil} WHERE code=${code}`;
      return {
        code,
        organizationId: order.organizationId,
        totalVnd: order.totalVnd,
        paid: true,
        demo: true,
      };
    }),
  );
}
