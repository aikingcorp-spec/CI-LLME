ALTER TABLE "deployment_settings" ADD COLUMN "computerModeNoticeOwnerId" TEXT;

-- Capture upgrade eligibility once, before new installs can run a host computer.
UPDATE "deployment_settings"
SET "computerModeNoticeOwnerId" = owner.id
FROM (SELECT id FROM "user" WHERE "emailVerified" ORDER BY "createdAt", id LIMIT 1) owner
WHERE "deployment_settings".id = 'default' AND "computerHost" = 'this-mac'
  AND EXISTS (SELECT 1 FROM "computer_runs" WHERE kind = 'desktop' AND "userId" = owner.id);
