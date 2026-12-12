-- Keep the ID after disconnect so a missing pin cannot become a default.
ALTER TABLE "bots" ADD COLUMN "modelCredentialId" TEXT;
