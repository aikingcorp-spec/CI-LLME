import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { effectiveBillingStatus } from "./billing.js";
import {
  addBillingPeriod,
  effectiveOrderStatus,
  generatePrepaidOrderCode,
  prepaidPlanChange,
  prepaidRetentionEndsAt,
  recordPrepaidTransfer,
  runningPrepaidPlan,
} from "./prepaid.js";

describe("prepaid period and expiry helpers", () => {
  it("generates uppercase unambiguous order codes with prefix", () => {
    const code = generatePrepaidOrderCode("VNB");
    expect(code).toMatch(/^VNB[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
  });

  it("extends monthly and yearly periods with UTC month-end clamping", () => {
    expect(addBillingPeriod(new Date("2026-01-31T10:00:00Z"), "month").toISOString()).toBe(
      "2026-02-28T10:00:00.000Z",
    );
    expect(addBillingPeriod(new Date("2026-11-26T12:00:00Z"), "month").toISOString()).toBe(
      "2026-12-26T12:00:00.000Z",
    );
    expect(addBillingPeriod(new Date("2026-11-26T12:00:00Z"), "year").toISOString()).toBe(
      "2027-11-26T12:00:00.000Z",
    );
  });

  it("treats expired prepaid active and trialing accounts as canceled while keeping non-prepaid unchanged", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(
      effectiveBillingStatus(
        {
          status: "active",
          prepaid: true,
          currentPeriodEndsAt: new Date("2026-11-30T23:59:59Z"),
        },
        now,
      ),
    ).toBe("canceled");
    expect(
      effectiveBillingStatus(
        {
          status: "trialing",
          prepaid: true,
          trialEndsAt: new Date("2026-12-01T00:00:00Z"),
        },
        now,
      ),
    ).toBe("canceled");
    expect(
      effectiveBillingStatus(
        {
          status: "active",
          prepaid: true,
          currentPeriodEndsAt: new Date("2026-12-02T00:00:00Z"),
        },
        now,
      ),
    ).toBe("active");
    expect(
      effectiveBillingStatus(
        {
          status: "active",
          prepaid: false,
          currentPeriodEndsAt: new Date("2026-11-01T00:00:00Z"),
        },
        now,
      ),
    ).toBe("active");
  });

  it("computes effective order display status", () => {
    const now = new Date("2026-11-26T12:00:00Z");
    expect(
      effectiveOrderStatus({ status: "pending", expiresAt: new Date("2026-11-26T12:15:00Z") }, now),
    ).toBe("pending");
    expect(
      effectiveOrderStatus({ status: "pending", expiresAt: new Date("2026-11-26T11:59:00Z") }, now),
    ).toBe("expired");
    expect(
      effectiveOrderStatus(
        { status: "underpaid", expiresAt: new Date("2026-11-26T11:00:00Z") },
        now,
      ),
    ).toBe("underpaid");
    expect(
      effectiveOrderStatus({ status: "paid", expiresAt: new Date("2026-11-26T11:00:00Z") }, now),
    ).toBe("paid");
  });
});

describe("prepaid plan changes", () => {
  const plan = (tier: "standard" | "pro" | "max", interval: "month" | "year") => ({
    tier,
    interval,
  });

  it("follows the usual subscription rules", () => {
    expect(prepaidPlanChange(null, plan("pro", "month"))).toBe("start");
    expect(prepaidPlanChange(plan("pro", "month"), plan("pro", "month"))).toBe("renew");
    expect(prepaidPlanChange(plan("standard", "month"), plan("pro", "month"))).toBe("upgrade");
    expect(prepaidPlanChange(plan("standard", "month"), plan("standard", "year"))).toBe("upgrade");
    expect(prepaidPlanChange(plan("standard", "month"), plan("pro", "year"))).toBe("upgrade");
    expect(prepaidPlanChange(plan("standard", "year"), plan("pro", "year"))).toBe("upgrade");
    expect(prepaidPlanChange(plan("pro", "month"), plan("standard", "month"))).toBe("downgrade");
    expect(prepaidPlanChange(plan("pro", "month"), plan("standard", "year"))).toBe("downgrade");
    expect(prepaidPlanChange(plan("standard", "year"), plan("standard", "month"))).toBe(
      "downgrade",
    );
    // Its remaining value could exceed the new price, so it waits for the year to end.
    expect(prepaidPlanChange(plan("standard", "year"), plan("pro", "month"))).toBe("after_current");
  });

  it("counts only a paid plan that is still running", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const later = new Date("2026-12-20T00:00:00Z");
    const base = {
      prepaid: true,
      byokTier: "pro",
      byokInterval: "month",
      currentPeriodEndsAt: later,
    };
    expect(runningPrepaidPlan({ ...base, status: "active" }, now)).toEqual(plan("pro", "month"));
    expect(runningPrepaidPlan({ ...base, status: "trialing" }, now)).toBeNull();
    expect(runningPrepaidPlan({ ...base, status: "active" }, new Date("2027-01-01"))).toBeNull();
    expect(runningPrepaidPlan({ ...base, status: "active", prepaid: false }, now)).toBeNull();
    expect(runningPrepaidPlan(null, now)).toBeNull();
  });
});

it("records a currency mismatch as unmatched even for the right order and recipient", async () => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    $executeRaw: vi.fn(),
    billingOrder: {
      findUnique: vi.fn(async () => ({
        id: "order",
        organizationId: "org",
        currency: "vnd",
        accountNumber: "123",
      })),
    },
    billingPayment: { findFirst: vi.fn(async () => null), create: vi.fn() },
  };
  tx.$queryRaw
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: "order" }]);
  const db = {
    $transaction: (work: (tx: unknown) => unknown) => work(tx),
  } as unknown as PrismaClient;
  const result = await recordPrepaidTransfer(db, {
    provider: "test",
    transfer: {
      providerEventId: "evt",
      orderCode: "ORDER",
      direction: "in",
      currency: "usd",
      accountNumber: "123",
      amountMinor: 200000,
      content: "ORDER",
    },
  });
  expect(tx.billingOrder.findUnique).toHaveBeenCalled();
  expect(result).toMatchObject({ outcome: "unmatched", granted: false });
  expect(tx.billingPayment.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ orderId: null, outcome: "unmatched", currency: "usd" }),
  });
});
it("computes the trial deadline from its recorded expiry and respects paid retention", () => {
  const account = {
    prepaid: true,
    status: "trialing",
    paidAt: null,
    retentionEndsAt: null,
    trialEndsAt: new Date("2026-12-30T18:00:00Z"),
  };
  expect(prepaidRetentionEndsAt(account)?.toISOString()).toBe("2027-01-29T18:00:00.000Z");
  expect(prepaidRetentionEndsAt({ ...account, status: "active", trialEndsAt: null })).toBeNull();
  const end = new Date("2027-03-04T12:00:00Z");
  expect(prepaidRetentionEndsAt({ ...account, paidAt: new Date(), retentionEndsAt: end })).toEqual(
    end,
  );
});
