CREATE TABLE phone_delivery_credentials (
  id text PRIMARY KEY,
  "pairCipher" text,
  "expiresAt" timestamp(3)
);
ALTER TABLE phone_delivery_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY phone_delivery_credentials_system ON phone_delivery_credentials USING ((SELECT app_rls_bypass()));
