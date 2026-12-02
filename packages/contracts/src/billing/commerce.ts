import * as z from "zod";

export const CommercePlanSchema = z.enum(["free", "starter", "team", "business"]);
export const BenefitItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  conditions: z.string(),
  action: z.string().min(1),
  link: z.union([z.url({ protocol: /^https$/ }), z.enum(["?settings=computer", "?templates"])]),
  group: z.enum(["ecosystem", "gift", "privilege", "partner"]),
  plans: z.array(CommercePlanSchema).min(1),
  enabled: z.boolean(),
  demo: z.boolean(),
  disclosure: z.string().optional(),
  pending: z.string().optional(),
  english: z.object({ title: z.string(), conditions: z.string() }).optional(),
});
const campaignFields = {
  id: z.string().min(1),
  plans: z.array(CommercePlanSchema).min(1),
  demo: z.boolean(),
  enabled: z.boolean(),
};
export const CommerceConfigSchema = z.object({
  benefits: z.array(BenefitItemSchema),
  launchOffers: z
    .array(
      z
        .object({
          ...campaignFields,
          startsAt: z.iso.datetime(),
          endsAt: z.iso.datetime(),
          firstPaymentDiscountPercent: z.number().int().min(1).max(100),
          coupon: z.string().trim().min(1).max(32),
          monthlyVnd: z.object({
            starter: z.number().int().positive().max(100000000),
            team: z.number().int().positive().max(100000000),
          }),
          redemptionLimit: z.number().int().positive().nullable(),
        })
        .refine(
          (offer) => Date.parse(offer.startsAt) < Date.parse(offer.endsAt),
          "Invalid offer dates",
        )
        .refine(
          (offer) =>
            (["starter", "team"] as const).every(
              (plan) =>
                !offer.plans.includes(plan) ||
                (offer.monthlyVnd[plan] * 10 * (100 - offer.firstPaymentDiscountPercent)) / 100 >=
                  12 * (plan === "starter" ? 120000 : 350000),
            ),
          "Annual launch price falls below the monthly floor",
        ),
    )
    .default([]),
  referralMilestones: z
    .array(
      z.object({
        ...campaignFields,
        referrals: z.number().int().positive(),
        qualifyingDays: z.number().int().nonnegative(),
        rewardId: z.string().min(1),
      }),
    )
    .default([]),
});
export const CommerceBenefitsSchema = z.object({
  plan: CommercePlanSchema,
  pioneer: z
    .object({ protectedUntil: z.string().nullable(), gifts: z.array(z.string()) })
    .optional(),
  demoMonthlyVnd: z
    .object({ starter: z.number().int().positive(), team: z.number().int().positive() })
    .optional(),
  demoEndsAt: z.iso.datetime().optional(),
  demoPercent: z.number().int().positive().optional(),
  demoCoupon: z.string().optional(),
  renewal: z.string().nullable(),
  usagePercent: z.number().nullable(),
  resetAt: z.string().nullable(),
  items: z.array(BenefitItemSchema),
  teamPreview: z.array(
    BenefitItemSchema.pick({ id: true, title: true, description: true, demo: true }),
  ),
  offers: z.array(
    BenefitItemSchema.pick({ title: true, plans: true, group: true, demo: true, conditions: true }),
  ),
});
export type CommerceBenefits = z.infer<typeof CommerceBenefitsSchema>;
export type BenefitItem = z.infer<typeof BenefitItemSchema>;

export const DemoQuoteInputSchema = z.object({
  plan: z.enum(["starter", "team"]),
  interval: z.enum(["month", "year"]),
  coupon: z.string().trim().max(32),
});
export type DemoQuoteInput = z.infer<typeof DemoQuoteInputSchema>;
export const DemoQuoteSchema = DemoQuoteInputSchema.extend({
  demo: z.literal(true),
  qr: z.object({ size: z.number().int().positive(), path: z.string().min(1) }),
  originalVnd: z.number().int().positive(),
  discountVnd: z.number().int().nonnegative(),
  protectedSavingsVnd: z.number().int().nonnegative().optional(),
  creditVnd: z.number().int().nonnegative().optional(),
  totalVnd: z.number().int().positive(),
  renewalVnd: z.number().int().positive(),
  gifts: z.array(z.string()),
});
