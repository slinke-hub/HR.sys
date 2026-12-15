-- Removing active uploads and moving back must succeed or roll back together.
-- Older clients may still move file-free deals. They cannot silently remove files.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';

do $guard$
declare
  fn regprocedure := 'public.enforce_deal_workflow_transition()'::regprocedure;
  baseline constant text := '707d735eba94f613dfb7c91cd3fa2e1b';
  marker constant text := $old$IF (OLD.stage = 'LEAD' AND NEW.stage = 'QUALIFICATION')$old$;
  replacement text := replace($new$IF (OLD.stage IN ('QUALIFICATION','CONTACT','CONTACTED') AND NEW.stage = 'LEAD')
     OR (OLD.stage IN ('DISCUSSION','NEGOTIATION','PITCH','PROPOSAL','PRESENTATION') AND NEW.stage = 'QUALIFICATION') THEN
    IF EXISTS (SELECT 1 FROM public.crm_deal_attachments WHERE deal_id = OLD.id AND NOT is_archived) THEN
      RAISE EXCEPTION 'Confirm file removal before moving back' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  $new$,chr(13),'') || marker;
  body text;
  ddl text;
  prior_acl aclitem[];
begin
  select replace(prosrc,chr(13),''),replace(pg_get_functiondef(oid),chr(13),''),proacl
    into strict body,ddl,prior_acl from pg_proc where oid=fn and prosecdef
    and proowner='postgres'::regrole and proconfig=array['search_path=public, pg_temp'];
  if position(replacement in body)>0 and md5(replace(body,replacement,marker))=baseline then return; end if;
  if md5(body)<>baseline or array_length(string_to_array(body,marker),1)<>2 then
    raise exception 'Unexpected CRM transition definition';
  end if;
  execute replace(ddl,marker,replacement);
  if not exists(select 1 from pg_proc where oid=fn and prosrc=replace(body,marker,replacement)
      and proacl is not distinct from prior_acl and prosecdef and proowner='postgres'::regrole
      and proconfig=array['search_path=public, pg_temp']) then raise exception 'CRM guard verification failed'; end if;
end $guard$;

create or replace function public.move_crm_deal_back(
  p_deal_id uuid, p_expected_stage text, p_expected_file_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $body$
declare
  actor uuid := auth.uid();
  d public.crm_deals%rowtype;
  target text;
  active_files uuid[];
  removed integer;
  caller_is_admin boolean;
  actor_role text;
  dept uuid;
begin
  select regexp_replace(upper(trim(coalesce(role,''))),'[ _-]+',' ','g'),department_id
    into actor_role,dept from public.profiles where id=actor and is_active is true;
  if actor is null or not found or public.can_access_crm(actor) is not true then
    raise exception 'CRM access denied' using errcode='42501';
  end if;

  caller_is_admin := actor_role in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR');
  -- Match the web permission check. A role rule takes precedence over the department fallback.
  if not caller_is_admin and (
      exists (select 1 from public.user_permissions where user_id=actor
        and (disabled_features ? 'crm_stage_change' or disabled_pages ? 'crm'))
      or coalesce((select disabled_features ? 'crm_stage_change' or disabled_pages ? 'crm'
        from public.role_permissions
        where regexp_replace(upper(trim(role)),'[ _-]+',' ','g')=actor_role or role='DEPT_'||dept::text
        order by (role='DEPT_'||dept::text) asc limit 1),false)
  ) then raise exception 'CRM access denied' using errcode='42501'; end if;

  select * into d from public.crm_deals where id=p_deal_id for update;
  if not found or not (caller_is_admin or actor is not distinct from d.created_by
      or actor is not distinct from d.assigned_to or coalesce(actor=any(d.assignee_ids),false)) then
    raise exception 'Deal assignment required' using errcode='42501';
  end if;
  target := case
    when d.stage in ('QUALIFICATION','CONTACT','CONTACTED') then 'LEAD'
    when d.stage in ('DISCUSSION','NEGOTIATION','PITCH','PROPOSAL','PRESENTATION') then 'QUALIFICATION'
  end;
  if target is null or p_expected_stage is distinct from d.stage then
    raise exception 'Invalid CRM stage transition' using errcode='23514';
  end if;

  select array(select id from public.crm_deal_attachments
    where deal_id=d.id and not is_archived order by id for update) into active_files;
  if p_expected_file_ids is null or active_files is distinct from
      array(select unnest(p_expected_file_ids) order by 1) then
    raise exception 'Deal files changed' using errcode='40001';
  end if;

  update public.crm_deal_attachments
     set is_archived=true, archived_by=actor, archived_at=now(), visible_to_project_assignee=false
   where deal_id=d.id and not is_archived and id=any(active_files);
  get diagnostics removed = row_count;
  if removed<>cardinality(active_files) then raise exception 'Deal files changed' using errcode='40001'; end if;

  -- Preserve real design tasks and historical approvals. Clear the file-only handoff.
  update public.crm_deals set stage=target, proposal_sent_at=null,
    workflow_status=case when design_task_id is null and workflow_status='DESIGN_IN_PROGRESS'
      then 'NOT_STARTED' else workflow_status end,
    approval_type=case when design_task_id is null and workflow_status='DESIGN_IN_PROGRESS'
      then null else approval_type end
    where id=d.id;
  if not found then raise exception 'Invalid CRM stage transition' using errcode='23514'; end if;
  insert into public.crm_deal_activity(deal_id,action,from_status,to_status,actor_id,note)
    values(d.id,'STAGE_CHANGED',d.stage,target,actor,format('Moved back. Archived %s deal files.',removed));
  return jsonb_build_object('deal_id',d.id,'from_stage',d.stage,'to_stage',target,'removed_files',removed);
end $body$;
alter function public.move_crm_deal_back(uuid,text,uuid[]) owner to postgres;
revoke all on function public.move_crm_deal_back(uuid,text,uuid[]) from public,anon,service_role;
grant execute on function public.move_crm_deal_back(uuid,text,uuid[]) to authenticated;
commit;
