import type { ComputerRef, JobPublisher, SandboxProvider } from "@rakazo/adapter-kit";
import { computerAllowanceCheckJob } from "@rakazo/adapter-kit";
import {
  COMPUTER_ALLOWANCE_USED_ERROR,
  ComputerSizeSchema,
  PREPAID_COMPUTER_EXHAUSTED,
  PREPAID_COMPUTER_EXPIRED,
  SANDBOX_HOURLY_COST_MICROS,
  SANDBOX_SIZE_HOURLY_COST_MICROS,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { MICROS_PER_DOLLAR, runAsSystem, sandboxAllowancePlan, sandboxRunHours } from "@rakazo/db";
import { sandboxKindCapabilities } from "./sandbox-kind-capabilities.js";

type AllowanceDeps = { prisma: PrismaClient; sandbox: SandboxProvider };

/** Host computers run on the user's own machine and cost nothing. */
export function sandboxHourlyCostMicros(
  sandbox: SandboxProvider,
  computer: Pick<ComputerRef, "kind"> & { size?: string | null },
): number {
  if (sandboxKindCapabilities(computer.kind).runsOnUserMachine) return 0;
  if (!sandbox.billsWhileRunning?.(computer)) return 0;
  const size = ComputerSizeSchema.safeParse(computer.size).data;
  if (size === "small")
    return (
      sandboxKindCapabilities(computer.kind).smallComputer?.hourlyCostMicros ??
      SANDBOX_HOURLY_COST_MICROS
    );
  return size ? SANDBOX_SIZE_HOURLY_COST_MICROS[size] : SANDBOX_HOURLY_COST_MICROS;
}

/** Standard-hour equivalents keep the allowance and its breakdown in the same units. */
export function sandboxDisplayedHourMicros(sandbox: SandboxProvider): number {
  return sandboxKindCapabilities(sandbox.describe().id).sizedUsage
    ? SANDBOX_SIZE_HOURLY_COST_MICROS.standard
    : SANDBOX_HOURLY_COST_MICROS;
}

/** This period's computer allowance and spend, in micro-dollars; null when it has no limit. */
export async function sandboxAllowance(
  deps: AllowanceDeps,
  organizationId: string,
  now = new Date(),
): Promise<{
  limitMicros: number;
  usedMicros: number;
  resetsAt: Date | null;
  prepaidEndsAt?: Date;
} | null> {
  const plan = await sandboxAllowancePlan(deps.prisma, organizationId, now);
  if (plan === null) return null;
  const runs = await sandboxRunHours(deps.prisma, organizationId, plan.since, now);
  const usedMicros = runs.reduce(
    (sum, run) => sum + run.hours * sandboxHourlyCostMicros(deps.sandbox, run),
    0,
  );
  return {
    limitMicros: (plan.limitCents * MICROS_PER_DOLLAR) / 100,
    usedMicros: Math.round(usedMicros),
    resetsAt: plan.resetsAt,
    ...(plan.prepaidEndsAt && { prepaidEndsAt: plan.prepaidEndsAt }),
  };
}

/** Whole hours, or tenths under one hour, so time that is left never reads as zero. */
export function sandboxHoursLeft(
  allowance: { limitMicros: number; usedMicros: number },
  hourMicros = SANDBOX_HOURLY_COST_MICROS,
): number {
  const hours = Math.max(0, allowance.limitMicros - allowance.usedMicros) / hourMicros;
  return hours >= 1 ? Math.floor(hours) : Math.floor(hours * 10) / 10;
}

/** The budget and start refusal for this computer, or null when it is unmetered. */
export async function computerAllowance(
  deps: AllowanceDeps,
  computer: { spaceId: string; kind: string },
) {
  if (sandboxHourlyCostMicros(deps.sandbox, { kind: computer.kind }) === 0) return null;
  const space = await deps.prisma.space.findUnique({
    where: { id: computer.spaceId },
    select: { organizationId: true },
  });
  if (!space) return null;
  const allowance = await sandboxAllowance(deps, space.organizationId);
  if (!allowance) return null;
  const refusal =
    allowance.usedMicros < allowance.limitMicros
      ? null
      : !allowance.prepaidEndsAt
        ? COMPUTER_ALLOWANCE_USED_ERROR
        : allowance.prepaidEndsAt.getTime() <= Date.now()
          ? PREPAID_COMPUTER_EXPIRED
          : PREPAID_COMPUTER_EXHAUSTED;
  return { ...allowance, organizationId: space.organizationId, refusal };
}

export async function sandboxAllowanceUsedUp(
  deps: AllowanceDeps,
  computer: { spaceId: string; kind: string },
) {
  return Boolean((await computerAllowance(deps, computer))?.refusal);
}

export async function scheduleAllowanceDeadlines(
  deps: AllowanceDeps & { jobs: JobPublisher },
  allowance: NonNullable<Awaited<ReturnType<typeof computerAllowance>>>,
) {
  if (!allowance.prepaidEndsAt) return;
  const running = await runAsSystem(
    "schedule computer stops across the prepaid organization's Spaces",
    () =>
      deps.prisma.computer.findMany({
        where: { space: { organizationId: allowance.organizationId }, state: "running" },
        select: { id: true, kind: true, runningSize: true },
      }),
  );
  const billed = running
    .map((c) => ({
      id: c.id,
      rate: sandboxHourlyCostMicros(deps.sandbox, { kind: c.kind, size: c.runningSize }),
    }))
    .filter((c) => c.rate > 0);
  const hourly = billed.reduce((sum, c) => sum + c.rate, 0);
  if (!hourly) return;
  const remaining = Math.max(0, allowance.limitMicros - allowance.usedMicros);
  const at = new Date(
    Math.min(
      allowance.prepaidEndsAt.getTime(),
      Date.now() + Math.ceil((remaining * 3600000) / hourly),
    ),
  );
  await Promise.all(billed.map(({ id }) => deps.jobs.enqueue(computerAllowanceCheckJob(id, at))));
}
