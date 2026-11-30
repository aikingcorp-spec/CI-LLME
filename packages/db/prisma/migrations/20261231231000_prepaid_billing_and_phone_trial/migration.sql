-- Additive and backward-compatible: previous releases ignore nullable user phone columns,
-- the defaulted prepaid flag, and the four new prepaid/phone-verification tables.

ALTER TABLE "user"
    ADD COLUMN "phoneNumber" TEXT,
    ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

ALTER TABLE "billing_accounts"
    ADD COLUMN "prepaid" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "phone_verification_challenges" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "codeSalt" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "failedChecks" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_verification_challenges_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "phone_verification_challenges_userId_createdAt_idx"
    ON "phone_verification_challenges"("userId", "createdAt");
CREATE INDEX "phone_verification_challenges_phoneNumber_createdAt_idx"
    ON "phone_verification_challenges"("phoneNumber", "createdAt");

ALTER TABLE "phone_verification_challenges"
    ADD CONSTRAINT "phone_verification_challenges_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "phone_verification_challenges" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "phone_verification_challenges_system"
    ON "phone_verification_challenges" USING ((SELECT app_rls_bypass()));

CREATE TABLE "phone_trial_grants" (
    "phoneNumber" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_trial_grants_pkey" PRIMARY KEY ("phoneNumber")
);

CREATE INDEX "phone_trial_grants_userId_idx" ON "phone_trial_grants"("userId");
CREATE INDEX "phone_trial_grants_organizationId_idx" ON "phone_trial_grants"("organizationId");

ALTER TABLE "phone_trial_grants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "phone_trial_grants_system"
    ON "phone_trial_grants" USING ((SELECT app_rls_bypass()));

CREATE TABLE "billing_orders" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "orderCode" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "receivedMinor" INTEGER NOT NULL DEFAULT 0,
    "qrImageUrl" TEXT,
    "bankCode" TEXT,
    "bankName" TEXT,
    "accountNumber" TEXT,
    "accountHolder" TEXT,
    "transferContent" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "periodStartsAt" TIMESTAMP(3),
    "periodEndsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_orders_orderCode_key" ON "billing_orders"("orderCode");
CREATE INDEX "billing_orders_organizationId_createdAt_idx"
    ON "billing_orders"("organizationId", "createdAt");

ALTER TABLE "billing_orders"
    ADD CONSTRAINT "billing_orders_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "billing_orders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "billing_orders_system"
    ON "billing_orders" USING ((SELECT app_rls_bypass()));

CREATE TABLE "billing_payments" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerEventId" TEXT NOT NULL,
    "orderId" TEXT,
    "matchedCode" TEXT,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "referenceCode" TEXT,
    "gateway" TEXT,
    "accountNumber" TEXT,
    "outcome" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_payments_provider_providerEventId_key"
    ON "billing_payments"("provider", "providerEventId");
CREATE INDEX "billing_payments_orderId_idx" ON "billing_payments"("orderId");

ALTER TABLE "billing_payments"
    ADD CONSTRAINT "billing_payments_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "billing_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "billing_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "billing_payments_system"
    ON "billing_payments" USING ((SELECT app_rls_bypass()));
