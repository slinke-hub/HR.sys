-- A validated order can close Discussion directly. Preserve the explicit
-- document submission workflow, existing project edits and all permissions.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';
do $repair$
declare f record; body text; ddl text; prior_acl aclitem[];
begin
 for f in select * from (values
  ('public.create_project_from_won_deal_v2(uuid,jsonb)'::regprocedure,'ef14ab7338a7d04b66273842dd29d5de',
   $old$    IF v_deal.proposal_sent_at IS NULL
       OR (v_deal.stage NOT IN ('PITCH', 'PROPOSAL', 'NEGOTIATION')
           AND NOT (v_deal.stage = 'WON' AND EXISTS (
               SELECT 1 FROM public.projects WHERE deal_id = p_deal_id
           ))) THEN
        RAISE EXCEPTION 'Submit the Presentation before opening a project' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id = p_deal_id AND category = 'QUOTATION' AND is_archived = false
           AND NULLIF(BTRIM(file_url), '') IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Upload a quote document first' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id = p_deal_id AND category = 'PROPOSAL' AND is_archived = false
           AND NULLIF(BTRIM(file_url), '') IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Upload a proposal document first' USING ERRCODE = '23514';
    END IF;$old$,
   $new$    IF v_deal.stage NOT IN ('DISCUSSION', 'NEGOTIATION')
       AND NOT (v_deal.stage = 'WON' AND EXISTS (
           SELECT 1 FROM public.projects WHERE deal_id = p_deal_id
       )) THEN
        RAISE EXCEPTION 'Move the deal to Discussion before opening a project' USING ERRCODE = '23514';
    END IF;$new$),
  ('public.enforce_deal_workflow_transition()'::regprocedure,'bf8fcfc29100bf85d9eecaa8406080cb',
   $old$IF OLD.stage = 'NEGOTIATION' AND NEW.stage = 'WON'$old$,
   $new$IF OLD.stage IN ('DISCUSSION', 'NEGOTIATION') AND NEW.stage = 'WON'$new$)
 ) as patches(fn,baseline,old_text,new_text) loop
  f.old_text:=replace(f.old_text,chr(13),'');
  f.new_text:=replace(f.new_text,chr(13),'');
  select replace(prosrc,chr(13),''),proacl,replace(pg_get_functiondef(oid),chr(13),'') into strict body,prior_acl,ddl from pg_proc where oid=f.fn and prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=public, pg_temp'];
  if position(f.new_text in body)>0 and md5(replace(body,f.new_text,f.old_text))=f.baseline then continue;end if;
  if md5(body)<>f.baseline or array_length(string_to_array(body,f.old_text),1)<>2 then raise exception 'Unexpected CRM definition %',f.fn;end if;
  execute replace(ddl,f.old_text,f.new_text);
  if not exists(select 1 from pg_proc where oid=f.fn and prosrc=replace(body,f.old_text,f.new_text) and proacl is not distinct from prior_acl and prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=public, pg_temp']) then raise exception 'CRM verification failed %',f.fn;end if;
 end loop;
end $repair$;
commit;
