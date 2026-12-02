CREATE TABLE catalog_content_gifts (
  "organizationId" text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  "packageRef" text NOT NULL,
  owns boolean NOT NULL,
  updates text NOT NULL CHECK (updates IN ('none','while-plan','forever','until')),
  "updatesUntil" timestamptz,
  CHECK ((updates = 'until') = ("updatesUntil" IS NOT NULL)),
  PRIMARY KEY ("organizationId","packageRef")
);
ALTER TABLE catalog_content_gifts ENABLE ROW LEVEL SECURITY;
CREATE POLICY catalog_gifts_system ON catalog_content_gifts USING ((SELECT app_rls_bypass()));
CREATE POLICY catalog_gifts_read ON catalog_content_gifts FOR SELECT USING (EXISTS (
  SELECT FROM spaces s WHERE s.id=current_setting('app.space_id', true) AND s."organizationId"=catalog_content_gifts."organizationId"
));
GRANT SELECT, INSERT, UPDATE, DELETE ON catalog_content_gifts TO rakazo_app;
