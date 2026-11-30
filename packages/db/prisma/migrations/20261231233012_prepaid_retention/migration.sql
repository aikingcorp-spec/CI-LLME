-- The deadline follows the paid-through date, including renewals by the previous release.
ALTER TABLE "billing_accounts" ADD COLUMN "retentionEndsAt" timestamp(3)
GENERATED ALWAYS AS (
  CASE WHEN prepaid AND "paidAt" IS NOT NULL
       THEN "currentPeriodEndsAt" + interval '30 days' END
) STORED;
CREATE INDEX "billing_accounts_retentionEndsAt_idx" ON "billing_accounts" ("retentionEndsAt");
