ALTER TABLE "computers"
  ADD COLUMN "backupSkippedReason" TEXT,
  ADD COLUMN "backupSkippedLimit" BIGINT,
  ADD COLUMN "backupSkippedSize" BIGINT;
