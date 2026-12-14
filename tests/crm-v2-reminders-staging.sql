-- Run the entire transaction on HR.sys Security Staging. No logins or actual alerts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $fixture$
DECLARE label text; person uuid; idx int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email='test.manager@hrsys-staging.invalid')
    OR NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations
                   WHERE version='20261117100000' AND name='crm_simplified_workflow')
    OR EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261117110000')
    OR (SELECT last_value FROM public.profiles_emp_index_seq)<10000
  THEN RAISE EXCEPTION 'Security Staging required'; END IF;
  FOREACH label IN ARRAY ARRAY['owner','other'] LOOP
    person:=gen_random_uuid();
    PERFORM set_config('crm_test.'||label,person::text,true);
    SELECT n INTO STRICT idx FROM generate_series(9000,9999) n
      WHERE NOT EXISTS (SELECT 1 FROM public.profiles WHERE emp_index=n) ORDER BY n LIMIT 1;
    INSERT INTO auth.users(id,email) VALUES(person,'crm-v2-reminder-'||label||'@hrsys-staging.invalid');
    INSERT INTO public.profiles(id,full_name,role,is_active,task_email_notifications,emp_index)
    VALUES(person,'Synthetic CRM reminder '||label,'EMPLOYEE',true,false,idx);
  END LOOP;
END $fixture$;
SET LOCAL ROLE authenticated;
DO $check$
DECLARE actor uuid:=current_setting('crm_test.owner')::uuid;
  other_user uuid:=current_setting('crm_test.other')::uuid;
  test_id uuid:=gen_random_uuid();
  ref text:='CRM V2 · '||gen_random_uuid();
BEGIN
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  INSERT INTO public.reminders(id,user_id,title,description,due_date,status,recurrence_type,recurrence_interval)
  VALUES(test_id,actor,'CRM · Call',ref,now()+interval '1 day','pending','NONE',1);
  IF NOT EXISTS (SELECT 1 FROM public.reminders WHERE user_id=actor AND description=ref AND id=test_id AND status='pending')
  THEN RAISE EXCEPTION 'Cannot confirm own reminder'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_user::text,true);
  IF EXISTS (SELECT 1 FROM public.reminders WHERE id=test_id)
  THEN RAISE EXCEPTION 'Reminder not private'; END IF;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  UPDATE public.reminders SET status='completed' WHERE id=test_id;
  IF NOT EXISTS (SELECT 1 FROM public.reminders WHERE user_id=actor AND description=ref AND id=test_id AND status='completed')
  THEN RAISE EXCEPTION 'Cannot confirm completion'; END IF;
END $check$;
RESET ROLE;
SELECT count(*) AS completed_private_reminders FROM public.reminders
WHERE user_id=current_setting('crm_test.owner')::uuid AND status='completed';
ROLLBACK;
