BEGIN;
ALTER TABLE computers ADD COLUMN "homeArchiveBytes" bigint NOT NULL DEFAULT 0;
ALTER TABLE computer_home_versions ADD COLUMN "archiveBytes" bigint NOT NULL DEFAULT 0;
ALTER TABLE deployment_settings ADD COLUMN "storageLimits" jsonb NOT NULL DEFAULT '{}';

CREATE TABLE organization_storage (
  "organizationId" text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  "usedBytes" bigint NOT NULL DEFAULT 0,
  "computerBytes" bigint NOT NULL DEFAULT 0
);
CREATE TABLE storage_warnings (
  id text PRIMARY KEY,
  "organizationId" text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  "alertSent" boolean NOT NULL DEFAULT false,
  "emailSent" boolean NOT NULL DEFAULT false
);
INSERT INTO organization_storage SELECT s."organizationId", sum(a.size)
  FROM artifacts a JOIN spaces s ON s.id = a."spaceId" GROUP BY s."organizationId";

CREATE FUNCTION organization_storage_limit(org text) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT (d."storageLimits" ->> COALESCE(b."byokTier",'standard'))::bigint
  FROM billing_accounts b JOIN deployment_settings d ON d.id = 'default'
  WHERE b."organizationId" = org
$$;

CREATE FUNCTION account_stored_bytes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org text;
  delta bigint;
  computer_delta bigint := 0;
  total bigint;
  allowance bigint;
  notice text;
BEGIN
  IF TG_TABLE_NAME = 'spaces' THEN
    -- FK cascades run after the Space disappears, when children can no longer resolve their owner.
    org := OLD."organizationId";
    SELECT -COALESCE(sum("homeArchiveBytes"),0) INTO computer_delta FROM computers WHERE "spaceId" = OLD.id;
    SELECT computer_delta - COALESCE(sum(size),0) INTO delta FROM artifacts WHERE "spaceId" = OLD.id;
  ELSE
    SELECT "organizationId" INTO org FROM spaces WHERE id = COALESCE(NEW."spaceId", OLD."spaceId");
    IF TG_TABLE_NAME = 'artifacts' THEN
      delta := COALESCE(NEW.size,0)::bigint - COALESCE(OLD.size,0);
    ELSE
      delta := COALESCE(NEW."homeArchiveBytes",0) - COALESCE(OLD."homeArchiveBytes",0);
      computer_delta := delta;
    END IF;
  END IF;
  IF org IS NOT NULL AND delta <> 0 AND EXISTS (SELECT FROM organization WHERE id = org) THEN
    INSERT INTO organization_storage VALUES (org, delta, computer_delta)
      ON CONFLICT ("organizationId") DO UPDATE SET "usedBytes" = organization_storage."usedBytes" + EXCLUDED."usedBytes",
        "computerBytes" = organization_storage."computerBytes" + EXCLUDED."computerBytes"
      RETURNING "usedBytes" INTO total;
    IF delta > 0 THEN
      allowance := organization_storage_limit(org);
      IF total >= allowance * 4 / 5 AND total - delta < allowance * 4 / 5 THEN
        notice := gen_random_uuid()::text;
        INSERT INTO storage_warnings (id,"organizationId") VALUES (notice, org);
        PERFORM pg_notify('rakazo_events', json_build_object('topic','storage.warning','payload',notice)::text);
        IF to_regnamespace('graphile_worker') IS NOT NULL THEN
          PERFORM graphile_worker.add_job('storage.warning', json_build_object('id',notice),
             job_key => 'storage.warning:' || notice, run_at => now() + interval '2 minutes');
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN COALESCE(NEW,OLD);
END $$;

CREATE TRIGGER storage_artifact AFTER INSERT OR UPDATE OF size OR DELETE ON artifacts
  FOR EACH ROW EXECUTE FUNCTION account_stored_bytes();
CREATE TRIGGER storage_computer AFTER INSERT OR UPDATE OF "homeArchiveBytes", "homeStorageRevision" OR DELETE ON computers
  FOR EACH ROW EXECUTE FUNCTION account_stored_bytes();
CREATE TRIGGER storage_space BEFORE DELETE ON spaces FOR EACH ROW EXECUTE FUNCTION account_stored_bytes();

-- Clearing the stored revision (including from an older release) releases its bytes.
CREATE FUNCTION clear_archive_size() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."homeStorageRevision" IS NULL THEN NEW."homeArchiveBytes" := 0; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER clear_archive_size BEFORE UPDATE OF "homeStorageRevision" ON computers
  FOR EACH ROW EXECUTE FUNCTION clear_archive_size();
ALTER TABLE organization_storage ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_warnings ENABLE ROW LEVEL SECURITY;
CREATE POLICY storage_system ON organization_storage USING ((SELECT app_rls_bypass()));
CREATE POLICY storage_space_read ON organization_storage FOR SELECT USING (EXISTS (
  SELECT FROM spaces s WHERE s.id=current_setting('app.space_id', true) AND s."organizationId"=organization_storage."organizationId"
));
CREATE POLICY warning_system ON storage_warnings USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, DELETE, UPDATE ON organization_storage, storage_warnings TO rakazo_app;
REVOKE EXECUTE ON FUNCTION account_stored_bytes() FROM PUBLIC;
COMMIT;
