import type { BillingProvider } from "@rakazo/adapter-kit";
import {
  PostgresRealtimeFanout,
  SepayBillingProvider,
  StripeBillingProvider,
  sepayBillingConfigFromEnv,
  stripeBillingConfigFromEnv,
} from "@rakazo/adapters";
import { publishOrganizationChange } from "@rakazo/db";
import type { AppEnv } from "../../env.js";
import type { AdminContext } from "./admin-command.js";

export function adminBillingProvider(env: AppEnv): BillingProvider | undefined {
  const sepay = sepayBillingConfigFromEnv(env);
  if (sepay) return new SepayBillingProvider(sepay);
  const stripe = stripeBillingConfigFromEnv(env);
  return stripe ? new StripeBillingProvider(stripe) : undefined;
}

export function publishAdminBillingChange(
  { prisma, pool, env }: Pick<AdminContext, "prisma" | "pool" | "env">,
  organizationId: string,
) {
  const publisher = new PostgresRealtimeFanout({
    connectionString: env.realtimeDatabaseUrl,
    publisher: pool,
  });
  // Publishing uses the CLI pool. A listener connection opens only for a subscription.
  return publishOrganizationChange(prisma, publisher, organizationId);
}
