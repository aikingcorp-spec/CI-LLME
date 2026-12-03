-- Fresh installations initialize the queue after migrations and have no paid periods.
DO $$ BEGIN
  IF to_regnamespace('graphile_worker') IS NULL THEN RETURN; END IF;
  PERFORM graphile_worker.add_job(
    'email.plan_expiry',
    json_build_object('kind', 'plan-expiry', 'organizationId', o."organizationId", 'orderId', o.id, 'day', d),
    run_at => GREATEST(now() + interval '1 minute', (o."periodEndsAt" AT TIME ZONE 'UTC') + d * interval '1 day'),
    job_key => 'email.lifecycle:plan-expiry:' || o.id || ':' || d,
    job_key_mode => 'unsafe_dedupe')
  FROM billing_orders o JOIN billing_accounts a USING ("organizationId")
  CROSS JOIN unnest(ARRAY[-7,-3,-1,0,7,21,29]) d
  WHERE a.prepaid AND a."currentPeriodEndsAt" = o."periodEndsAt"
    AND o.status = 'paid' AND o."supersededAt" IS NULL
    AND (o."periodEndsAt" AT TIME ZONE 'UTC') + (d+1) * interval '1 day' > now();

  PERFORM graphile_worker.add_job(
    'computer.sleep', json_build_object('computerId', c.id, 'allowanceDeadline', true),
    run_at => now() + interval '1 minute', job_key => 'computer.allowance-start:' || c.id)
  FROM computers c JOIN spaces s ON s.id = c."spaceId"
  JOIN billing_accounts a USING ("organizationId")
  WHERE a.prepaid AND c.state = 'running';
END $$;
