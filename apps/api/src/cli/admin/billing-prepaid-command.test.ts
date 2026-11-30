import { SepayBillingProvider } from "@rakazo/adapters";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminContext } from "./admin-command.js";
import { billingSimulatePrepaidCommand } from "./billing-prepaid-command.js";

const mocks = vi.hoisted(() => ({
  findPrepaidOrderByCode: vi.fn(),
  recordAuditEvent: vi.fn(),
  settlePrepaidTransfer: vi.fn(),
  realtimeClose: vi.fn(),
}));

const sepayProvider = new SepayBillingProvider({
  apiKey: "sepay-staging-secret",
  bankCode: "MB",
  bankName: "MB Bank",
  accountNumber: "0123456789",
  accountHolder: "VNBOT TEST",
  catalog: {
    currency: "vnd",
    tiers: {
      standard: { monthlyAmount: 299_000, annualAmount: 2_990_000 },
      pro: { monthlyAmount: 799_000, annualAmount: 7_990_000 },
    },
  },
});

vi.mock("./billing-provider.js", () => ({
  adminBillingProvider: () => sepayProvider,
}));

vi.mock("../../billing/billing.js", () => ({
  createBillingService: () => ({
    settlePrepaidTransfer: mocks.settlePrepaidTransfer,
  }),
}));

vi.mock("@rakazo/adapters", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@rakazo/adapters")>()),
  PostgresRealtimeFanout: class {
    close = mocks.realtimeClose;
  },
}));

vi.mock("@rakazo/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findPrepaidOrderByCode: mocks.findPrepaidOrderByCode,
  recordAuditEvent: mocks.recordAuditEvent,
}));

const order = {
  id: "order_1",
  orderCode: "VNBABC12345",
  organizationId: "org_1",
  tier: "standard",
  interval: "month",
  status: "pending",
  currency: "vnd",
  amountMinor: 299_000,
  receivedMinor: 0,
};

const context = {
  env: { realtimeDatabaseUrl: "postgres://unused", webOrigin: "https://app.vnbot.example" },
  prisma: {},
  pool: {},
} as unknown as AdminContext;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("billing simulate-prepaid admin command", () => {
  it("previews the order and remaining amount without settling", async () => {
    mocks.findPrepaidOrderByCode.mockResolvedValueOnce({ ...order, receivedMinor: 100_000 });
    const run = billingSimulatePrepaidCommand.parse(["VNBABC12345"], {})!;
    const result = await run(context);
    expect(result.json).toMatchObject({
      orderCode: "VNBABC12345",
      simulatedAmountMinor: 199_000,
      confirmed: false,
    });
    expect(mocks.settlePrepaidTransfer).not.toHaveBeenCalled();
  });

  it("parses a synthetic provider webhook and settles it on --confirm", async () => {
    mocks.findPrepaidOrderByCode.mockResolvedValueOnce(order);
    mocks.settlePrepaidTransfer.mockResolvedValueOnce({
      outcome: "paid",
      organizationId: "org_1",
      orderId: "order_1",
      periodEndsAt: new Date("2026-07-01T00:00:00.000Z"),
    });
    const run = billingSimulatePrepaidCommand.parse(["VNBABC12345", "299000"], { confirm: true })!;
    const result = await run(context);
    expect(mocks.settlePrepaidTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: "in",
        currency: "vnd",
        orderCode: "VNBABC12345",
        amountMinor: 299_000,
        content: expect.stringContaining("VNBABC12345"),
      }),
    );
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "billing.prepaid.simulated", organizationId: "org_1" }),
    );
    expect(mocks.realtimeClose).toHaveBeenCalledTimes(1);
    expect(result.json).toMatchObject({
      outcome: "paid",
      confirmed: true,
      periodEndsAt: "2026-07-01T00:00:00.000Z",
    });
  });
});
