-- Read-only contract check. Only aggregate totals leave the transaction.
BEGIN READ ONLY;
SET LOCAL statement_timeout='12s';
DO $verify$
DECLARE
  viewer record;
  total int;
  checked int := 0;
  actual int;
  mismatches int;
BEGIN
  IF has_function_privilege('anon','public.list_crm_deals_secure()','execute')
     OR NOT has_function_privilege('authenticated','public.list_crm_deals_secure()','execute')
  THEN RAISE EXCEPTION 'Unexpected permissions on CRM list'; END IF;
  SELECT count(*) INTO total FROM public.crm_deals;
  FOR viewer IN SELECT id FROM public.profiles WHERE public.can_access_crm(id) LOOP
    PERFORM set_config('request.jwt.claim.sub',viewer.id::text,true);
    IF auth.uid() IS DISTINCT FROM viewer.id THEN RAISE EXCEPTION 'Test identity mismatch'; END IF;
    SELECT count(DISTINCT d.id),count(*) FILTER (WHERE
      d.id IS NULL OR NOT (item ? 'created_by_employee') OR
      item->'created_by_employee' IS DISTINCT FROM CASE WHEN p.id IS NULL THEN 'null'::jsonb ELSE
        jsonb_build_object('full_name',p.full_name,'display_name_ar',p.display_name_ar) END OR
      item->'amount' IS DISTINCT FROM CASE WHEN public.can_view_business_financials(viewer.id)
        THEN coalesce(to_jsonb(d.amount),'null'::jsonb) ELSE 'null'::jsonb END
    ) INTO actual,mismatches
    FROM public.list_crm_deals_secure() item
    LEFT JOIN public.crm_deals d ON d.id=(item->>'id')::uuid
    LEFT JOIN public.profiles p ON p.id=d.created_by;
    IF actual<>total OR mismatches<>0 THEN RAISE EXCEPTION 'Deal list mismatch'; END IF;
    checked:=checked+1;
  END LOOP;
  IF checked=0 OR total=0 THEN RAISE EXCEPTION 'No CRM coverage'; END IF;
  PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  IF EXISTS(SELECT FROM public.list_crm_deals_secure()) THEN RAISE EXCEPTION 'Unexpected access'; END IF;
  PERFORM set_config('crm.verified_viewers',checked::text,true);
END $verify$;
SELECT current_setting('crm.verified_viewers') AS viewers, count(*) AS deals,
  count(NULLIF(btrim(p.full_name),'')) AS named, count(*) FILTER(WHERE p.is_active=false) AS inactive_creators
FROM public.crm_deals d LEFT JOIN public.profiles p ON p.id=d.created_by;
ROLLBACK;
