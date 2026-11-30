import type {
  Actor,
  BillingStatus,
  ByokInterval,
  ByokTier,
  CloudComputers,
  ComputerSize,
} from "@rakazo/contracts";
import type { readComputerUsage } from "./computer-usage.js";
import type { PrepaidBillingMethods } from "./prepaid-billing.js";
/** Where checkout was opened; the mobile app's in-app browser closes on the return. */
export type BillingClient = "mobile" | undefined;

/** Product-side billing: access rules, checkout, and pull-based sync from the provider. */
export interface BillingService extends PrepaidBillingMethods {
  readonly modelCreditsEnabled: boolean;
  readonly referralsEnabled: boolean;
  status(actor: Actor): Promise<BillingStatus>;
  computerUsage(actor: Actor): ReturnType<typeof readComputerUsage>;
  /** Null where sizes cannot be chosen. */
  cloudComputers(actor: Actor): Promise<CloudComputers | null>;
  setComputerSize(actor: Actor, computerId: string, size: ComputerSize): Promise<void>;
  selectFunding(
    actor: Actor,
    funding: "byok" | "credits",
    client?: BillingClient,
    interval?: ByokInterval,
    tier?: ByokTier,
  ): Promise<{ ok: true; url?: string }>;
  purchaseCredits(
    actor: Actor,
    input: { amountCents: number; monthly: boolean; client?: BillingClient },
  ): Promise<{ url: string }>;
  setMonthlyCredits(actor: Actor, amountCents: number): Promise<{ ok: true }>;
  checkout(
    actor: Actor,
    client?: BillingClient,
    interval?: ByokInterval,
    tier?: ByokTier,
  ): Promise<{ url: string }>;
  portal(actor: Actor, client?: BillingClient): Promise<{ url: string }>;
  /** Ends the organization's trial and bills the first period now. */
  endTrial(actor: Actor): Promise<void>;
  switchToYearly(actor: Actor): Promise<void>;
  /** Moves the own-key plan to another tier at the same interval, billing the difference now. */
  changeTier(actor: Actor, tier: ByokTier): Promise<void>;
  /** Re-fetches the customer's subscription and bills the member count if it drifted. */
  sync(customerId: string): Promise<void>;
  /**
   * Reports the customer's plan payments to the partner program and withdraws reversed ones, also
   * for a customer whose organization was deleted. Rejects when a withdrawal failed or the
   * payments could not be read; a failed sale report is left for the next event.
   */
  reportPartnerSales(customerId: string): Promise<void>;
  /** Syncs the actor's organization, e.g. on return from checkout before the webhook lands. */
  syncForActor(actor: Actor): Promise<void>;
  /** Pushes the organization's member count to the provider. Call when members change. */
  syncSeats(organizationId: string): Promise<void>;
  cancelForDeletedUser(userId: string): Promise<void>;
  cancelOrganizationSubscriptions(
    organizationId: string,
    expectedCustomerId?: string,
  ): Promise<void>;
  claimReferral(actor: Actor, code: string): Promise<void>;
}
