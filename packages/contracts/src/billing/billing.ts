import * as z from "zod";
import type { BotShareSnapshot } from "../bots/bot-share.js";
import type { ComputerSize, PaidComputerSize } from "../computers/computer.js";
import { PaidComputerSizeSchema } from "../computers/computer.js";

export const MODEL_CREDIT_AMOUNTS = [2000, 3000, 5000, 10000, 20000] as const;
/** Amounts no longer offered that existing purchases and subscriptions may still carry. */
export const RETIRED_MODEL_CREDIT_AMOUNTS = [1000, 50000] as const;

/**
 * The allowance rate for historical runs and providers that cannot confirm their machine size.
 */
export const SANDBOX_HOURLY_COST_MICROS = 200_000;
export const SANDBOX_SIZE_HOURLY_COST_MICROS = {
  standard: 50_000,
  large: 100_000,
  xlarge: SANDBOX_HOURLY_COST_MICROS,
} satisfies Record<PaidComputerSize, number>;

export function computerSizesUpTo(max: PaidComputerSize): ComputerSize[] {
  return PaidComputerSizeSchema.options.slice(0, PaidComputerSizeSchema.options.indexOf(max) + 1);
}
/** What a trial may spend on computers, in cents; ending the trial early starts the full allowance. */
export const PREPAID_TRIAL_COMPUTER_CENTS = 18;
export const TRIAL_SANDBOX_ALLOWANCE_CENTS = 300;
/** The share of a monthly credit plan an organization may also spend on computers. */
export const CREDITS_SANDBOX_ALLOWANCE_PERCENT = 20;
/** The share of a plan's monthly price an organization may spend on included speech. */
export const SPEECH_ALLOWANCE_PERCENT = 20;
/** What a paid plan may spend each month on hosted image and video generation, in cents. */
export const MEDIA_ALLOWANCE_CENTS = 100;

/** Computer hours an allowance in cents buys. */
export function sandboxAllowanceHours(
  allowanceCents: number,
  hourMicros = SANDBOX_HOURLY_COST_MICROS,
): number {
  return (allowanceCents * 10_000) / hourMicros;
}

export const ByokTierSchema = z.enum(["standard", "pro", "max", "ultra"]);
export type ByokTier = z.infer<typeof ByokTierSchema>;

export interface ByokTierTerms {
  storageLimitBytes: number | null;
  name: string;
  /** Monthly price in cents; `null` on Standard makes the own-model plan free, and hides any other tier. */
  monthlyPriceCents: number | null;
  /** Yearly price in cents; `null` offers the tier monthly only. */
  annualPriceCents: number | null;
  /** What the organization may spend on computers each month, in cents. */
  computerAllowanceCents: number;
  computerSize: PaidComputerSize;
}

/**
 * The currency `BYOK_TIERS` prices are in, each amount in its smallest unit (cents for USD,
 * đồng for VND). A deployment that bills in another currency changes it with the prices.
 */
export const PLAN_CURRENCY = "usd";

/**
 * The own-model plan's tiers, in order. Standard is the plan new organizations start on; the
 * others add computer hours and may offer bigger computers.
 */
export const BYOK_TIERS: Record<ByokTier, ByokTierTerms> = {
  standard: {
    storageLimitBytes: 10_000_000_000,
    name: "Starter",
    monthlyPriceCents: 1500,
    annualPriceCents: 14400,
    computerAllowanceCents: 500,
    computerSize: "standard",
  },
  pro: {
    storageLimitBytes: 30_000_000_000,
    name: "Team",
    monthlyPriceCents: 4900,
    annualPriceCents: 46800,
    computerAllowanceCents: 2000,
    computerSize: "large",
  },
  max: {
    storageLimitBytes: null,
    name: "Max",
    monthlyPriceCents: 9900,
    annualPriceCents: 94800,
    computerAllowanceCents: 4000,
    computerSize: "xlarge",
  },
  ultra: {
    storageLimitBytes: null,
    name: "Ultra",
    monthlyPriceCents: 19900,
    annualPriceCents: 190800,
    computerAllowanceCents: 12000,
    computerSize: "xlarge",
  },
};

/** Prepaid plans share the existing tier ids and storage and size entitlements. */
export const PREPAID_TIERS = {
  standard: { ...BYOK_TIERS.standard, memberLimit: 5 },
  pro: { ...BYOK_TIERS.pro, memberLimit: 20, computerAllowanceCents: 1500 },
};
export function prepaidTierTerms(tier: string | null | undefined) {
  return tier === "standard" || tier === "pro" ? PREPAID_TIERS[tier] : null;
}
export const PREPAID_HOSTED_MEDIA = {
  status: "coming_soon",
  speech: 0,
  image: 0,
  video: 0,
} as const;
export const PLAN_MEMBER_LIMIT = "PLAN_MEMBER_LIMIT";

/** The tier's price for new subscriptions billed every `interval`; null when it is not offered. */
export function byokTierPriceCents(tier: ByokTier, interval: ByokInterval): number | null {
  if (BYOK_TIERS.standard.monthlyPriceCents === null) return null;
  const terms = BYOK_TIERS[tier];
  if (terms.monthlyPriceCents === null) return null;
  return interval === "year" ? terms.annualPriceCents : terms.monthlyPriceCents;
}
/**
 * An invited friend's first trial, in weeks; the invite copy and the trial both read it. The copy
 * is written for a plural number of weeks, so check its wording in every language if this changes.
 */
export const INVITED_TRIAL_WEEKS = 2;
/** Length of a new organization's free trial of the own-model plan, in days. */
export const TRIAL_DAYS = 7;
export const ByokIntervalSchema = z.enum(["month", "year"]);
export type ByokInterval = z.infer<typeof ByokIntervalSchema>;
export const DEFAULT_MONTHLY_CREDIT_AMOUNT = 3000;
export const ModelCreditAmountSchema = z.union(
  MODEL_CREDIT_AMOUNTS.map((amount) => z.literal(amount)),
);
/** An amount a purchase or monthly plan may already carry, retired ones included. */
export const HeldCreditAmountSchema = z.union(
  [...MODEL_CREDIT_AMOUNTS, ...RETIRED_MODEL_CREDIT_AMOUNTS].map((amount) => z.literal(amount)),
);
export type HeldCreditAmount = z.infer<typeof HeldCreditAmountSchema>;

/** The amounts to pick from, keeping a plan's retired amount so it still shows as chosen. */
export function creditAmountChoices(current: HeldCreditAmount): HeldCreditAmount[] {
  const offered: HeldCreditAmount[] = [...MODEL_CREDIT_AMOUNTS];
  return offered.includes(current) ? offered : [...offered, current];
}

/** Where checkout returns: the mobile app's in-app browser instead of the web app. */
export const BillingClientSchema = z.literal("mobile").optional();
/** The deep link the API sends a mobile checkout back to; it closes the in-app browser. */
export const MOBILE_BILLING_CALLBACK_URL = "rakazo://billing";

export const BILLING_CANCELLATION_REASONS = [
  "too_expensive",
  "missing_features",
  "switched_service",
  "unused",
  "customer_service",
  "too_complex",
  "low_quality",
  "other",
] as const;
export type BillingCancellationReason = (typeof BILLING_CANCELLATION_REASONS)[number];

export const BillingStatusSchema = z.object({
  funding: z.enum(["byok", "credits"]).nullable().optional(),
  balanceUsd: z.number().optional(),
  monthlyAmountCents: z.number().int().positive().nullable().optional(),
  creditPurchasesEnabled: z.boolean().optional(),
  /** Monthly price of the own-key plan, as subscribed when the organization has it; `null` when free. */
  byokPriceCents: z.number().int().positive().nullable().optional(),
  /** How often `byokPriceCents` bills. Absent from older servers, which bill monthly. */
  byokInterval: ByokIntervalSchema.optional(),
  /** Yearly price of the own-key plan's tier for new subscriptions, when offered. */
  byokAnnualPriceCents: z.number().int().positive().nullable().optional(),
  /** The own-key plan's tier: the subscribed one, else Standard. Absent from older servers. */
  byokTier: ByokTierSchema.optional(),
  /** The tiers on offer, in order; absent when the own-key plan is free. */
  byokTiers: z
    .array(
      z.object({
        tier: ByokTierSchema,
        name: z.string(),
        monthlyPriceCents: z.number().int().positive(),
        annualPriceCents: z.number().int().positive().nullable(),
        computerSize: PaidComputerSizeSchema,
        computerHours: z.number().nonnegative(),
        hoursAtPlanSize: z.number().nonnegative().optional(),
        memberLimit: z.number().int().positive().optional(),
        storageLimitBytes: z.number().nonnegative().nullable().optional(),
        /** The advertised size is a maximum and hours are measured at Standard. */
        computerSizeChoice: z.literal(true).optional(),
      }),
    )
    .optional(),
  /** End of an unpaid own-key organization's free period. */
  byokFreeUntil: z.string().nullable().optional(),
  access: z.boolean(),
  /** Only organization owners start checkout or open the billing portal. */
  canManage: z.boolean(),
  canPay: z.boolean().optional(),
  trialAvailable: z.boolean(),
  trialDays: z.number().int().nonnegative(),
  state: z.enum([
    "none",
    "trialing",
    "active",
    "past_due",
    "incomplete",
    "unpaid",
    "paused",
    "canceled",
  ]),
  price: z
    .object({
      amount: z.number().int().nonnegative(),
      currency: z.string(),
      interval: z.enum(["day", "week", "month", "year"]),
      intervalCount: z.number().int().positive(),
    })
    .nullable(),
  memberUsagePercent: z.number().nonnegative().optional(),
  computerUsagePercent: z.number().nonnegative().optional(),
  computerUsageMicros: z.object({ used: z.number(), limit: z.number() }).optional(),
  hostedMedia: z
    .object({
      status: z.literal("coming_soon"),
      speech: z.literal(0),
      image: z.literal(0),
      video: z.literal(0),
    })
    .optional(),
  contactPlan: z
    .object({ name: z.literal("Business"), price: z.null(), checkout: z.literal(false) })
    .optional(),
  seats: z.number().int().nonnegative(),
  trialEndsAt: z.string().nullable(),
  currentPeriodEndsAt: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  hasCustomer: z.boolean(),
  /** Computer hours left in the current allowance period; absent when computers have no limit. */
  computerHoursLeft: z.number().nonnegative().nullable().optional(),
  /** Hours are counted at the Standard size's rate; larger sizes use them faster. */
  standardComputerHours: z.literal(true).optional(),
  /** Next allowance renewal, distinct from a yearly subscription payment. */
  computerHoursResetAt: z.string().nullable().optional(),
  /**
   * This period's balance for hosted image and video generation, apart from computer hours;
   * absent where hosted media is not metered or the plan includes none.
   */
  media: z
    .object({ leftCents: z.number().int().nonnegative(), limitCents: z.number().int().positive() })
    .optional(),
  /** Present once the organization has subscribed: its invite link and free months earned. */
  referral: z
    .object({ url: z.string().url(), rewards: z.number().int().nonnegative() })
    .nullable()
    .optional(),
  /** True when the deployment uses prepaid bank-transfer billing (no auto-renew). */
  prepaid: z.boolean().optional(),
  demoPioneer: z
    .object({
      coupon: z.string(),
      protectedUntil: z.string().nullable(),
      gifts: z.array(z.string()),
    })
    .optional(),
  retentionEndsAt: z.iso.datetime().optional(),
  /** True when starting a free trial requires verifying a phone number by one-time code. */
  phoneTrialRequired: z.boolean().optional(),
});
export type BillingStatus = z.infer<typeof BillingStatusSchema>;

export const PREPAID_EXPORT_FIELDS = {
  name: "tên",
  description: "mô tả",
  color: "linh vật",
  avatarSet: "linh vật",
  instructions: "lời dặn",
  skills: "kỹ năng bot sử dụng",
  routines: "lịch chạy",
} satisfies Record<Exclude<keyof BotShareSnapshot, "version">, string>;
export const PREPAID_BOT_EXPORT_DETAIL =
  "Đi theo bot: " +
  [...new Set(Object.values(PREPAID_EXPORT_FIELDS))].join(", ") +
  ". File làm việc, trí nhớ, cuộc trò chuyện và kết nối ứng dụng ở lại trên máy cũ.";
export function prepaidContinuationAvailable(status: BillingStatus) {
  return Boolean(
    status.prepaid && (status.state === "canceled" || (status.computerUsagePercent ?? 0) >= 100),
  );
}

/** An upgrade refused because the running plan's remaining value covers the new plan's price. */
export const PREPAID_PLAN_WORTH_MORE = "PREPAID_PLAN_WORTH_MORE";

export const BillingOrderStatusSchema = z.enum(["pending", "paid", "underpaid", "expired"]);
export type BillingOrderStatus = z.infer<typeof BillingOrderStatusSchema>;

export const CompanyInvoiceRequestSchema = z.object({
  companyName: z.string().trim().min(1).max(200),
  taxId: z
    .string()
    .trim()
    .regex(/^\d{10}(?:-\d{3})?$/, "Nhập 10 chữ số, hoặc 10 chữ số và đuôi chi nhánh -XXX."),
  address: z.string().trim().min(1).max(500),
  email: z.email().max(254),
});
export type CompanyInvoiceRequest = z.infer<typeof CompanyInvoiceRequestSchema>;
export const BillingOrderSchema = z.object({
  id: z.string(),
  code: z.string(),
  tier: ByokTierSchema,
  tierName: z.string(),
  interval: ByokIntervalSchema,
  amount: z.number().int().positive(),
  receivedAmount: z.number().int().nonnegative(),
  overpaidAmount: z.number().int().positive().optional(),
  currency: z.string(),
  status: BillingOrderStatusSchema,
  expiresAt: z.string(),
  paidAt: z.string().nullable(),
  periodStartsAt: z.string().nullable(),
  periodEndsAt: z.string().nullable(),
  createdAt: z.string(),
  /** Value of the running plan this upgrade deducts from the plan price. */
  credit: z.number().int().nonnegative().optional(),
  /** When the plan starts if paid now; absent or null starts it at once. */
  startsAt: z.string().nullable().optional(),
  /** Paying now ends the free trial that is running. */
  endsTrial: z.boolean().optional(),
  companyInvoice: z.enum(["requested", "issued"]).optional(),
  payment: z.object({
    bankCode: z.string(),
    bankName: z.string(),
    accountNumber: z.string(),
    accountHolder: z.string(),
    transferContent: z.string(),
    qrUrl: z.string().url(),
  }),
});
export type BillingOrder = z.infer<typeof BillingOrderSchema>;

export const BillingInvoiceSchema = z.object({
  id: z.string(),
  code: z.string(),
  tier: ByokTierSchema,
  tierName: z.string(),
  interval: ByokIntervalSchema,
  amount: z.number().int().positive(),
  receivedAmount: z.number().int().nonnegative(),
  currency: z.string(),
  status: BillingOrderStatusSchema,
  createdAt: z.string(),
  paidAt: z.string().nullable(),
  periodStartsAt: z.string().nullable(),
  periodEndsAt: z.string().nullable(),
});
export type BillingInvoice = z.infer<typeof BillingInvoiceSchema>;

/**
 * The hosted-model credit balance, or null for a member who only runs on their own keys and
 * subscriptions. A balance left after switching to an own key still pays, so it still counts.
 */
export function modelCreditsUsd(status: BillingStatus | null | undefined): number | null {
  if (!status) return null;
  const balance = status.balanceUsd ?? 0;
  return status.funding === "credits" || balance > 0 ? balance : null;
}

/** A subscription that stopped for want of a payment: it resumes from the billing portal. */
export function paymentOverdue(status: BillingStatus): boolean {
  return (
    !status.access &&
    status.hasCustomer &&
    (status.state === "past_due" || status.state === "unpaid" || status.state === "paused")
  );
}

/** A trial set to cancel, which gets no computer hours until it is renewed. */
export function isCancelledTrial(status: BillingStatus): boolean {
  return status.state === "trialing" && status.cancelAtPeriodEnd;
}

/** Why computers ran out of hours: a trial's smaller allowance, a cancelled trial, or the plan's. */
export function computerHoursOut(status: BillingStatus): "trial" | "cancelled_trial" | "plan" {
  if (status.state !== "trialing") return "plan";
  return status.cancelAtPeriodEnd ? "cancelled_trial" : "trial";
}

/** The percent a yearly own-key price saves over twelve months at `monthlyCents`. */
export function byokYearlySavingsPercent(monthlyCents: number, annualCents: number): number {
  return Math.round((1 - annualCents / (monthlyCents * 12)) * 100);
}

/**
 * What switching a paid monthly own-key plan to yearly saves, in percent, or null when the switch
 * is not offered: not the owner, no live monthly plan, or a yearly price that saves nothing.
 */
export function byokYearlySwitchSavings(
  status: BillingStatus,
  canSwitch = status.canManage,
): number | null {
  if (
    !canSwitch ||
    status.funding !== "byok" ||
    status.byokInterval === "year" ||
    status.byokFreeUntil ||
    status.monthlyAmountCents ||
    status.cancelAtPeriodEnd ||
    (status.state !== "active" && status.state !== "trialing") ||
    !status.byokPriceCents ||
    !status.byokAnnualPriceCents
  )
    return null;
  const savings = byokYearlySavingsPercent(status.byokPriceCents, status.byokAnnualPriceCents);
  return savings > 0 ? savings : null;
}

/**
 * Whether an owner can move the own-key plan to another tier: a paid-up plan with no monthly
 * credits that is not cancelling, and another tier to move to.
 */
export function byokTierChangeOffered(
  status: BillingStatus,
  canSwitch = status.canManage,
): boolean {
  return Boolean(
    canSwitch &&
      status.funding === "byok" &&
      !status.byokFreeUntil &&
      !status.monthlyAmountCents &&
      !status.cancelAtPeriodEnd &&
      (status.state === "active" || status.state === "trialing") &&
      status.byokPriceCents &&
      (status.byokTiers?.length ?? 0) > 1,
  );
}
