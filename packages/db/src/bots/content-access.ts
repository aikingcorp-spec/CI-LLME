import type { CatalogTemplate } from "@rakazo/contracts";
import { OfficialPackageSchema } from "@rakazo/contracts";
import { effectiveBillingStatus } from "../billing/billing.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { readJsonColumn } from "../database/json-column.js";
import { runAsSystem, runAsSystemInTransaction } from "../database/row-security.js";

type Plan = CatalogTemplate["requiredPlan"];
type Gift = { packageRef: string; owns: boolean; updates: string; updatesUntil: Date | null };
type Entry = Pick<CatalogTemplate, "id" | "version" | "requiredPlan"> & {
  collectionIds?: string[];
  premiumPlans?: readonly Plan[];
};

export function contentAccess(
  plan: Plan,
  eligible: readonly Plan[],
  gift?: Gift | readonly Gift[],
  now = new Date(),
) {
  const gifts = gift ? ("packageRef" in gift ? [gift] : gift) : [];
  const included = eligible.includes("free") || eligible.includes(plan);
  const install = included || gifts.some((row) => row.owns);
  const updates =
    included ||
    gifts.some(
      (row) =>
        row.updates === "forever" ||
        (row.updates === "while-plan" && plan !== "free") ||
        (row.updates === "until" && !!row.updatesUntil && row.updatesUntil > now),
    );
  return { install, updates, reason: included ? "included" : gifts.length ? "gift" : "preview" };
}

const ownedRef = (id: string, version: number | string) => `version:${id}:${version}`;

// The install row follows the bot's lifecycle. Record the version independently of the bot.
export async function rememberCatalogVersion(
  tx: Prisma.TransactionClient,
  spaceId: string,
  id: string,
  version: number | string,
) {
  await runAsSystemInTransaction(
    tx,
    "record the Organization's installed catalog version",
    () =>
      tx.$executeRaw`INSERT INTO catalog_content_gifts ("organizationId", "packageRef", owns, updates)
      SELECT "organizationId", ${ownedRef(id, version)}, true, 'none' FROM spaces WHERE id=${spaceId}
      ON CONFLICT ("organizationId", "packageRef") DO NOTHING`,
  );
}

export function catalogEntryAccess(
  entry: Entry,
  plan: Plan,
  gifts: ReadonlyMap<string, Gift>,
  versions: ReadonlySet<number> | undefined,
  version = entry.version,
  now = new Date(),
) {
  const applicable = [
    entry.id,
    ...(entry.collectionIds ?? []).flatMap((id) => [id, `collection:${id}`]),
  ].flatMap((ref) => {
    const gift = gifts.get(ref);
    return gift ? [gift] : [];
  });
  const eligible: readonly Plan[] =
    entry.premiumPlans ??
    (entry.requiredPlan === "standard" ? ["standard", "pro"] : [entry.requiredPlan]);
  const access = contentAccess(plan, eligible, applicable, now);
  const firstGift =
    !versions?.size && version === entry.version && applicable.some((gift) => gift.owns);
  const ownedVersion = versions?.has(version) || firstGift ? version : null;
  const install = access.install && (access.reason !== "gift" || !versions?.size || access.updates);
  return {
    ...access,
    install,
    ownedVersion,
    hasOwnedVersion: !!versions?.size || firstGift,
  };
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
  const now = new Date();
  const active = billingEnabled && effectiveBillingStatus(account, now) === "active";
  const plan: Plan = !active
    ? "free"
    : ["pro", "max", "ultra"].includes(account?.byokTier ?? "")
      ? "pro"
      : "standard";
  const scope = { space: { organizationId: organization.id }, kind: "bot-official" };
  const [rows, installs] = await Promise.all([
    prisma.$queryRaw<
      Gift[]
    >`SELECT "packageRef", owns, updates, "updatesUntil" FROM catalog_content_gifts WHERE "organizationId"=${organization.id}`,
    runAsSystem("read official installation versions within the current Organization", () =>
      prisma.capabilityInstall.findMany({
        where: { ...scope, version: { not: null } },
        distinct: ["source", "version"],
        select: { source: true, version: true },
      }),
    ),
  ]);
  const gifts = new Map(rows.map((row) => [row.packageRef, row]));
  const owned = new Map<string, Set<number>>();
  function addVersion(id: string, version: number) {
    if (!Number.isSafeInteger(version) || version < 1) return;
    const versions = owned.get(id) ?? new Set<number>();
    versions.add(version);
    owned.set(id, versions);
  }
  for (const row of installs) addVersion(row.source, Number(row.version));
  for (const row of rows) {
    if (!row.owns) continue;
    const match = /^version:([a-z0-9-]+):([1-9]\d*)$/.exec(row.packageRef);
    if (match?.[1] && match[2]) addVersion(match[1], Number(match[2]));
  }
  const check = (entry: Entry, version?: number) =>
    catalogEntryAccess(entry, plan, gifts, owned.get(entry.id), version, now);
  async function installedVersion(id: string, version: number) {
    const row = await runAsSystem(
      "read an exact official package within the current Organization",
      () =>
        prisma.capabilityInstall.findFirst({
          where: { ...scope, source: id, version: String(version) },
          select: { id: true, config: true },
        }),
    );
    if (!row) return null;
    const pack = readJsonColumn(
      OfficialPackageSchema,
      row.config,
      { table: "capability_installs", column: "config", id: row.id },
      "reject",
    );
    return pack.reference.ref === id &&
      pack.reference.version === version &&
      pack.template.id === id &&
      pack.template.version === version
      ? pack
      : null;
  }
  return Object.assign(check, { installedVersion });
}
