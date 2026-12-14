begin;
set local lock_timeout='3s';
set local statement_timeout='20s';
do $repair$
declare f record; body text; ddl text; prior_acl aclitem[];
begin
 for f in select * from (values
  ('public.create_crm_contact_discussion_task(uuid)'::regprocedure,'3e77431be665f9ea0e155eba22d27d8b',
   $old$'assignee_ids', to_jsonb(v_assignees),$old$,
   $new$'assignee_ids', to_jsonb(v_assignees),
        'supervisor_id', (select d.head_id from public.profiles p join public.departments d on d.id=p.department_id where p.id=auth.uid()),$new$),
  ('public.enforce_deal_workflow_transition()'::regprocedure,'8d304e40945caa3040cbe58de3e40425',
   $old$IF OLD.stage = 'NEGOTIATION' AND NEW.stage = 'LOST' THEN RETURN NEW; END IF;$old$,
   $new$IF OLD.stage IN ('LEAD','QUALIFICATION','DISCUSSION','PITCH','PROPOSAL','NEGOTIATION') AND NEW.stage = 'LOST' THEN RETURN NEW; END IF;$new$)
 ) as patches(fn,baseline,old_text,new_text) loop
  select replace(prosrc,chr(13),''),proacl,replace(pg_get_functiondef(oid),chr(13),'') into strict body,prior_acl,ddl from pg_proc where oid=f.fn and prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=public, pg_temp'];
  if position(f.new_text in body)>0 and md5(replace(body,f.new_text,f.old_text))=f.baseline then continue;end if;
  if md5(body)<>f.baseline or array_length(string_to_array(body,f.old_text),1)<>2 then raise exception 'Unexpected CRM definition %',f.fn;end if;
  execute replace(ddl,f.old_text,f.new_text);
  if not exists(select 1 from pg_proc where oid=f.fn and prosrc=replace(body,f.old_text,f.new_text) and proacl is not distinct from prior_acl and prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=public, pg_temp']) then raise exception 'CRM verification failed %',f.fn;end if;
 end loop;
end $repair$;
commit;
