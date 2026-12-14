-- Run the entire script in the Security Staging SQL editor only.
-- Temporary identities have no passwords or sessions. No Storage objects are written.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
DO $fixture$
DECLARE
  idx int;
  person uuid;
  sales_department uuid := gen_random_uuid();
  label text;
  sample uuid;
BEGIN
  -- The browser upload check may have left one inactive synthetic seller and its sample.
  SELECT p.id INTO sample FROM public.profiles p JOIN auth.users u USING(id)
    WHERE u.email='crm-v2-web-1214@hrsys-staging.invalid' AND p.full_name='CRM V2 Synthetic Seller'
      AND p.is_active=false AND public.can_access_crm(p.id) IS FALSE;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'test.manager@hrsys-staging.invalid')
     OR NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations
                    WHERE version='20261117100000' AND name='crm_simplified_workflow')
     OR EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261117110000')
     OR EXISTS (SELECT 1 FROM public.crm_deals WHERE sample IS NULL OR assigned_to IS DISTINCT FROM sample
                OR title IS DISTINCT FROM 'Synthetic document check')
     OR EXISTS (SELECT 1 FROM public.crm_clients WHERE sample IS NULL OR created_by IS DISTINCT FROM sample
                OR name IS DISTINCT FROM 'CRM V2 Training')
     OR (SELECT last_value FROM public.profiles_emp_index_seq) < 10000
  THEN RAISE EXCEPTION 'Requires synthetic CRM data only on Security Staging'; END IF;

  INSERT INTO public.departments(id,name) VALUES(sales_department,'CRM V2 Synthetic Sales');
  FOREACH label IN ARRAY ARRAY['seller','restricted','admin'] LOOP
    person := gen_random_uuid();
    PERFORM set_config('crm_test.' || label,person::text,true);
    SELECT n INTO STRICT idx FROM generate_series(9000,9999) n
      WHERE NOT EXISTS (SELECT 1 FROM public.profiles WHERE emp_index=n) ORDER BY n LIMIT 1;
    INSERT INTO auth.users(id,email) VALUES(person,'crm-v2-' || label || '@hrsys-staging.invalid');
    INSERT INTO public.profiles(id,full_name,department_id,role,is_active,task_email_notifications,emp_index)
    VALUES(person,'Synthetic CRM ' || label,CASE WHEN label='seller' THEN sales_department END,
      CASE WHEN label='admin' THEN 'ADMIN' ELSE 'EMPLOYEE' END,true,false,idx);
  END LOOP;
END $fixture$;

SET LOCAL ROLE authenticated;
DO $workflows$
DECLARE
  seller uuid := current_setting('crm_test.seller')::uuid;
  restricted uuid := current_setting('crm_test.restricted')::uuid;
  admin_id uuid := current_setting('crm_test.admin')::uuid;
  client uuid;
  won uuid;
  lost uuid;
  deal uuid;
  project uuid;
  panel jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub',seller::text,true);
  IF auth.uid() IS DISTINCT FROM seller OR public.can_access_crm(seller) IS NOT TRUE THEN
    RAISE EXCEPTION 'Sales identity missing';
  END IF;
  client := (public.create_crm_client_secure(jsonb_build_object(
    'name','Synthetic CRM V2','assigned_to',seller))->>'id')::uuid;
  FOR i IN 1..2 LOOP
    deal := (public.create_crm_deal_secure(jsonb_build_object('title','CRM V2 test '||i,
      'client_id',client,'first_contact_date',current_date,'contact_method','PHONE',
      'assigned_to',seller,'assignee_ids',jsonb_build_array(seller)))->>'id')::uuid;
    IF i=1 THEN won := deal; ELSE lost := deal; END IF;
    PERFORM public.change_crm_deal_stage(deal,'QUALIFICATION');
    PERFORM public.change_crm_deal_stage(deal,'DISCUSSION');
    PERFORM public.change_crm_deal_stage(deal,'QUALIFICATION');
    PERFORM public.change_crm_deal_stage(deal,'DISCUSSION');
    BEGIN
      PERFORM public.start_crm_quote_proposal_and_advance(deal);
      RAISE EXCEPTION 'Missing documents accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    IF NOT EXISTS (SELECT 1 FROM public.crm_deals WHERE id=deal AND stage='DISCUSSION') THEN
      RAISE EXCEPTION 'Rejected submission changed stage';
    END IF;
    PERFORM public.register_crm_deal_attachment_secure(deal,'QUOTATION','quote.pdf',
      'storage://crm-deal-files/'||deal||'/quote.pdf','Synthetic quote','application/pdf',512);
    PERFORM public.register_crm_deal_attachment_secure(deal,'PROPOSAL','proposal.jpg',
      'storage://crm-deal-files/'||deal||'/proposal.jpg','Synthetic proposal','image/jpeg',512);
    PERFORM public.start_crm_quote_proposal_and_advance(deal);
    IF NOT EXISTS (SELECT 1 FROM public.crm_deals WHERE id=deal AND stage='NEGOTIATION') THEN
      RAISE EXCEPTION 'Handoff failed';
    END IF;
  END LOOP;
  PERFORM public.add_crm_deal_comment_secure(won,'Synthetic team comment',NULL);
  PERFORM set_config('request.jwt.claim.sub',restricted::text,true);
  IF auth.uid() IS DISTINCT FROM restricted OR public.can_access_crm(restricted) IS NOT FALSE
     OR EXISTS (SELECT 1 FROM public.crm_deals WHERE id IN (won,lost)) THEN
    RAISE EXCEPTION 'Restricted user has deal visibility';
  END IF;
  BEGIN
    PERFORM public.get_crm_deal_collaboration_secure(won);
    RAISE EXCEPTION 'Restricted user read comments';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.mark_crm_deal_lost(lost,'Restricted action');
    RAISE EXCEPTION 'Restricted user changed a deal';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
  IF auth.uid() IS DISTINCT FROM admin_id OR public.can_access_crm(admin_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Administrator identity missing';
  END IF;
  BEGIN
    PERFORM public.set_crm_deal_watcher_secure(won,admin_id,true);
    RAISE EXCEPTION 'Non-manager admin managed watchers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',seller::text,true);
  PERFORM public.set_crm_deal_watcher_secure(won,admin_id,true);
  PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
  panel := public.get_crm_deal_collaboration_secure(won);
  IF jsonb_array_length(panel->'comments') IS DISTINCT FROM 1 OR
     jsonb_array_length(panel->'watchers') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Collaboration not visible';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',seller::text,true);
  PERFORM public.set_crm_deal_watcher_secure(won,admin_id,false);
  BEGIN
    PERFORM public.mark_crm_deal_lost(lost,'   ');
    RAISE EXCEPTION 'Blank loss accepted';
  EXCEPTION WHEN check_violation OR invalid_parameter_value THEN NULL; END;
  PERFORM public.mark_crm_deal_lost(lost,'Synthetic schedule change');
  IF NOT EXISTS (SELECT 1 FROM public.crm_deals WHERE id=lost AND stage='LOST' AND lost_reason='Synthetic schedule change') THEN
    RAISE EXCEPTION 'Loss not recorded';
  END IF;
  project := public.create_project_from_won_deal_v2(won,jsonb_build_object(
    'assigned_people',jsonb_build_array(seller),'event_date',current_date+10,'event_start_time','10:00','installation_type','INDOOR',
    'client',jsonb_build_object('name','Synthetic CRM V2'),'project_name','Synthetic order'));
  IF project IS NULL OR NOT EXISTS (SELECT 1 FROM public.crm_deals WHERE id=won AND stage='WON') THEN
    RAISE EXCEPTION 'Order not recorded';
  END IF;
END $workflows$;
RESET ROLE;
DO $check$
BEGIN
  IF EXISTS (SELECT 1 FROM public.tasks t JOIN public.crm_deals d ON d.id=t.crm_deal_id
             WHERE d.created_by=current_setting('crm_test.seller')::uuid AND t.crm_workflow_kind='QUOTE_PROPOSAL') THEN
    RAISE EXCEPTION 'Unexpected task created by document submission';
  END IF;
END $check$;
SELECT (SELECT count(*) FROM public.profiles WHERE id IN (current_setting('crm_test.seller')::uuid,
  current_setting('crm_test.admin')::uuid,current_setting('crm_test.restricted')::uuid)) AS test_users,
  count(*) FILTER (WHERE stage='WON') AS won, count(*) FILTER (WHERE stage='LOST') AS lost,
  (SELECT count(*) FROM public.crm_deal_attachments WHERE uploaded_by=current_setting('crm_test.seller')::uuid) AS file_records,
  (SELECT count(*) FROM public.tasks t JOIN public.crm_deals d ON d.id=t.crm_deal_id
   WHERE d.created_by=current_setting('crm_test.seller')::uuid) AS crm_tasks
FROM public.crm_deals WHERE created_by=current_setting('crm_test.seller')::uuid;
ROLLBACK;
