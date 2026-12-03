ALTER TABLE "deployment_settings" ADD COLUMN "prepaidPlansEnabled" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE billing_refund_records (
  id text PRIMARY KEY,
  "paymentId" text NOT NULL REFERENCES billing_payments(id) ON DELETE RESTRICT,
  "amountVnd" integer NOT NULL CHECK ("amountVnd" > 0),
  operator text NOT NULL,
  reason text NOT NULL,
  "recordedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "billing_refund_records_paymentId_idx" ON billing_refund_records ("paymentId");
ALTER TABLE billing_refund_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY refund_system ON billing_refund_records USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT ON billing_refund_records TO rakazo_app;
