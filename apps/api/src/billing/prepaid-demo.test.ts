import { CommerceConfigSchema } from "@rakazo/contracts/commerce";
import { readCommerceConfig } from "@rakazo/contracts/commerce-config.server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPrepaidBilling } from "./prepaid-billing.js";

const count = vi.fn();
const createPrepaidPayment = vi.fn();
const managedOrganization = vi.fn(async () => ({ organizationId: "buyer", isOwner: true }));
const actor = {
  userId: "user",
  spaceId: "space",
  email: "owner@example.test",
  isDeploymentOwner: false,
};
const billing = createPrepaidBilling({
  prisma: { $queryRaw: async () => [], billingOrder: { count } },
  loadByokCatalog: async () => null,
  prepaid: true,
  provider: { createPrepaidPayment },
  organization: managedOrganization,
  managedOrganization,
} as unknown as Parameters<typeof createPrepaidBilling>[0]);
beforeEach(() => {
  vi.stubEnv("COMMERCE_DEMO", "1");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-03T00:00:00Z"));
  count.mockResolvedValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it.each([
  { plan: "starter", interval: "month", originalVnd: 199000, totalVnd: 159200 },
  { plan: "starter", interval: "year", originalVnd: 1990000, totalVnd: 1592000 },
  { plan: "team", interval: "month", originalVnd: 599000, totalVnd: 479200 },
  { plan: "team", interval: "year", originalVnd: 5990000, totalVnd: 4792000 },
] as const)(
  "quotes $plan $interval without opening a bank transfer",
  async ({ plan, interval, originalVnd, totalVnd }) => {
    const quote = await billing.demoQuote(actor, { plan, interval, coupon: "vnbot20" });
    expect(quote).toMatchObject({
      demo: true,
      plan,
      interval,
      originalVnd,
      totalVnd,
      discountVnd: originalVnd - totalVnd,
      renewalVnd: originalVnd,
      coupon: "VNBOT20",
    });
    expect(quote.qr.path).toMatch(/^M/);
    expect(quote.gifts).toHaveLength(1);
    expect(count).toHaveBeenCalledWith({ where: { organizationId: "buyer", status: "paid" } });
    expect(createPrepaidPayment).not.toHaveBeenCalled();
  },
);
it("never discounts a later payment", async () => {
  count.mockResolvedValue(1);
  expect(
    await billing.demoQuote(actor, { plan: "team", interval: "year", coupon: "VNBOT20" }),
  ).toMatchObject({ discountVnd: 0, totalVnd: 5990000 });
});
it("refuses invalid coupon, closed campaign and production with demo enabled", async () => {
  const input = { plan: "team", interval: "month", coupon: "VNBOT20" } as const;
  await expect(billing.demoQuote(actor, { ...input, coupon: "wrong" })).rejects.toThrow();
  vi.stubEnv("NODE_ENV", "");
  await expect(billing.demoQuote(actor, input)).rejects.toThrow();
  vi.stubEnv("NODE_ENV", "production");
  await expect(billing.demoQuote(actor, input)).rejects.toThrow();
  vi.stubEnv("NODE_ENV", "test");
  vi.setSystemTime(new Date("2027-01-16T00:00:00Z"));
  await expect(billing.demoQuote(actor, input)).rejects.toThrow();
  expect(count).not.toHaveBeenCalled();
});
it("rejects an offer below the annual monthly floor when reading configuration", async () => {
  const config = await readCommerceConfig();
  expect(
    CommerceConfigSchema.safeParse({
      ...config,
      launchOffers: config.launchOffers.map((offer) => ({
        ...offer,
        firstPaymentDiscountPercent: 50,
      })),
    }).success,
  ).toBe(false);
});

it("rejects real checkout without a provider price even when demo prices exist", async () => {
  await expect(billing.createOrder(actor, { tier: "pro", interval: "year" })).rejects.toThrow(
    "Chưa có bảng giá",
  );
  expect(createPrepaidPayment).not.toHaveBeenCalled();
});
