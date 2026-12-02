import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BackgroundJob } from "@rakazo/adapter-kit";
import {
  createLifecycleEmailSender,
  createTransferReconciliationJob,
  EmailEmulator,
  emulatedZbsSender,
  GraphileJobPublisher,
  migrateJobQueue,
  SepayBillingProvider,
} from "@rakazo/adapters";
import { planExpiryEmail } from "@rakazo/auth";
import type { Actor } from "@rakazo/contracts";
import { readCommerceConfig } from "@rakazo/contracts/commerce-config.server";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  applyPrepaidOrderPeriod,
  asSystem,
  createDb,
  mediaAllowancePlan,
  planComputerSize,
  sandboxAllowancePlan,
  spaceHasModelAccess,
  speechAllowancePlan,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AdminContext } from "../cli/admin/admin-command.js";
import {
  billingPrepaidPaymentsCommand,
  billingSimulatePrepaidCommand,
} from "../cli/admin/billing-prepaid-command.js";
import { parseAdminArgs } from "../cli/admin/commands.js";
import { companyInvoiceIssued, companyInvoiceList } from "../cli/admin/company-invoice.js";
import { createBillingService } from "./billing.js";
import { demoPioneer, simulateDemoOrder } from "./demo-launch.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

dbTests("prepaid billing and cardless phone-verified trial", () => {
  const stamp = `${process.pid}-${Date.now()}`;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  const sentCodes: { phoneNumber: string; code: string }[] = [];
  const scheduledEmails: Array<{ kind: string; userId: string; claimKey?: string }> = [];
  const realtimePublished: Array<{ channel: string; event: unknown }> = [];
  const queuedJobs: BackgroundJob[] = [];

  const phoneSender = emulatedZbsSender(
    { missing: "+84955555550", invalid: "+84955555551" },
    (phoneNumber, code) => sentCodes.push({ phoneNumber, code }),
  );

  const sepay = new SepayBillingProvider({
    apiKey: `sepay-test-key-${stamp}`,
    bankCode: "MB",
    bankName: "MB Bank",
    accountNumber: "0123456789",
    accountHolder: "VNBOT TEST",
    // Not the default, so an order made without the configured prefix would never match a transfer.
    orderCodePrefix: "VNBT",
    catalog: {
      currency: "vnd",
      tiers: {
        standard: { monthlyAmount: 299_000, annualAmount: 2_990_000 },
        pro: { monthlyAmount: 799_000, annualAmount: 7_990_000 },
      },
    },
  });

  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let service: ReturnType<typeof createBillingService>;

  async function createTenant(suffix: string): Promise<{
    actor: Actor;
    userId: string;
    organizationId: string;
    spaceId: string;
  }> {
    const userId = `prepaid-u-${suffix}-${stamp}`;
    const organizationId = `prepaid-org-${suffix}-${stamp}`;
    const spaceId = `prepaid-sp-${suffix}-${stamp}`;
    const email = `prepaid-${suffix}-${stamp}@vnbot.test`;
    const createdAt = new Date();
    await prisma.user.create({
      data: { id: userId, name: `User ${suffix}`, email, emailVerified: true },
    });
    await prisma.organization.create({
      data: { id: organizationId, name: `Org ${suffix}`, slug: organizationId, createdAt },
    });
    await prisma.space.create({
      data: { id: spaceId, organizationId, name: "Personal", isDefault: true },
    });
    await prisma.member.create({
      data: {
        id: `prepaid-m-${suffix}-${stamp}`,
        organizationId,
        userId,
        role: "owner",
        createdAt,
      },
    });
    createdUserIds.push(userId);
    createdOrgIds.push(organizationId);
    return {
      userId,
      organizationId,
      spaceId,
      actor: { userId, spaceId, email, isDeploymentOwner: false },
    };
  }

  async function sendWebhook(orderCode: string, amountMinor: number, eventId?: number) {
    const synthetic = sepay.buildSyntheticPrepaidWebhook({
      orderCode,
      amountMinor,
      eventId,
    });
    const parsed = await sepay.parseWebhook(synthetic.rawBody, synthetic.headers);
    if (typeof parsed !== "object" || parsed === null || !("prepaidTransfer" in parsed)) {
      throw new Error("Expected prepaidTransfer from SePay webhook parser");
    }
    return service.settlePrepaidTransfer(parsed.prepaidTransfer);
  }

  beforeAll(() => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = asSystem(db.prisma);
    service = createBillingService({
      prisma,
      provider: sepay,
      phoneVerification: phoneSender,
      webOrigin: "https://app.vnbot.test",
      realtime: {
        describe: () => ({
          id: "test-realtime",
          contractVersion: "1",
          adapterVersion: "0",
          capabilities: { distributed: false, push: false },
        }),
        async publish(channel, event) {
          realtimePublished.push({ channel, event });
        },
        subscribe: async () => async () => undefined,
        close: async () => undefined,
      },
      jobs: {
        enqueueIn: async (_tx, job) => {
          queuedJobs.push(job);
        },
      },
      scheduleLifecycleEmail: async (kind, target, _dueAt, options) => {
        scheduledEmails.push({ kind, userId: target.userId, claimKey: options?.claimKey });
      },
    });
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    for (const userId of createdUserIds) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    await prisma.phoneCodeLimit.deleteMany({
      where: {
        phoneNumber: {
          in: ["+84912345678", "+84987654321", "+84987654320", "+84955555550", "+84955555551"],
        },
      },
    });
    await prisma.phoneTrialGrant.deleteMany({
      where: { phoneNumber: { in: ["+84912345678", "+84987654321"] } },
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  it("E02/B23 reopens the same payment after competing checkouts", async () => {
    const { actor } = await createTenant("two-tabs");
    const pay = () => service.createOrder(actor, { tier: "standard", interval: "month" });
    const [first, second] = await Promise.all([pay(), pay()]);
    expect(second.id).toBe(first.id);
    expect(second.payment.qrUrl).toBe(first.payment.qrUrl);
    expect(await service.getOrder(actor, first.id)).toEqual(first);
  });

  it("accepts a previous-release trial insert for a second phone on the same account", async () => {
    const tenant = await createTenant("legacy");
    const insert = (phone: string) =>
      prisma.$executeRaw`INSERT INTO phone_trial_grants ("phoneNumber","userId","organizationId","grantedAt") VALUES (${phone},${tenant.userId},${tenant.organizationId},now()) ON CONFLICT ("phoneNumber") DO NOTHING`;
    try {
      await insert("legacy-one-" + stamp);
      expect(await insert("legacy-two-" + stamp)).toBe(1);
    } finally {
      await prisma.phoneTrialGrant.deleteMany({ where: { userId: tenant.userId } });
    }
  });

  it("B12 reconciles a lost webhook once in either delivery order and resumes after restart", async () => {
    const { actor } = await createTenant("reconcile");
    const first = await service.createOrder(actor, { tier: "standard", interval: "month" });
    const { actor: webhookFirst } = await createTenant("webhook-first");
    const second = await service.createOrder(webhookFirst, { tier: "standard", interval: "month" });
    const ids = [123000000 + process.pid, 223000000 + process.pid];
    const orders = [first, second];
    await sendWebhook(second.code, second.amount, ids[1]);
    const webhookEnd = (await service.status(webhookFirst)).currentPeriodEndsAt;
    expect(await spaceHasModelAccess(prisma, actor.spaceId)).toBe(false);
    expect(createTransferReconciliationJob({ prisma, provider: sepay })).toBeUndefined();
    const config = {
      bankCode: "MB",
      bankName: "MB",
      accountNumber: "0123456789",
      accountHolder: "test",
      orderCodePrefix: "VNBT",
      transactionsToken: "fixture",
      transactionsBaseUrl: "https://example.test/v2",
    };
    const unmatched = "unknown-" + first.id;
    const rows = orders.map((order, i) => ({
      id: "api-" + order.code,
      account_number: config.accountNumber,
      transaction_date: "2026-11-26 14:30:00",
      reference_number: "STAGING-" + ids[i],
      transfer_type: "in",
      amount_in: order.amount,
      transaction_content: order.code,
    }));
    const fetchPage = vi.fn(async (url: URL) => {
      const saved = url.searchParams.get("since_id");
      if (!saved) {
        const from = url.searchParams.get("transaction_date_from");
        expect(from).toBeTruthy();
        const start = Date.parse(from!.replace(" ", "T") + "+07:00");
        expect(Math.abs(Date.now() - start - 2 * 86_400_000)).toBeLessThan(60_000);
      }
      return Response.json({
        status: "success",
        data: saved
          ? []
          : [
              ...rows,
              {
                ...rows[0],
                id: unmatched,
                reference_number: unmatched,
                amount_in: 37003,
                transaction_content: "NAPAS terminal",
              },
            ],
        meta: { pagination: { has_more: false } },
      });
    });
    vi.stubGlobal("fetch", fetchPage);
    const run = async () => {
      const provider = new SepayBillingProvider(config);
      await createTransferReconciliationJob({ prisma, provider })!();
    };
    const key = new SepayBillingProvider(config).incomingTransfers!.key;
    try {
      await run();
      expect(await spaceHasModelAccess(prisma, actor.spaceId)).toBe(true);
      const recoveredEnd = (await service.status(actor)).currentPeriodEndsAt;
      expect((await service.status(webhookFirst)).currentPeriodEndsAt).toBe(webhookEnd);
      expect((await sendWebhook(first.code, first.amount, ids[0])).outcome).toBe("duplicate_event");
      expect((await service.status(actor)).currentPeriodEndsAt).toBe(recoveredEnd);
      for (const [order, owner] of [
        [first, actor],
        [second, webhookFirst],
      ] as const) {
        expect(await service.getOrder(owner, order.id)).toMatchObject({
          status: "paid",
          receivedAmount: order.amount,
        });
        expect(await prisma.billingPayment.count({ where: { orderId: order.id } })).toBe(1);
      }
      const list = billingPrepaidPaymentsCommand.parse(["1"], {});
      expect((await list!({ prisma } as unknown as AdminContext)).text).toContain(
        "unmatched  37003 VND",
      );
      await run();
      expect(fetchPage.mock.calls[1]?.[0].searchParams.get("since_id")).toBe(unmatched);
    } finally {
      await prisma.billingTransferCursor.deleteMany({ where: { key } });
      await prisma.billingPayment.deleteMany({ where: { providerEventId: unmatched } });
    }
  });

  it.each([
    // The QR amount is the price for 24 hours, however much the running plan wears down meanwhile.
    { minutes: 5, cash: 483_000, due: 483_000, bonus: 0, short: 0 },
    { minutes: 31, cash: 483_000, due: 483_000, bonus: 0, short: 0 },
    { minutes: 120, cash: 483_000, due: 483_000, bonus: 0, short: 0 },
    { minutes: 23 * 60, cash: 483_000, due: 483_000, bonus: 0, short: 0 },
    { minutes: 120, cash: 503_000, due: 483_000, bonus: 1442, short: 0 },
    // Typed by hand, 50.000đ short.
    { minutes: 120, cash: 433_000, due: 483_000, bonus: 0, short: 50_000 },
    // After 24 hours the credit is what is left then: 16 days 11 hours of Starter, 109.000đ.
    { minutes: 25 * 60, cash: 483_000, due: 490_000, bonus: 0, short: 7_000 },
  ])(
    "settles a 17.5-day Starter upgrade after $minutes minutes with $cash đồng",
    async ({ minutes, cash, due, bonus, short }) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-06-01T00:00:00Z"));
      vi.spyOn(sepay, "getByokCatalog").mockResolvedValue({
        currency: "vnd",
        tiers: {
          standard: { monthlyAmount: 199000, annualAmount: null },
          pro: { monthlyAmount: 599_000, annualAmount: 5_990_000 },
        },
      });
      const billing = createBillingService({
        prisma,
        provider: sepay,
        webOrigin: "https://app.vnbot.test",
      });
      const { actor } = await createTenant(`worked-${cash}-${minutes}`);
      const make = (tier: "standard" | "pro") =>
        billing.createOrder(actor, { tier, interval: "month" });
      const pay = (code: string, amountMinor: number, referenceCode: string, id = referenceCode) =>
        billing.settlePrepaidTransfer({
          orderCode: code,
          amountMinor,
          referenceCode,
          providerEventId: `${code}-${id}`,
          accountNumber: "0123456789",
          direction: "in",
          currency: "vnd",
          content: code,
        });
      const starter = await make("standard");
      await pay(starter.code, 199000, "starter");
      vi.setSystemTime(new Date("2026-06-13T12:00:00Z"));
      const upgrade = await make("pro");
      const competing = await billing.createOrder(actor, { tier: "pro", interval: "year" });
      expect(upgrade).toMatchObject({ credit: 116000, amount: 483000 });
      vi.setSystemTime(Date.now() + minutes * 60000);
      const first = await pay(upgrade.code, cash, "first");
      if (short > 0) {
        expect(first).toMatchObject({
          outcome: "underpaid",
          amountMinor: due,
          remainingMinor: short,
        });
        const pending = await billing.getOrder(actor, upgrade.id);
        expect(pending.amount - pending.receivedAmount).toBe(short);
        expect(pending.payment.qrUrl).toContain(`amount=${short}`);
        expect(await billing.status(actor)).toMatchObject({ byokTier: "standard" });
        expect(await pay(upgrade.code, cash, "first", "another-id")).toMatchObject({
          outcome: "duplicate_event",
        });
        expect(await pay(upgrade.code, short, "rest")).toMatchObject({ outcome: "applied" });
      } else expect(first).toMatchObject({ outcome: "applied", amountMinor: due });
      const expectedEnd = new Date(Date.UTC(2026, 6, 13, 12, minutes + bonus)).toISOString();
      expect(await billing.getOrder(actor, upgrade.id)).toMatchObject({
        periodEndsAt: expectedEnd,
      });
      expect(await pay(upgrade.code, due, "second")).toMatchObject({ outcome: "duplicate_order" });
      expect(await pay(competing.code, competing.amount, "competing")).toMatchObject({
        outcome: "underpaid",
        amountMinor: 5_990_000,
      });
      expect(await billing.status(actor)).toMatchObject({ currentPeriodEndsAt: expectedEnd });
      // A fresh quote against the newly paid month can spend its own value immediately.
      const yearly = await billing.createOrder(actor, { tier: "pro", interval: "year" });
      expect(await pay(yearly.code, yearly.amount, "yearly")).toMatchObject({ outcome: "applied" });
    },
  );

  it("B20 requires exactly seven removals before twelve Team members can downgrade", async () => {
    const { actor, organizationId } = await createTenant("downgrade-limit");
    const order = await service.createOrder(actor, { tier: "pro", interval: "month" });
    await sendWebhook(order.code, order.amount);
    for (let i = 0; i < 11; i++) {
      const { userId } = await createTenant(`seat-${i}`);
      await prisma.member.create({
        data: { id: userId, organizationId, userId, role: "member", createdAt: new Date() },
      });
    }
    await expect(
      service.createOrder(actor, { tier: "standard", interval: "month" }),
    ).rejects.toMatchObject({
      code: "PLAN_MEMBER_LIMIT",
      message: "Cần bớt 7 người trước khi chuyển sang gói Starter.",
    });
    expect(await prisma.billingOrder.count({ where: { organizationId } })).toBe(1);
    expect(await sandboxAllowancePlan(prisma, organizationId)).toMatchObject({ limitCents: 1500 });
    expect(await mediaAllowancePlan(prisma, organizationId)).toMatchObject({ limitMicros: 0 });
    expect(await speechAllowancePlan(prisma, organizationId)).toMatchObject({ limitMicros: 0n });
    expect(await service.status(actor)).toMatchObject({
      seats: 12,
      memberUsagePercent: 60,
      contactPlan: { name: "Business", checkout: false, price: null },
      hostedMedia: { status: "coming_soon", speech: 0, image: 0, video: 0 },
    });
  });
  it("B21 disables the run executor’s hosted credit billing on prepaid plans", async () => {
    const { actor } = await createTenant("credit-disabled");
    expect(service.modelCreditsEnabled).toBe(false);
    await expect(service.selectFunding(actor, "credits")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await service.status(actor)).toMatchObject({ creditPurchasesEnabled: false });
  });
  it("settles only demo receipts, enforces caps at settlement, and protects only continuous renewals", async () => {
    const { actor, organizationId } = await createTenant("pioneer");
    const other = await createTenant("pioneer-other");
    const dir = await mkdtemp(join(tmpdir(), "demo-launch-"));
    const path = join(dir, "commerce.json");
    vi.stubEnv("COMMERCE_DEMO", "1");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
    const config = await readCommerceConfig();
    const offer = config.launchOffers[0]!;
    const writeOffer = (price: number) =>
      writeFile(
        path,
        JSON.stringify({
          ...config,
          launchOffers: [
            { ...offer, redemptionLimit: 1, monthlyVnd: { ...offer.monthlyVnd, starter: price } },
          ],
        }),
      );
    vi.stubEnv("COMMERCE_CONFIG_PATH", path);
    const input = { plan: "starter", interval: "month", coupon: "VNBOT20" } as const;
    try {
      await writeOffer(199000);
      const first = await service.createDemoOrder(actor, { ...input, expectedTotalVnd: 159200 });
      const second = await service.createDemoOrder(other.actor, {
        ...input,
        expectedTotalVnd: 159200,
      });
      expect(await service.createDemoOrder(actor, { ...input, expectedTotalVnd: 159200 })).toEqual(
        first,
      );
      await expect(
        service.createDemoOrder(actor, { ...input, expectedTotalVnd: 199000 }),
      ).rejects.toThrow();
      await expect(simulateDemoOrder(prisma, first.code, 1, true)).rejects.toThrow();
      expect(await simulateDemoOrder(prisma, first.code, undefined, false)).toMatchObject({
        paid: false,
      });
      const settle = billingSimulatePrepaidCommand.parse([first.code], { confirm: true })!;
      const context = {
        prisma,
        pool: db.pool,
        env: { nodeEnv: "test", realtimeDatabaseUrl: process.env.DATABASE_URL },
      } as AdminContext;
      expect((await settle(context)).json).toMatchObject({ paid: true, demo: true });
      expect((await settle(context)).json).toMatchObject({ paid: true });
      await expect(simulateDemoOrder(prisma, second.code, undefined, true)).rejects.toThrow(
        /hết suất/,
      );
      expect(await prisma.billingOrder.count({ where: { organizationId } })).toBe(0);
      expect(await demoPioneer(prisma, organizationId)).toMatchObject({
        gifts: [expect.any(String)],
        protectedUntil: "2027-12-03T12:00:00.000Z",
      });
      await writeOffer(249000);
      vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));
      expect(await service.demoQuote(actor, input)).toMatchObject({
        discountVnd: 0,
        protectedSavingsVnd: 50000,
        totalVnd: 199000,
        gifts: [],
      });
      const upgrade = await service.demoQuote(actor, { ...input, plan: "team", interval: "year" });
      expect(upgrade).toMatchObject({
        plan: "team",
        interval: "year",
        creditVnd: 5000,
        totalVnd: 5985000,
      });
      const renewal = await service.createDemoOrder(actor, { ...input, expectedTotalVnd: 199000 });
      await simulateDemoOrder(prisma, renewal.code, undefined, true);
      vi.setSystemTime(new Date("2027-02-04T12:00:00Z"));
      expect(await service.demoQuote(actor, input)).toMatchObject({
        discountVnd: 0,
        protectedSavingsVnd: 0,
        totalVnd: 249000,
      });
      expect(await demoPioneer(prisma, organizationId)).toMatchObject({ protectedUntil: null });
      vi.stubEnv("NODE_ENV", "production");
      await expect(simulateDemoOrder(prisma, first.code, undefined, true)).rejects.toThrow();
      expect(await demoPioneer(prisma, organizationId)).toBeUndefined();
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("ties VAT to the paid order and returns only its request status", async () => {
    const { actor } = await createTenant("vat-buyer");
    const other = await createTenant("vat-other");
    const order = await service.createOrder(actor, { tier: "pro", interval: "year" });
    const details = {
      companyName: "Example",
      taxId: "0000000000-123",
      address: "Test address",
      email: "vat@example.test",
    };
    await expect(
      service.requestCompanyInvoice(other.actor, { orderId: order.id, details }),
    ).rejects.toThrow();
    await service.requestCompanyInvoice(actor, { orderId: order.id, details });
    await service.requestCompanyInvoice(actor, { orderId: order.id, details });
    await expect(
      service.requestCompanyInvoice(actor, {
        orderId: order.id,
        details: { ...details, email: "other@example.test" },
      }),
    ).rejects.toThrow();
    expect(await service.getOrder(actor, order.id)).toMatchObject({
      companyInvoice: "requested",
      tier: "pro",
      interval: "year",
    });
    expect(JSON.stringify(await service.getOrder(actor, order.id))).not.toContain(details.email);
    await sendWebhook(order.code, order.amount);
    const context = {
      prisma,
      pool: db.pool,
      env: { realtimeDatabaseUrl: process.env.DATABASE_URL },
    } as AdminContext;
    const list = await companyInvoiceList.parse([], {})!(context);
    expect(list.text).toContain(order.code);
    expect(list.text).not.toContain(details.taxId);
    await companyInvoiceIssued.parse([order.code], { confirm: true })!(context);
    expect(await service.getOrder(actor, order.id)).toMatchObject({ companyInvoice: "issued" });
    await expect(
      service.requestCompanyInvoice(actor, { orderId: order.id, details }),
    ).rejects.toThrow();
    expect((await companyInvoiceList.parse([], {})!(context)).text).not.toContain(order.code);
  });

  it("keeps a transfer with a wrong or missing recipient out of the order balance", async () => {
    const { actor } = await createTenant("recipient");
    const order = await service.createOrder(actor, { tier: "standard", interval: "month" });
    for (const [accountNumber, currency] of [
      ["999999", "vnd"],
      [null, "vnd"],
      ["0123456789", "usd"],
    ] as const) {
      const result = await service.settlePrepaidTransfer({
        orderCode: order.code,
        providerEventId: order.code + String(accountNumber),
        amountMinor: order.amount,
        direction: "in",
        currency,
        content: order.code,
        accountNumber,
      });
      expect(result).toMatchObject({ outcome: "unmatched", granted: false });
    }
    expect(await service.getOrder(actor, order.id)).toMatchObject({
      status: "pending",
      receivedAmount: 0,
    });
  });

  it("allows admins to read billing and refuses members with a domain error", async () => {
    const { actor, organizationId, userId } = await createTenant("roles");
    const order = await service.createOrder(actor, { tier: "standard", interval: "month" });
    const where = { organizationId_userId: { organizationId, userId } };
    await prisma.member.update({ where, data: { role: "member" } });
    for (const read of [
      () => service.getOrder(actor, order.id),
      () => service.listInvoices(actor),
      () => service.createOrder(actor, { tier: "standard", interval: "month" }),
    ]) {
      await expect(read()).rejects.toMatchObject({ name: ClientError.name, kind: "FORBIDDEN" });
    }
    await prisma.member.update({ where, data: { role: "admin" } });
    expect(await service.getOrder(actor, order.id)).toMatchObject({ id: order.id });
    expect(await service.listInvoices(actor)).toHaveLength(1);
    expect(await service.status(actor)).toMatchObject({ canPay: true, canManage: false });
    expect(await service.createOrder(actor, { tier: "standard", interval: "month" })).toMatchObject(
      { id: order.id },
    );
    await expect(service.checkout(actor, undefined, "month", "pro")).resolves.toBeDefined();
  });

  it.each(["production", "", "unknown"])(
    "refuses simulation before accessing billing for env %j",
    async (nodeEnv) => {
      const run = billingSimulatePrepaidCommand.parse(["VNBEXAMPLE"], { confirm: true })!;
      await expect(run({ env: { nodeEnv } } as AdminContext)).rejects.toThrow(/giả lập/);
    },
  );

  it("B01–B03 enforce one trial per normalized Vietnamese phone even after account deletion, and removes access on expiry", async () => {
    const first = await createTenant("trial1");

    await expect(service.status(first.actor)).resolves.toMatchObject({
      access: false,
      prepaid: true,
      phoneTrialRequired: true,
      trialAvailable: true,
      price: { currency: "vnd", amount: 299_000, interval: "month" },
    });

    // Request verification code using 0xxxxxxxxx format
    await service.requestTrialCode(first.actor, "0912 345 678");
    const delivered = sentCodes.at(-1);
    expect(delivered?.phoneNumber).toBe("+84912345678");
    expect(delivered?.code).toMatch(/^\d{6}$/);

    // Immediate resend hits cooldown
    await expect(service.requestTrialCode(first.actor, "0912345678")).rejects.toThrow(/giây/);

    // Wrong code is rejected
    const wrongCode = delivered!.code === "000000" ? "111111" : "000000";
    await expect(
      service.verifyTrialCode(first.actor, { phone: "+84912345678", code: wrongCode }),
    ).rejects.toThrow(/không đúng/);

    // Correct code with 84xxxxxxxxx format succeeds and grants trial
    const verified = await service.verifyTrialCode(first.actor, {
      phone: "84912345678",
      code: delivered!.code,
    });
    expect(verified).toMatchObject({
      access: true,
      state: "trialing",
      prepaid: true,
      trialAvailable: false,
    });
    expect(await sandboxAllowancePlan(prisma, first.organizationId)).toMatchObject({
      limitCents: 18,
    });
    const computer = await prisma.computer.create({
      data: {
        userId: first.userId,
        spaceId: first.spaceId,
        homeKey: first.spaceId,
        scopeKey: first.spaceId,
        kind: "boat",
      },
    });
    expect(await planComputerSize(prisma, computer.id)).toBe("small");
    expect(await spaceHasModelAccess(prisma, first.spaceId)).toBe(true);
    expect(scheduledEmails.some((e) => e.kind === "plan-expiry" && e.userId === first.userId)).toBe(
      true,
    );

    const trialEndJob = queuedJobs.find(
      (job) =>
        job.name === "email.plan_expiry" &&
        job.payload.trialEndsAt &&
        job.payload.organizationId === first.organizationId,
    );
    expect(trialEndJob?.name).toBe("email.plan_expiry");
    if (trialEndJob?.name === "email.plan_expiry") {
      const email = new EmailEmulator();
      const sender = createLifecycleEmailSender({
        prisma,
        email,
        kinds: ["plan-expiry"],
        jobs: { enqueue: vi.fn() },
        renderExpiry: (user, activity) =>
          planExpiryEmail(user, { webOrigin: "https://example.test" }, "vi", { activity }),
      });
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(trialEndJob.availableAt!);
        await sender(trialEndJob.payload);
        await sender(trialEndJob.payload);
        expect(email.sent).toHaveLength(1);
        expect(email.sent[0]?.subject).toBe("Đội bot của bạn vẫn còn nguyên");
        expect(email.sent[0]?.text).toContain("VNBot giữ dữ liệu đến ngày");
      } finally {
        vi.useRealTimers();
      }
    }
    // Expiring the trial immediately removes access without any cron or polling
    await prisma.billingAccount.update({
      where: { organizationId: first.organizationId },
      data: { trialEndsAt: new Date(Date.now() - 60_000) },
    });
    expect(await spaceHasModelAccess(prisma, first.spaceId)).toBe(false);
    await expect(service.status(first.actor)).resolves.toMatchObject({
      access: false,
      state: "canceled",
      trialAvailable: false,
    });

    // Delete the first user and organization; the phone trial grant MUST persist
    await prisma.organization.delete({ where: { id: first.organizationId } });
    await prisma.user.delete({ where: { id: first.userId } });

    const second = await createTenant("trial2");
    async function refused(actor: Actor, phone: string) {
      await service.requestTrialCode(actor, phone);
      await expect(
        service.verifyTrialCode(actor, { phone, code: sentCodes.at(-1)!.code }),
      ).rejects.toThrow("Không thể mở gói dùng thử.");
    }
    await refused(second.actor, "+84912345678");
    await prisma.user.update({
      where: { id: second.userId },
      data: { email: ` ${first.actor.email!.toUpperCase()}\u200B ` },
    });
    await refused(second.actor, "+84987654321");
  });

  it("B05 reports a missing account or invalid number and discards the undelivered challenge", async () => {
    const { actor, userId } = await createTenant("phone-recipient");
    for (const [phone, code] of [
      ["+84955555550", "PHONE_ACCOUNT_MISSING"],
      ["+84955555551", "PHONE_NUMBER_INVALID"],
    ] as const) {
      await expect(service.requestTrialCode(actor, phone)).rejects.toMatchObject({
        code,
        kind: "BAD_REQUEST",
      });
      expect(
        await prisma.phoneVerificationChallenge.count({ where: { phoneNumber: phone, userId } }),
      ).toBe(0);
    }
  });
  it("B04 limits concurrent issues and counts mistakes across accounts", async () => {
    const tenants = await Promise.all(Array.from({ length: 6 }, (_, i) => createTenant(`otp${i}`)));
    const phone = "0987654320";
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = Date.now();
      const results = await Promise.allSettled(
        tenants.map((t) => service.requestTrialCode(t.actor, phone)),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
      expect(results.find((r) => r.status === "rejected")).toMatchObject({
        reason: { retryAfterSeconds: 3600 },
      });
      const winners = tenants.filter((_, i) => results[i]?.status === "fulfilled");
      const wrong = Array.from({ length: 6 }, (_, i) => String(i).padStart(6, "0")).find(
        (code) => !sentCodes.some((m) => m.phoneNumber === "+84987654320" && m.code === code),
      )!;
      for (const t of winners.slice(0, 2))
        await expect(service.verifyTrialCode(t.actor, { phone, code: wrong })).rejects.toThrow(
          /không đúng/,
        );
      await expect(
        service.verifyTrialCode(winners[2]!.actor, { phone, code: wrong }),
      ).rejects.toMatchObject({ retryAfterSeconds: 600 });
      vi.setSystemTime(start + 599000);
      await expect(
        service.verifyTrialCode(winners[0]!.actor, { phone, code: wrong }),
      ).rejects.toMatchObject({ retryAfterSeconds: 1 });
      vi.setSystemTime(start + 600000);
      await expect(
        service.verifyTrialCode(winners[0]!.actor, { phone, code: wrong }),
      ).rejects.toThrow("Mã đã hết hạn");
      vi.setSystemTime(start + 3600000);
      await expect(service.requestTrialCode(winners[0]!.actor, phone)).resolves.toMatchObject({
        ok: true,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles underpayment top-up, concurrent webhook replay, duplicate order transfers, late transfers, renewal extension, and expiry", async () => {
    const tenant = await createTenant("pay1");

    // selectFunding redirects to the prepaid payment page
    const selected = await service.selectFunding(
      tenant.actor,
      "byok",
      undefined,
      "month",
      "standard",
    );
    expect(selected.url).toMatch(/^https:\/\/app\.vnbot\.test\/billing\/pay\//);
    const orderId = decodeURIComponent(selected.url!.split("/").pop()!);
    const order = await service.getOrder(tenant.actor, orderId);
    expect(order.amount).toBe(299_000);
    expect(order.currency).toBe("vnd");
    expect(order.status).toBe("pending");
    expect(order.payment.qrUrl).toContain("https://qr.sepay.vn/img?");

    const baseEventId = (Date.now() % 1_000_000) * 100;

    // 1. Underpayment: recorded, does NOT grant access, QR updates to remaining shortfall
    const under = await sendWebhook(order.code, 100_000, baseEventId + 1);
    expect(under).toMatchObject({ outcome: "underpaid", granted: false, receivedMinor: 100_000 });
    expect(await spaceHasModelAccess(prisma, tenant.spaceId)).toBe(false);
    const afterUnder = await service.getOrder(tenant.actor, orderId);
    expect(afterUnder.status).toBe("underpaid");
    expect(afterUnder.receivedAmount).toBe(100_000);
    expect(afterUnder.payment.qrUrl).toContain("amount=199000");

    // 2. Concurrent webhook replay completing payment: grants ONCE
    const completeEventId = baseEventId + 2;
    const [r1, r2] = await Promise.all([
      sendWebhook(order.code, 199_000, completeEventId),
      sendWebhook(order.code, 199_000, completeEventId),
    ]);
    const outcomes = [r1.outcome, r2.outcome].sort();
    expect(outcomes).toEqual(["applied", "duplicate_event"]);
    expect(await spaceHasModelAccess(prisma, tenant.spaceId)).toBe(true);

    const paidStatus = await service.status(tenant.actor);
    expect(paidStatus).toMatchObject({
      access: true,
      state: "active",
      prepaid: true,
      byokTier: "standard",
      byokInterval: "month",
    });
    const firstPeriodEnd = new Date(paidStatus.currentPeriodEndsAt!);

    // 3. Second distinct transfer against already-paid order: recorded as duplicate_order, does NOT extend
    const dupOrder = await sendWebhook(order.code, 299_000, baseEventId + 3);
    expect(dupOrder).toMatchObject({ outcome: "duplicate_order", granted: false });
    expect(await service.getOrder(tenant.actor, order.id)).toMatchObject({
      overpaidAmount: 299000,
    });
    const statusAfterDup = await service.status(tenant.actor);
    expect(new Date(statusAfterDup.currentPeriodEndsAt!).getTime()).toBe(firstPeriodEnd.getTime());

    // 4. Renewal while active extends from currentPeriodEndsAt (not from now)
    const renewOrder = await service.createOrder(tenant.actor, {
      tier: "standard",
      interval: "month",
    });
    // Also test late transfer after order.expiresAt: expire the order first, then pay it!
    await prisma.billingOrder.update({
      where: { id: renewOrder.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const latePaid = await sendWebhook(renewOrder.code, 299_000, baseEventId + 4);
    expect(latePaid).toMatchObject({ outcome: "applied", granted: true });

    const renewedStatus = await service.status(tenant.actor);
    const secondPeriodEnd = new Date(renewedStatus.currentPeriodEndsAt!);
    // Should be ~30 days AFTER firstPeriodEnd (i.e. ~60 days from now, well past firstPeriodEnd + 25d)
    expect(secondPeriodEnd.getTime() - firstPeriodEnd.getTime()).toBeGreaterThan(
      25 * 24 * 60 * 60 * 1000,
    );

    // Invoices list includes both paid orders
    const invoices = await service.listInvoices(tenant.actor);
    expect(invoices.length).toBeGreaterThanOrEqual(2);
    expect(invoices.every((inv) => inv.status === "paid")).toBe(true);

    // 5. Expiry reminder lifecycle email handler: skips when far from expiry, sends when expiring soon
    const sendEmail = vi.fn(async () => undefined);
    const lifecycle = createLifecycleEmailSender({
      kinds: ["plan-expiry"],
      prisma,
      email: {
        describe: () => ({
          id: "test-email",
          name: "Test email",
          contractVersion: "1.0.0",
          adapterVersion: "0.0.1",
          capabilities: { transactional: true },
        }),
        send: sendEmail,
      },
      jobs: { enqueue: vi.fn(async () => undefined) },
    });
    const reminderMessage = { subject: "Expiry reminder", html: "<p>Renew</p>", text: "Renew" };
    // Still ~60 days away -> must skip sending
    await lifecycle({
      kind: "plan-expiry",
      organizationId: tenant.organizationId,
      userId: tenant.userId,
      claimKey: `plan-expiry-far-${stamp}`,
      message: reminderMessage,
    });
    expect(sendEmail).not.toHaveBeenCalled();

    // Move expiry to 2 days from now -> must send
    await prisma.billingAccount.update({
      where: { organizationId: tenant.organizationId },
      data: { currentPeriodEndsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000) },
    });
    await lifecycle({
      kind: "plan-expiry",
      organizationId: tenant.organizationId,
      userId: tenant.userId,
      claimKey: `plan-expiry-soon-${stamp}`,
      message: reminderMessage,
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);

    // 6. Move expiry into the past -> access immediately ends
    await prisma.billingAccount.update({
      where: { organizationId: tenant.organizationId },
      data: { currentPeriodEndsAt: new Date(Date.now() - 60_000) },
    });
    expect(await spaceHasModelAccess(prisma, tenant.spaceId)).toBe(false);
    await expect(service.status(tenant.actor)).resolves.toMatchObject({
      access: false,
      state: "canceled",
    });
  });

  async function payInFull(actor: Actor, tier: "standard" | "pro", interval: "month" | "year") {
    const order = await service.createOrder(actor, { tier, interval });
    const settled = await sendWebhook(order.code, order.amount);
    expect(settled).toMatchObject({ outcome: "applied", granted: true });
    return order;
  }

  it("commits seven dated jobs with the prepaid transfer, including a replay", async () => {
    const tenant = await createTenant("durable");
    await migrateJobQueue(process.env.DATABASE_URL!);
    const jobs = new GraphileJobPublisher(db.pool);
    const billing = createBillingService({
      prisma,
      provider: sepay,
      webOrigin: "https://app.example.test",
      jobs,
    });
    const order = await billing.createOrder(tenant.actor, { tier: "standard", interval: "month" });
    const keys = [-7, -3, -1, 0, 7, 21, 29].map(
      (day) => `email.lifecycle:plan-expiry:${order.id}:${day}`,
    );
    try {
      const input = sepay.buildSyntheticPrepaidWebhook({
        orderCode: order.code,
        amountMinor: order.amount,
      });
      const event = await sepay.parseWebhook(input.rawBody, input.headers);
      if (!event || typeof event !== "object" || !("prepaidTransfer" in event))
        throw Error("Expected a transfer");
      await billing.settlePrepaidTransfer(event.prepaidTransfer);
      await billing.settlePrepaidTransfer(event.prepaidTransfer);
      const rows = await db.pool.query<{ key: string; run_at: Date }>(
        "SELECT key, run_at FROM graphile_worker.jobs WHERE task_identifier='email.plan_expiry' AND key=ANY($1) ORDER BY run_at",
        [keys],
      );
      expect(rows.rows.map((row) => row.key)).toEqual(keys);
      const end = (await account(tenant.organizationId)).currentPeriodEndsAt!;
      expect(rows.rows[3]?.run_at).toEqual(end);
    } finally {
      await Promise.all(keys.map((key) => jobs.cancel(key)));
      await jobs.close();
    }
  });

  it("B15 schedules every paid reminder and ends computer access at expiry until renewal", async () => {
    const tenant = await createTenant("expiry");
    const order = await payInFull(tenant.actor, "standard", "month");
    const end = (await account(tenant.organizationId)).currentPeriodEndsAt!;
    const reminders = queuedJobs.filter(
      (job) =>
        job.name === "email.plan_expiry" && job.payload.organizationId === tenant.organizationId,
    );
    expect(reminders.map((job) => job.availableAt!.getTime() - end.getTime())).toEqual(
      [-7, -3, -1, 0, 7, 21, 29].map((day) => day * 86400000),
    );
    const bot = await prisma.bot.create({
      data: {
        spaceId: tenant.spaceId,
        userId: tenant.userId,
        name: "Bot",
        color: "ink",
        thread: { create: { spaceId: tenant.spaceId, userId: tenant.userId } },
      },
      include: { thread: true },
    });
    const thread = bot.thread!;
    const context = {
      spaceId: tenant.spaceId,
      userId: tenant.userId,
      threadId: thread.id,
      botId: bot.id,
    };
    const task = await prisma.task.create({
      data: { ...context, prompt: "Test", status: "completed" },
    });
    await prisma.run.create({
      data: {
        ...context,
        taskId: task.id,
        status: "completed",
        trigger: "user",
        completedAt: new Date(end.getTime() - 4 * 86400000),
      },
    });

    const file = await prisma.artifact.create({
      data: {
        spaceId: tenant.spaceId,
        userId: tenant.userId,
        name: "sample.txt",
        mimeType: "text/plain",
        size: 4,
        hash: "test",
        storageKey: "fixture.txt",
        botId: bot.id,
      },
    });
    await prisma.message.create({
      data: { threadId: thread.id, seq: 1, blocks: [], role: "assistant" },
    });
    const email = new EmailEmulator();
    const sender = createLifecycleEmailSender({
      prisma,
      email,
      kinds: ["plan-expiry"],
      jobs: { enqueue: vi.fn() },
      renderExpiry: (user, activity) =>
        planExpiryEmail(user, { webOrigin: "https://app.example.test" }, "vi", { activity }),
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (const job of reminders) {
        if (job.name !== "email.plan_expiry") throw Error("Expected reminder");
        vi.setSystemTime(job.availableAt!);
        if (email.sent.length === 0) {
          email.failNextSends();
          await expect(sender(job.payload)).rejects.toThrow("Emulated email delivery failure");
        }
        await Promise.all([sender(job.payload), sender(job.payload)]);
      }
      expect(email.sent).toHaveLength(7);
      for (const [index, mail] of email.sent.entries()) {
        expect(mail.to).toBe(tenant.actor.email);
        expect(mail.text).toContain(index === 0 ? "0 lượt chạy" : "1 lượt chạy");
        expect(mail.text).toContain("1 tin nhắn trả lời");
        expect(mail.text).toContain("settings%3Dbilling");
      }
      const list = parseAdminArgs(["billing", "past-retention"])!;
      const listed = async () => (await list.run({ prisma } as AdminContext)).text;
      vi.setSystemTime(new Date(end.getTime() + 30 * 86400000 - 1));
      expect(await listed()).not.toContain(tenant.organizationId);
      vi.setSystemTime(new Date(end.getTime() + 30 * 86400000));
      expect(await listed()).toContain(tenant.organizationId);
      vi.setSystemTime(end);
      expect((await sandboxAllowancePlan(prisma, tenant.organizationId))?.limitCents).toBe(0);
      vi.setSystemTime(new Date(end.getTime() + 29 * 86400000));
      await payInFull(tenant.actor, "standard", "month");
      expect(
        (await sandboxAllowancePlan(prisma, tenant.organizationId))!.limitCents,
      ).toBeGreaterThan(0);
      vi.setSystemTime(new Date(end.getTime() + 30 * 86400000));
      expect(await listed()).not.toContain(tenant.organizationId);
      expect(await prisma.message.count({ where: { threadId: thread.id } })).toBe(1);
      expect(await prisma.artifact.findUnique({ where: { id: file.id } })).toMatchObject({
        botId: bot.id,
      });
      expect((await service.getOrder(tenant.actor, order.id)).status).toBe("paid");
    } finally {
      vi.useRealTimers();
    }
  });

  async function account(organizationId: string) {
    return prisma.billingAccount.findUniqueOrThrow({ where: { organizationId } });
  }

  it("starts an upgrade now, deducts every paid period still ahead, and drops them", async () => {
    const tenant = await createTenant("up1");
    const first = await payInFull(tenant.actor, "standard", "month");
    const renewal = await payInFull(tenant.actor, "standard", "month");
    const firstEnd = (await account(tenant.organizationId)).currentPeriodEndsAt!;
    // The renewal starts when the first month ends, and its plan switches in then.
    const renewalJob = queuedJobs.find(
      (job) => job.name === "billing.prepaid_period" && job.payload.orderId === renewal.id,
    );
    expect(renewalJob?.availableAt?.getTime()).toBe(
      (
        await prisma.billingOrder.findUniqueOrThrow({ where: { id: first.id } })
      ).periodEndsAt!.getTime(),
    );

    const upgrade = await service.createOrder(tenant.actor, { tier: "pro", interval: "month" });
    // Almost two full Standard months remain: about 598.000đ, rounded down to whole thousands.
    expect(upgrade.credit).toBeGreaterThanOrEqual(590_000);
    expect(upgrade.credit).toBeLessThanOrEqual(598_000);
    expect(upgrade.credit! % 1000).toBe(0);
    expect(upgrade.amount + upgrade.credit!).toBe(799_000);
    expect(upgrade.startsAt).toBeUndefined();

    const before = Date.now();
    expect(await sendWebhook(upgrade.code, upgrade.amount)).toMatchObject({ outcome: "applied" });
    const upgraded = await account(tenant.organizationId);
    expect(upgraded.byokTier).toBe("pro");
    expect(upgraded.byokPriceCents).toBe(799_000);
    // The cycle restarts today: one Pro month, not the Standard months it replaced.
    expect(upgraded.currentPeriodEndsAt!.getTime()).toBeLessThan(
      firstEnd.getTime() + 2 * 86_400_000,
    );
    expect(upgraded.currentPeriodStartsAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const replaced = await prisma.billingOrder.findMany({
      where: { id: { in: [first.id, renewal.id] } },
    });
    expect(replaced.every((order) => order.supersededAt !== null)).toBe(true);

    // The renewal's queued switch no longer applies once its value paid for the upgrade.
    expect(
      await applyPrepaidOrderPeriod(prisma, {
        orderId: renewal.id,
        now: new Date(firstEnd.getTime() + 1000),
      }),
    ).toBe("skipped");
    expect((await account(tenant.organizationId)).byokTier).toBe("pro");
  });

  it("keeps the running plan until it ends when downgrading, then switches", async () => {
    const tenant = await createTenant("down1");
    await payInFull(tenant.actor, "pro", "month");
    const proEnd = (await account(tenant.organizationId)).currentPeriodEndsAt!;

    const downgrade = await service.createOrder(tenant.actor, {
      tier: "standard",
      interval: "month",
    });
    expect(downgrade.amount).toBe(299_000);
    expect(downgrade.credit).toBeUndefined();
    expect(downgrade.startsAt).toBe(proEnd.toISOString());

    expect(await sendWebhook(downgrade.code, 299_000)).toMatchObject({ outcome: "applied" });
    const paid = await account(tenant.organizationId);
    // Pro stays until its paid month ends; access runs on through the Standard month.
    expect(paid.byokTier).toBe("pro");
    expect(paid.currentPeriodEndsAt!.getTime()).toBeGreaterThan(proEnd.getTime() + 25 * 86_400_000);
    const job = queuedJobs.find(
      (queued) =>
        queued.name === "billing.prepaid_period" && queued.payload.orderId === downgrade.id,
    );
    expect(job?.availableAt?.getTime()).toBe(proEnd.getTime());

    expect(
      await applyPrepaidOrderPeriod(prisma, {
        orderId: downgrade.id,
        now: new Date(proEnd.getTime() - 1000),
      }),
    ).toBe("not_started");
    expect(
      await applyPrepaidOrderPeriod(prisma, {
        orderId: downgrade.id,
        now: new Date(proEnd.getTime() + 1000),
      }),
    ).toBe("applied");
    const switched = await account(tenant.organizationId);
    expect(switched.byokTier).toBe("standard");
    expect(switched.byokPriceCents).toBe(299_000);
    expect(switched.currentPeriodStartsAt!.getTime()).toBe(proEnd.getTime());
  });

  it("spends an upgrade credit once when the running plan lapses inside the quote's 24 hours", async () => {
    const tenant = await createTenant("lapse-twice");
    await payInFull(tenant.actor, "standard", "month");
    const endsAt = (await account(tenant.organizationId)).currentPeriodEndsAt!.getTime();
    vi.useFakeTimers({ toFake: ["Date"] });
    // Quote two upgrades 12 hours before Starter ends, then pay both after it has lapsed.
    vi.setSystemTime(new Date(endsAt - 12 * 3_600_000));
    const monthly = await service.createOrder(tenant.actor, { tier: "pro", interval: "month" });
    const yearly = await service.createOrder(tenant.actor, { tier: "pro", interval: "year" });
    expect(monthly.credit).toBeGreaterThan(0);
    expect(yearly.credit).toBe(monthly.credit);
    vi.setSystemTime(new Date(endsAt + 3_600_000));
    expect(await sendWebhook(monthly.code, monthly.amount)).toMatchObject({ outcome: "applied" });
    expect(await sendWebhook(yearly.code, yearly.amount)).toMatchObject({
      outcome: "underpaid",
      amountMinor: yearly.amount + (yearly.credit ?? 0),
    });
  });

  it("asks for the full price when an upgrade is paid after the running plan lapsed", async () => {
    const tenant = await createTenant("lapse1");
    await payInFull(tenant.actor, "standard", "month");
    const upgrade = await service.createOrder(tenant.actor, { tier: "pro", interval: "month" });
    expect(upgrade.credit).toBeGreaterThan(0);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(
      new Date((await account(tenant.organizationId)).currentPeriodEndsAt!.getTime() + 1),
    );
    const short = await sendWebhook(upgrade.code, upgrade.amount);
    expect(short).toMatchObject({ outcome: "underpaid", amountMinor: 799_000 });
    const rest = await sendWebhook(upgrade.code, 799_000 - upgrade.amount);
    expect(rest).toMatchObject({ outcome: "applied", granted: true });
    expect((await account(tenant.organizationId)).byokTier).toBe("pro");
  });

  it("moves a yearly plan to a higher monthly tier only when the year ends", async () => {
    const tenant = await createTenant("year1");
    await payInFull(tenant.actor, "standard", "year");
    const yearEnd = (await account(tenant.organizationId)).currentPeriodEndsAt!;
    const order = await service.createOrder(tenant.actor, { tier: "pro", interval: "month" });
    expect(order.credit).toBeUndefined();
    expect(order.amount).toBe(799_000);
    expect(order.startsAt).toBe(yearEnd.toISOString());
  });

  it("lists transfers an operator has to reconcile", async () => {
    const tenant = await createTenant("recon1");
    const paid = await payInFull(tenant.actor, "standard", "month");
    // The same order paid twice, a transfer naming no order, and one paying more than the price.
    expect(await sendWebhook(paid.code, 299_000)).toMatchObject({ outcome: "duplicate_order" });
    const pending = await service.createOrder(tenant.actor, {
      tier: "standard",
      interval: "month",
    });
    expect(
      await service.settlePrepaidTransfer({
        direction: "in",
        currency: "vnd",
        content: "Chuyen khoan",
        orderCode: null,
        amountMinor: 50_000,
        providerEventId: pending.id,
      }),
    ).toMatchObject({ outcome: "unmatched" });
    expect(await service.getOrder(tenant.actor, pending.id)).toMatchObject({
      status: "pending",
      receivedAmount: 0,
    });
    const over = await service.createOrder(tenant.actor, { tier: "standard", interval: "month" });
    expect(await sendWebhook(over.code, 310_000)).toMatchObject({ outcome: "applied" });

    const run = billingPrepaidPaymentsCommand.parse(["1"], {});
    if (!run) throw new Error("Expected the command to parse");
    const refund = parseAdminArgs([
      "billing",
      "refund-record",
      over.id,
      "11000",
      "--reason",
      "returned by bank",
    ]);
    expect(refund).toBeTruthy();
    const context = { prisma } as AdminContext;
    const duplicate = await prisma.billingPayment.findFirstOrThrow({
      where: { orderId: paid.id, outcome: "duplicate_order" },
    });
    const returned = await parseAdminArgs([
      "billing",
      "refund-record",
      paid.id,
      "299000",
      "--reason",
      "duplicate transfer",
    ])!.run(context);
    expect(returned.json.paymentId).toBe(duplicate.id);
    const first = await refund!.run(context);
    const payment = await prisma.billingPayment.findFirstOrThrow({ where: { orderId: over.id } });
    expect(first.json).toMatchObject({
      paymentId: payment.id,
      amountVnd: 11000,
      reason: "returned by bank",
      operator: expect.any(String),
      recordedAt: expect.any(Date),
    });
    const partial = parseAdminArgs([
      "billing",
      "refund-record",
      payment.id,
      "1000",
      "--reason",
      "second instalment",
    ]);
    await partial!.run(context);
    expect(await prisma.billingRefundRecord.count({ where: { paymentId: payment.id } })).toBe(2);
    const excessive = parseAdminArgs([
      "billing",
      "refund-record",
      payment.id,
      "300000",
      "--reason",
      "invalid",
    ]);
    await expect(excessive!.run(context)).rejects.toThrow("vượt");
    const result = await run({ prisma } as unknown as AdminContext);
    expect(result.text).toContain("returned by bank");
    expect(result.text).toContain(`duplicate_order  299000 VND  order ${paid.code}`);
    expect(result.text).toContain("unmatched  50000 VND");
    expect(result.text).toContain(`overpaid  order ${over.code}  received 310000 of 299000`);
  });
});
