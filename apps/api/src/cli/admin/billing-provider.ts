import type { BillingProvider } from "@rakazo/adapter-kit";
import {
  SepayBillingProvider,
  StripeBillingProvider,
  sepayBillingConfigFromEnv,
  stripeBillingConfigFromEnv,
} from "@rakazo/adapters";
import type { AppEnv } from "../../env.js";

export function adminBillingProvider(env: AppEnv): BillingProvider | undefined {
  const sepay = sepayBillingConfigFromEnv(env);
  if (sepay) return new SepayBillingProvider(sepay);
  const stripe = stripeBillingConfigFromEnv(env);
  return stripe ? new StripeBillingProvider(stripe) : undefined;
}
