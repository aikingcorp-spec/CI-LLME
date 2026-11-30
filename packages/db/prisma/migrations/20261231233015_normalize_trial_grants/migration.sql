-- Match the account email canonicalization, including pasted invisible characters.
CREATE FUNCTION trial_email_key(address text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT lower(translate(normalize(btrim(address), NFC), U&'\200B\200C\200D\2060\FEFF', ''))
$$;
-- Preserve all historical phone grants, even when two belonged to the same canonical email.
WITH ranked AS (
  SELECT "phoneNumber", trial_email_key("normalizedEmail") AS email,
    row_number() OVER (PARTITION BY trial_email_key("normalizedEmail")
      ORDER BY ("normalizedEmail" = trial_email_key("normalizedEmail")) DESC, "grantedAt", "phoneNumber") AS n
  FROM phone_trial_grants WHERE "normalizedEmail" IS NOT NULL
)
UPDATE phone_trial_grants g SET "normalizedEmail" = CASE WHEN ranked.n = 1 THEN ranked.email END
FROM ranked WHERE ranked."phoneNumber" = g."phoneNumber";

-- The previous release only supplies the user id during a rolling deployment.
CREATE FUNCTION record_trial_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT trial_email_key(email) INTO NEW."normalizedEmail" FROM "user" WHERE id = NEW."userId";
  RETURN NEW;
END $$;
CREATE TRIGGER phone_trial_grant_email BEFORE INSERT ON phone_trial_grants
FOR EACH ROW EXECUTE FUNCTION record_trial_email();
