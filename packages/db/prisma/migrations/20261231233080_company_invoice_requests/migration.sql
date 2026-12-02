CREATE TABLE company_invoice_requests (
  "orderId" TEXT PRIMARY KEY REFERENCES billing_orders(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "companyName" TEXT NOT NULL,
  "taxId" TEXT NOT NULL,
  address TEXT NOT NULL,
  email TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3)
);
ALTER TABLE company_invoice_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_invoice_requests_system ON company_invoice_requests USING ((SELECT app_rls_bypass()));
