-- Read-only postconditions for the already-upgraded Staging snapshot.
-- Check M6's qualification and attachment changes before M7's approval checks.
DO $verify$
DECLARE
  decide_oid oid := 'public.decide_deal_approval(uuid,text,text)'::regprocedure;
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('public.change_crm_deal_stage(uuid,text)','a8264b38b7d76ee225803775fa6e4d32'),
      ('public.enforce_mq20_task_service_boundaries()','6eeff07ec9f9d30d63e06c341bc0700f'),
      ('public.can_manage_task_attachments(uuid,uuid)','1a9d5dd09b536d631f8fe10bf18353a6'),
      ('public.can_read_task_attachment_file(text,uuid)','12f596bf0d16fc7eb9c65317f0806afb')
    ) AS required(signature,fingerprint)
    LEFT JOIN pg_proc p ON p.oid=to_regprocedure(required.signature)
    WHERE p.oid IS NULL OR md5(replace(replace(pg_get_functiondef(p.oid), E'\r\n', E'\n'), E'\r', E'\n'))<>required.fingerprint
      OR p.proowner<>'postgres'::regrole OR NOT p.prosecdef
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']::text[]
  ) OR NOT has_function_privilege('authenticated','public.change_crm_deal_stage(uuid,text)','execute')
    OR has_function_privilege('anon','public.change_crm_deal_stage(uuid,text)','execute')
  THEN RAISE EXCEPTION 'Staging M6 postconditions failed'; END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('public.start_deal_approval(uuid,uuid,uuid,uuid)','6ad663afc289e5e28d04e15581160f05',true),
      ('public.decide_deal_approval(uuid,text,text)','497827d94d1debbad4d20fac851e782d',true),
      ('public.crm_current_user_is_approval_assignee(uuid)','5a0038c6809bb93fcaa0989c02e30fa2',false),
      ('public.list_my_pending_crm_approval_context()','966d8606e8be30a7b9429dd291e448d7',true),
      ('public.list_my_pending_crm_approval_documents()','df69bad234c8e1a4f96b0921569dd379',true),
      ('public.get_my_pending_crm_approval_document(uuid,text)','a4827f5e03ce30ba48276ff6ef6005ad',true)
    ) AS required(signature,fingerprint,service_execute)
    LEFT JOIN pg_proc p ON p.oid=to_regprocedure(required.signature)
    WHERE p.oid IS NULL OR md5(pg_get_functiondef(p.oid))<>required.fingerprint
      OR p.proowner<>'postgres'::regrole OR NOT p.prosecdef
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']::text[]
      OR has_function_privilege('anon',p.oid,'execute')
      OR NOT has_function_privilege('authenticated',p.oid,'execute')
      OR has_function_privilege('service_role',p.oid,'execute') IS DISTINCT FROM required.service_execute
  ) THEN RAISE EXCEPTION 'Approval function postcondition failed (decision %, list %, document %)',md5(pg_get_functiondef(decide_oid)),md5(pg_get_functiondef('public.list_my_pending_crm_approval_documents()'::regprocedure)),md5(pg_get_functiondef('public.get_my_pending_crm_approval_document(uuid,text)'::regprocedure)); END IF;
  -- Pin the caller-bound helpers and generated Design creator after the
  -- replacements; abort the entire migration if a postcondition differs.
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('public.create_crm_design_task_for_deal(uuid)','de121607ac05add508f99f071f22c01e',false,true),
      ('public.can_read_crm_deal_file(text,uuid)','59a03bfe102fa169718a67d5d9072b76',true,true),
      ('public.decide_crm_design_task_approval(uuid,text,text)','8b08289b008d1305180e30ce8de2af37',true,true),
      ('public.crm_current_user_can_read_project_shared_attachment(uuid)','86e1a9ea6b2dda7d2f5b4b3950a4692f',true,false)
    ) AS required(signature,fingerprint,auth_execute,service_execute)
    LEFT JOIN pg_proc p ON p.oid=to_regprocedure(required.signature)
    WHERE p.oid IS NULL OR md5(pg_get_functiondef(p.oid))<>required.fingerprint
      OR p.proowner<>'postgres'::regrole OR NOT p.prosecdef
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']::text[]
      OR has_function_privilege('anon',p.oid,'execute')
      OR has_function_privilege('authenticated',p.oid,'execute') IS DISTINCT FROM required.auth_execute
      OR has_function_privilege('service_role',p.oid,'execute') IS DISTINCT FROM required.service_execute
  ) THEN RAISE EXCEPTION 'Design or attachment helper postcondition failed'; END IF;
END;
$verify$;
