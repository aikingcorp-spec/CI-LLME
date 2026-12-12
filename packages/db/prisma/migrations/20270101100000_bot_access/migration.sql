-- Additive: older releases never read or write these tables.
-- CreateTable
CREATE TABLE "api_keys" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT,
    "botId" TEXT,
    "configId" TEXT NOT NULL DEFAULT 'default',
    "name" TEXT,
    "start" TEXT,
    "referenceId" TEXT NOT NULL,
    "prefix" TEXT,
    "key" TEXT NOT NULL,
    "refillInterval" INTEGER,
    "refillAmount" INTEGER,
    "lastRefillAt" TIMESTAMP(3),
    "enabled" BOOLEAN DEFAULT true,
    "rateLimitEnabled" BOOLEAN DEFAULT true,
    "rateLimitTimeWindow" INTEGER,
    "rateLimitMax" INTEGER,
    "requestCount" INTEGER DEFAULT 0,
    "remaining" INTEGER,
    "lastRequest" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "permissions" TEXT,
    "metadata" TEXT,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "api_keys_configId_idx" ON "api_keys"("configId");
CREATE INDEX "api_keys_referenceId_idx" ON "api_keys"("referenceId");
CREATE INDEX "api_keys_key_idx" ON "api_keys"("key");
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_referenceId_fkey" FOREIGN KEY ("referenceId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "api_keys_spaceId_referenceId_idx" ON "api_keys"("spaceId", "referenceId");
CREATE INDEX "api_keys_botId_idx" ON "api_keys"("botId");
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_spaceId_referenceId_fkey"
  FOREIGN KEY ("spaceId", "referenceId") REFERENCES "space_members"("spaceId", "userId")
  ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_botId_fkey"
  FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
