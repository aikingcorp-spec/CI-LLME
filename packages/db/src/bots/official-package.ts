import { OfficialPackageSchema } from "@rakazo/contracts";
import type { Prisma, PrismaClient } from "../database/client.js";
import { readJsonColumn } from "../database/json-column.js";
export async function installedOfficialPackage(
  db: Pick<PrismaClient | Prisma.TransactionClient, "capabilityInstall">,
  spaceId: string,
  botId: string,
) {
  const row = await db.capabilityInstall.findFirst({
    where: { botId, spaceId, kind: "bot-official" },
    select: { id: true, config: true },
  });
  if (!row) return null;
  return readJsonColumn(
    OfficialPackageSchema,
    row.config,
    { table: "capability_installs", column: "config", id: row.id },
    "reject",
  );
}
