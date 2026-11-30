-- Prepaid plan changes follow the usual subscription rules: an upgrade starts now and deducts
-- the value left in the running plan, a downgrade starts when the running plan ends.
ALTER TABLE "billing_orders" ADD COLUMN "creditMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "billing_orders" ADD COLUMN "supersededAt" TIMESTAMP(3);
