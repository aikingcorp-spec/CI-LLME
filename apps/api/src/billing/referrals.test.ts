import type { BillingProvider } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { FREE_MONTH_DAYS } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { createReferrals } from "./referrals.js";

/** Just the reads and writes a claim makes, so the self-referral rule runs offline. */
function fakeDatabase(referrerMembers: string[]) {
  const createMany = vi.fn(async () => ({ count: 1 }));
  const prisma = {
    referralCode: {
      findUnique: vi.fn(async () => ({ organizationId: "org-referrer", code: "abc" })),
    },
    billingAccount: { findUnique: vi.fn(async () => null) },
    member: {
      count: vi.fn(async ({ where }: { where: { userId: string } }) =>
        referrerMembers.includes(where.userId) ? 1 : 0,
      ),
    },
    referral: { createMany },
  } as unknown as PrismaClient;
  return { prisma, createMany };
}

const provider = { grantBalanceCredit: vi.fn() } as unknown as BillingProvider;

describe("referral claims", () => {
  it("records a friend's claim", async () => {
    const { prisma, createMany } = fakeDatabase(["user-referrer"]);
    const referrals = createReferrals({ prisma, provider, webOrigin: "https://app.test" });
    expect(referrals.enabled).toBe(true);
    await referrals.claim("org-friend", "abc", "user-friend");
    expect(createMany).toHaveBeenCalledOnce();
  });

  it("ignores a code from an organization the claiming owner belongs to", async () => {
    const { prisma, createMany } = fakeDatabase(["user-referrer", "user-owner"]);
    const referrals = createReferrals({ prisma, provider, webOrigin: "https://app.test" });
    await referrals.claim("org-second", "abc", "user-owner");
    expect(createMany).not.toHaveBeenCalled();
  });
});

describe("SePay prepaid referrals", () => {
  function createPrepaidProvider(): BillingProvider {
    return {
      describe: () => ({ id: "sepay", capabilities: { prepaid: true } }),
      getCustomerSubscription: vi.fn(),
    } as unknown as BillingProvider;
  }

  function fakeSettleDatabase(options?: {
    referrerBilling?: { customerId: string; status: string } | null;
    creditMode?: string | null;
  }) {
    let outcome: string | null = null;
    let rewardedAt: Date | null = null;
    let storedCardFingerprint: string | null = null;
    const extendUpdates: unknown[] = [];

    const prisma = {
      referralCode: {
        findUnique: vi.fn(async () => ({ organizationId: "org-referrer", code: "VN123456" })),
        create: vi.fn(),
      },
      referral: {
        count: vi.fn(async () => 0),
        findUnique: vi.fn(async () => ({
          outcome,
          rewardedAt,
          referrerOrganizationId: "org-referrer",
          referrer: {
            billing: options?.referrerBilling ?? null,
            modelCredits: options?.creditMode ? { mode: options.creditMode } : null,
          },
        })),
        findUniqueOrThrow: vi.fn(async () => ({ outcome })),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { outcome?: null; rewardedAt?: null };
            data: { outcome?: string; cardFingerprint?: string | null; rewardedAt?: Date };
          }) => {
            if (where.outcome === null && outcome === null) {
              outcome = data.outcome ?? null;
              storedCardFingerprint = data.cardFingerprint ?? null;
              return { count: 1 };
            }
            if (where.rewardedAt === null && rewardedAt === null) {
              rewardedAt = data.rewardedAt ?? new Date();
              return { count: 1 };
            }
            return { count: 0 };
          },
        ),
      },
      modelCreditAccount: {
        upsert: vi.fn(async () => ({
          organizationId: "org-referrer",
        })),
      },
      user: {
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      $executeRaw: vi.fn(async (...args: unknown[]) => {
        extendUpdates.push(args);
        return 1;
      }),
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    } as unknown as PrismaClient;

    return {
      prisma,
      getOutcome: () => outcome,
      getRewardedAt: () => rewardedAt,
      getStoredCardFingerprint: () => storedCardFingerprint,
      extendUpdates,
    };
  }

  it("enables referrals on prepaid deployments even without grantBalanceCredit", async () => {
    const db = fakeSettleDatabase();
    const referrals = createReferrals({
      prisma: db.prisma,
      provider: createPrepaidProvider(),
      webOrigin: "https://app.test",
    });

    expect(referrals.enabled).toBe(true);
    await expect(referrals.status("org-referrer", true)).resolves.toEqual({
      url: "https://app.test/sign-up?ref=VN123456",
      rewards: 0,
    });
  });

  it("settles prepaid referrals without cardFingerprint by granting a free_period reward", async () => {
    const db = fakeSettleDatabase({
      referrerBilling: { customerId: "sepay_org-referrer", status: "active" },
    });
    const prepaidProvider = createPrepaidProvider();
    const referrals = createReferrals({
      prisma: db.prisma,
      provider: prepaidProvider,
      webOrigin: "https://app.test",
    });

    await referrals.settle("org-friend", undefined);

    expect(prepaidProvider.getCustomerSubscription).not.toHaveBeenCalled();
    expect(db.getOutcome()).toBe("free_period");
    expect(db.getStoredCardFingerprint()).toBeNull();
    expect(db.getRewardedAt()).toBeInstanceOf(Date);
    expect(db.extendUpdates).toHaveLength(1);
    const [_sqlStrings, daysArg, orgArg] = db.extendUpdates[0] as [unknown, number, string];
    expect(daysArg).toBe(FREE_MONTH_DAYS);
    expect(orgArg).toBe("org-referrer");
  });

  it("keeps requiring cardFingerprint and refusing self-card matches on non-prepaid providers", async () => {
    const db = fakeSettleDatabase({
      referrerBilling: { customerId: "cus_123", status: "active" },
    });
    const stripeLike = {
      describe: () => ({ id: "stripe", capabilities: { prepaid: false } }),
      grantBalanceCredit: vi.fn(),
      getCustomerSubscription: vi.fn(async () => ({ cardFingerprint: "fp_same" })),
    } as unknown as BillingProvider;
    const referrals = createReferrals({
      prisma: db.prisma,
      provider: stripeLike,
      webOrigin: "https://app.test",
    });

    // Missing cardFingerprint does not settle on card-based providers.
    await referrals.settle("org-friend", undefined);
    expect(db.getOutcome()).toBeNull();

    // Matching cardFingerprint still declines.
    await referrals.settle("org-friend", "fp_same");
    expect(db.getOutcome()).toBe("declined");
    expect(stripeLike.grantBalanceCredit).not.toHaveBeenCalled();
  });
});
