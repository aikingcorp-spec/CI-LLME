import type { PrismaClient } from "@rakazo/db";
import type { AdminCommand } from "./admin-command.js";

export const storageUsageCommand: AdminCommand = {
  path: ["storage", "list"],
  usage: "[--monthly-price-usd-per-gb <price>]",
  flags: [],
  stringFlags: ["monthly-price-usd-per-gb"],
  parse: (args, flags) => {
    const raw = flags["monthly-price-usd-per-gb"];
    const price = raw === undefined ? undefined : Number(raw);
    if (
      args.length ||
      (raw !== undefined &&
        (typeof raw !== "string" || !raw.trim() || !Number.isFinite(price) || price! < 0))
    )
      return null;
    return ({ prisma }) => listStorageUsage(prisma, price);
  },
};

export async function listStorageUsage(prisma: PrismaClient, pricePerGb = 0.015) {
  const rows = await prisma.$queryRaw<
    { id: string; name: string; used: bigint; allowance: bigint | null }[]
  >`
      SELECT o.id,o.name,COALESCE(s."usedBytes",0) AS used, organization_storage_limit(o.id) AS allowance
      FROM organization o LEFT JOIN organization_storage s ON s."organizationId"=o.id ORDER BY used DESC,o.id`;
  const organizations = rows.map((row) => ({
    id: row.id,
    name: row.name,
    estimatedMonthlyCostUsd: Number(((Number(row.used) / 1e9) * pricePerGb).toFixed(6)),
    usedBytes: Number(row.used),
    limitBytes: row.allowance === null ? null : Number(row.allowance),
    percent: row.allowance === null ? null : Number((row.used * 10000n) / row.allowance) / 100,
  }));
  return {
    json: { organizations },
    text: [
      "ID\tOrganization\tĐã dùng (byte)\tHạn mức (byte)\tPhần trăm\tChi phí ước tính (USD/tháng)",
      ...organizations.map((o) =>
        [
          o.id,
          o.name,
          o.usedBytes,
          o.limitBytes ?? "Không giới hạn",
          o.percent === null ? "—" : `${o.percent}%`,
          o.estimatedMonthlyCostUsd,
        ].join("\t"),
      ),
    ].join("\n"),
  };
}
