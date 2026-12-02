-- Simulated orders have no bank instructions and cannot be matched by payment webhooks.
CREATE TABLE demo_launch_orders (
 sequence bigserial UNIQUE NOT NULL, code text PRIMARY KEY, "organizationId" text NOT NULL REFERENCES organization(id) ON DELETE CASCADE ON UPDATE CASCADE,
 campaign text NOT NULL, plan text NOT NULL, interval text NOT NULL, previous text NOT NULL,
 "originalVnd" integer NOT NULL, "discountVnd" integer NOT NULL, "creditVnd" integer NOT NULL,
 "totalVnd" integer NOT NULL, "renewalVnd" integer NOT NULL, gifts text[] NOT NULL,
 "expiresAt" timestamp(3) NOT NULL, "paidAt" timestamp(3), "startsAt" timestamp(3), "endsAt" timestamp(3),
 "protectedUntil" timestamp(3), superseded boolean NOT NULL DEFAULT false
);
CREATE INDEX demo_launch_org_paid ON demo_launch_orders ("organizationId","paidAt");
ALTER TABLE demo_launch_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY demo_launch_system ON demo_launch_orders USING ((SELECT app_rls_bypass()));
