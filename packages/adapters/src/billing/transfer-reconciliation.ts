import type {
  BillingPrepaidTransfer,
  BillingProvider,
  JobPublisher,
  RealtimeFanout,
} from "@rakazo/adapter-kit";
import {
  computerAllowanceCheckJob,
  lifecycleEmailJob,
  PREPAID_REMINDER_DAYS,
  prepaidPeriodJob,
} from "@rakazo/adapter-kit";
import type { Prisma, PrismaClient } from "@rakazo/db";
import {
  assertLeaseHeld,
  LeaseHeldError,
  publishOrganizationChange,
  recordPrepaidTransfer,
  runAsSystem,
  withLease,
} from "@rakazo/db";

interface TransferSettlement {
  prisma: PrismaClient;
  provider: BillingProvider;
  jobs?: Pick<JobPublisher, "enqueueIn">;
  realtime?: RealtimeFanout;
}

export async function queuePrepaidComputerChecks(
  jobs: Pick<JobPublisher, "enqueueIn">,
  tx: Prisma.TransactionClient,
  organizationId: string,
) {
  const computers = await tx.computer.findMany({
    where: { state: "running", space: { organizationId } },
    select: { id: true },
  });
  for (const { id } of computers) await jobs.enqueueIn(tx, computerAllowanceCheckJob(id));
}

export async function settleIncomingTransfer(
  deps: TransferSettlement,
  transfer: BillingPrepaidTransfer,
) {
  const { prisma, provider, jobs, realtime } = deps;
  const result = await recordPrepaidTransfer(prisma, {
    provider: provider.describe().id,
    transfer,
    ...(jobs
      ? {
          async schedulePeriodDeadlines(tx, { organizationId, orderId, endsAt }) {
            // An upgrade may change both the allowance and the paid-through date while a machine is up.
            await queuePrepaidComputerChecks(jobs, tx, organizationId);
            for (const day of PREPAID_REMINDER_DAYS)
              await jobs.enqueueIn(
                tx,
                lifecycleEmailJob(
                  { kind: "plan-expiry", organizationId, orderId, day },
                  new Date(endsAt.getTime() + day * 86400000),
                ),
              );
          },
          scheduleOrderStart: (tx, start) =>
            jobs.enqueueIn(
              tx,
              prepaidPeriodJob(
                { organizationId: start.organizationId, orderId: start.orderId },
                start.startsAt,
              ),
            ),
        }
      : {}),
  });
  if (
    result.organizationId &&
    (result.outcome === "applied" ||
      result.outcome === "underpaid" ||
      result.outcome === "duplicate_order")
  )
    await publishOrganizationChange(prisma, realtime, result.organizationId);
  return result;
}

export function createTransferReconciliationJob(deps: TransferSettlement, signal?: AbortSignal) {
  const { prisma, provider } = deps;
  const feed = provider.incomingTransfers;
  if (!feed) return undefined;
  const { key } = feed;
  return () =>
    runAsSystem("reconcile prepaid transfers", async () => {
      try {
        await withLease(
          prisma,
          "billing-transfer:" + key,
          { ttlMs: 60000, ...(signal && { signal }) },
          async (lease) => {
            const saved = await prisma.billingTransferCursor.upsert({
              where: { key },
              create: { key, since: new Date(Date.now() - 2 * 86400000) },
              update: {},
            });
            const cursor = await feed.read({ ...saved, signal: lease.signal }, async (transfer) => {
              lease.signal.throwIfAborted();
              await settleIncomingTransfer(deps, transfer);
            });
            if (cursor !== saved.cursor)
              await prisma.$transaction(async (tx) => {
                await assertLeaseHeld(tx, lease);
                await tx.billingTransferCursor.update({ where: { key }, data: { cursor } });
              });
          },
        );
      } catch (error) {
        if (!(error instanceof LeaseHeldError && error.key === "billing-transfer:" + key))
          throw error;
      }
    });
}
