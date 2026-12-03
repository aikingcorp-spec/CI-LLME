-- Additive: older releases never read or write these tables.
CREATE TABLE "bot_share_links" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "maxRecipients" INTEGER NOT NULL,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "allowedEmails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bot_share_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bot_share_links_maxRecipients_check" CHECK ("maxRecipients" >= 1),
    CONSTRAINT "bot_share_links_importedCount_check" CHECK ("importedCount" >= 0 AND "importedCount" <= "maxRecipients")
);

CREATE TABLE "bot_share_items" (
    "id" TEXT NOT NULL,
    "shareLinkId" TEXT NOT NULL,
    "sourceBotId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bot_share_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bot_share_claims" (
    "id" TEXT NOT NULL,
    "shareLinkId" TEXT NOT NULL,
    "recipientUserId" TEXT NOT NULL,
    "recipientSpaceId" TEXT,
    "importedBotIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bot_share_claims_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bot_share_links_tokenHash_key" ON "bot_share_links"("tokenHash");

CREATE INDEX "bot_share_links_spaceId_ownerUserId_createdAt_idx" ON "bot_share_links"("spaceId", "ownerUserId", "createdAt");

CREATE INDEX "bot_share_links_ownerUserId_createdAt_idx" ON "bot_share_links"("ownerUserId", "createdAt");

CREATE UNIQUE INDEX "bot_share_items_shareLinkId_position_key" ON "bot_share_items"("shareLinkId", "position");

CREATE INDEX "bot_share_items_sourceBotId_idx" ON "bot_share_items"("sourceBotId");

CREATE UNIQUE INDEX "bot_share_claims_shareLinkId_recipientUserId_key" ON "bot_share_claims"("shareLinkId", "recipientUserId");

CREATE INDEX "bot_share_claims_recipientUserId_importedAt_idx" ON "bot_share_claims"("recipientUserId", "importedAt");

CREATE INDEX "bot_share_claims_recipientSpaceId_idx" ON "bot_share_claims"("recipientSpaceId");

ALTER TABLE "bot_share_links" ADD CONSTRAINT "bot_share_links_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bot_share_links" ADD CONSTRAINT "bot_share_links_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bot_share_items" ADD CONSTRAINT "bot_share_items_shareLinkId_fkey" FOREIGN KEY ("shareLinkId") REFERENCES "bot_share_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bot_share_items" ADD CONSTRAINT "bot_share_items_sourceBotId_fkey" FOREIGN KEY ("sourceBotId") REFERENCES "bots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bot_share_claims" ADD CONSTRAINT "bot_share_claims_shareLinkId_fkey" FOREIGN KEY ("shareLinkId") REFERENCES "bot_share_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bot_share_claims" ADD CONSTRAINT "bot_share_claims_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bot_share_claims" ADD CONSTRAINT "bot_share_claims_recipientSpaceId_fkey" FOREIGN KEY ("recipientSpaceId") REFERENCES "spaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A share link and its snapshotted bot items belong to the owner in one Space; recipient
-- lookup by token hash and atomic slot claim run in named system contexts.
ALTER TABLE "bot_share_links" ENABLE ROW LEVEL SECURITY;
CREATE POLICY bot_share_links_tenant ON "bot_share_links"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), '')
     AND "ownerUserId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY bot_share_links_system ON "bot_share_links"
  USING ((SELECT app_rls_bypass()));

ALTER TABLE "bot_share_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY bot_share_items_tenant ON "bot_share_items"
  USING (EXISTS (
    SELECT 1 FROM "bot_share_links" l
    WHERE l."id" = "bot_share_items"."shareLinkId"
      AND l."spaceId" = NULLIF(current_setting('app.space_id', true), '')
      AND l."ownerUserId" = NULLIF(current_setting('app.user_id', true), '')
  ));
CREATE POLICY bot_share_items_system ON "bot_share_items"
  USING ((SELECT app_rls_bypass()));

ALTER TABLE "bot_share_claims" ENABLE ROW LEVEL SECURITY;
CREATE POLICY bot_share_claims_tenant ON "bot_share_claims"
  USING ("recipientUserId" = NULLIF(current_setting('app.user_id', true), '')
     OR EXISTS (
       SELECT 1 FROM "bot_share_links" l
       WHERE l."id" = "bot_share_claims"."shareLinkId"
         AND l."spaceId" = NULLIF(current_setting('app.space_id', true), '')
         AND l."ownerUserId" = NULLIF(current_setting('app.user_id', true), '')
     ));
CREATE POLICY bot_share_claims_system ON "bot_share_claims"
  USING ((SELECT app_rls_bypass()));
