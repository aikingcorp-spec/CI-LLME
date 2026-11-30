import type {
  BackgroundJob,
  PhoneVerificationMessage,
  PhoneVerificationSender,
} from "@rakazo/adapter-kit";
import { createLifecycleEmailSender, SepayBillingProvider } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { applyPrepaidOrderPeriod, asSystem, createDb, spaceHasModelAccess } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AdminContext } from "../cli/admin/admin-command.js";
import { billingPrepaidPaymentsCommand } from "../cli/admin/billing-prepaid-command.js";
import { createBillingService } from "./billing.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

dbTests("prepaid billing and cardless phone-verified trial", () => {
  const stamp = `${process.pid}-${Date.now()}`;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  const sentCodes: PhoneVerificationMessage[] = [];
  const scheduledEmails: Array<{ kind: string; userId: string; claimKey?: string }> = [];
  const realtimePublished: Array<{ channel: string; event: unknown }> = [];
  const queuedJobs: BackgroundJob[] = [];

  const phoneSender: PhoneVerificationSender = {
    describe: () => ({
      id: "test-phone",
      name: "Test phone",
      contractVersion: "1.0.0",
      adapterVersion: "0.0.1",
      capabilities: { channel: "test" },
    }),
    async send(message) {
      sentCodes.push(message);
    },
  };

  const sepay = new SepayBillingProvider({
    apiKey: `sepay-test-key-${stamp}`,
    bankCode: "MB",
    bankName: "MB Bank",
    accountNumber: "0123456789",
    accountHolder: "VNBOT TEST",
    // Not the default, so an order made without the configured prefix would never match a transfer.
    orderCodePrefix: "VNBTEST",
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
    await prisma.phoneTrialGrant.deleteMany({
      where: { phoneNumber: { in: ["+84912345678", "+84987654321"] } },
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  it("enforces one trial per normalized Vietnamese phone even after account deletion, and removes access on expiry", async () => {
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
    await expect(service.requestTrialCode(first.actor, "0912345678")).rejects.toThrow(/wait/i);

    // Wrong code is rejected
    const wrongCode = delivered!.code === "000000" ? "111111" : "000000";
    await expect(
      service.verifyTrialCode(first.actor, { phone: "+84912345678", code: wrongCode }),
    ).rejects.toThrow(/incorrect/i);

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
    expect(await spaceHasModelAccess(prisma, first.spaceId)).toBe(true);
    expect(scheduledEmails.some((e) => e.kind === "plan-expiry" && e.userId === first.userId)).toBe(
      true,
    );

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
    await expect(service.requestTrialCode(second.actor, "+84912345678")).rejects.toThrow(
      /already been used/i,
    );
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

  it("asks for the full price when an upgrade is paid after the running plan lapsed", async () => {
    const tenant = await createTenant("lapse1");
    await payInFull(tenant.actor, "standard", "month");
    const upgrade = await service.createOrder(tenant.actor, { tier: "pro", interval: "month" });
    expect(upgrade.credit).toBeGreaterThan(0);

    await prisma.billingAccount.update({
      where: { organizationId: tenant.organizationId },
      data: { currentPeriodEndsAt: new Date(Date.now() - 60_000) },
    });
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
    expect(await sendWebhook("VNBTESTZZZZZZZZ", 50_000)).toMatchObject({ outcome: "unmatched" });
    const over = await service.createOrder(tenant.actor, { tier: "standard", interval: "month" });
    expect(await sendWebhook(over.code, 310_000)).toMatchObject({ outcome: "applied" });

    const run = billingPrepaidPaymentsCommand.parse(["1"], {});
    if (!run) throw new Error("Expected the command to parse");
    const result = await run({ prisma } as unknown as AdminContext);
    expect(result.text).toContain(`duplicate_order  299000 VND  order ${paid.code}`);
    expect(result.text).toContain("unmatched  50000 VND");
    expect(result.text).toContain(`overpaid  order ${over.code}  received 310000 of 299000`);
  });
});
