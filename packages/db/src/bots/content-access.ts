import type { CatalogTemplate } from "@rakazo/contracts";
import { effectiveBillingStatus } from "../billing/billing.js";
import type { PrismaClient } from "../database/client.js";

type Plan = CatalogTemplate["requiredPlan"];
type Gift = { packageRef: string; owns: boolean; updates: string; updatesUntil: Date | null };
export function contentAccess(
  plan: Plan,
  eligible: readonly Plan[],
  gift?: Gift,
  now = new Date(),
) {
  const included = eligible.includes("free") || eligible.includes(plan);
  const install = included || Boolean(gift?.owns);
  const updates =
    included ||
    gift?.updates === "forever" ||
    (gift?.updates === "while-plan" && plan !== "free") ||
    (gift?.updates === "until" && Boolean(gift.updatesUntil && gift.updatesUntil > now));
  return { install, updates, reason: included ? "included" : gift ? "gift" : "preview" };
}

// Resolve the Space's Organization once per request, including on deployments without billing.
export async function catalogPermissions(
  prisma: PrismaClient,
  spaceId: string,
  billingEnabled: boolean,
) {
  const { organization } = await prisma.space.findUniqueOrThrow({
    where: { id: spaceId },
    select: {
      organization: {
        select: {
          id: true,
          billing: {
            select: {
              status: true,
              byokTier: true,
              prepaid: true,
              currentPeriodEndsAt: true,
              trialEndsAt: true,
            },
          },
        },
      },
    },
  });
  const account = organization.billing;
  const active = billingEnabled && effectiveBillingStatus(account) === "active";
  const plan: Plan = !active
    ? "free"
    : ["pro", "max", "ultra"].includes(account?.byokTier ?? "")
      ? "pro"
      : "standard";
  const rows = await prisma.$queryRaw<
    Gift[]
  >`SELECT "packageRef", owns, updates, "updatesUntil" FROM catalog_content_gifts WHERE "organizationId"=${organization.id}`;
  const gifts = new Map(rows.map((row) => [row.packageRef, row]));
  return (entry: CatalogTemplate & { premiumPlans?: ("standard" | "pro")[] }) =>
    contentAccess(
      plan,
      entry.premiumPlans ??
        (entry.requiredPlan === "standard" ? ["standard", "pro"] : [entry.requiredPlan]),
      gifts.get(entry.id),
    );
}
