ALTER TABLE phone_trial_grants ADD COLUMN "normalizedEmail" text;
WITH historical AS (
  SELECT DISTINCT ON (lower(trim(u.email))) g."phoneNumber", lower(trim(u.email)) AS email
  FROM phone_trial_grants g JOIN "user" u ON u.id = g."userId"
  ORDER BY lower(trim(u.email)), g."grantedAt", g."phoneNumber"
)
UPDATE phone_trial_grants g SET "normalizedEmail" = h.email
FROM historical h WHERE h."phoneNumber" = g."phoneNumber";
CREATE INDEX "phone_trial_grants_normalizedEmail_idx" ON phone_trial_grants ("normalizedEmail");

CREATE TABLE phone_code_limits (
  "phoneNumber" text PRIMARY KEY,
  "issuedAt" timestamp(3)[] NOT NULL DEFAULT '{}',
  "failedChecks" integer NOT NULL DEFAULT 0,
  "lockedUntil" timestamp(3)
);
INSERT INTO phone_code_limits ("phoneNumber","issuedAt")
SELECT "phoneNumber", array_agg("createdAt" ORDER BY "createdAt") FROM phone_verification_challenges
WHERE "createdAt" > CURRENT_TIMESTAMP - interval '1 hour' GROUP BY "phoneNumber";
ALTER TABLE phone_code_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY phone_code_limits_system ON phone_code_limits USING ((SELECT app_rls_bypass()));
