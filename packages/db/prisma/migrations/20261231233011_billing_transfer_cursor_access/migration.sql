ALTER TABLE "billing_transfer_cursors" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "billing_transfer_cursors_system"
    ON "billing_transfer_cursors" USING ((SELECT app_rls_bypass()));
