begin;
set local lock_timeout='2s';
set local statement_timeout='20s';

-- One absolute checkbox value, never a task patch or a replacement list.
create function public.tm2_set_checklist_item(p_task_id uuid,p_version timestamptz,p_index integer,p_done boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
 actor uuid:=auth.uid(); t public.tasks; entries jsonb; native boolean; stamp timestamptz;
begin
 perform tm2_web.v2('v2','{"op":"me"}');
 if p_index is null or p_index not between 0 and 29 or p_done is null then raise invalid_parameter_value; end if;
 select * into t from public.tasks where id=p_task_id and archived_at is null for update;
 if not found or public.can_access_task(p_task_id,actor) is not true then raise insufficient_privilege; end if;
 select d.checklist into entries from tm2_web.detail d where d.id=t.id;
 native:=found;
 if not native and exists(select from tm2_web.gate where staging) then raise insufficient_privilege; end if;
 -- Preserve existing native checklist managers. Watching, supervising or
 -- seeing a card alone does not grant an assignee's completion rights.
 if ((t.work_state='ACTIVE' and (actor=t.assignee_id or actor=any(t.assignee_ids)))
     or (native and tm2_web.access(actor,'task_edit') and
         (actor=t.created_by or public.can_assign_tasks_company_wide(actor)))) is not true
 then raise insufficient_privilege; end if;
 if p_version is distinct from t.updated_at then raise sqlstate 'PT409'; end if;
 if not native then
  select c.items into entries from tm2_web.legacy_checklist c where c.task_id=t.id;
 end if;
 if jsonb_typeof(entries->p_index->'done') is distinct from 'boolean' then raise invalid_parameter_value; end if;
 stamp:=t.updated_at;
 if (entries->p_index->>'done')::boolean is distinct from p_done then
  entries:=jsonb_set(entries,array[p_index::text,'done'],to_jsonb(p_done),false);
  if native then
   update tm2_web.detail set checklist=entries where id=t.id;
  else
   update tm2_web.legacy_checklist set items=entries where task_id=t.id;
  end if;
  if not found then raise sqlstate 'PT409'; end if;
  update public.tasks set updated_at=clock_timestamp() where id=t.id returning updated_at into stamp;
  if stamp is not distinct from t.updated_at then raise sqlstate 'PT409'; end if;
 end if;
 return jsonb_build_object('done',p_done,'updated_at',stamp);
end $$;
revoke all on function public.tm2_set_checklist_item(uuid,timestamptz,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.tm2_set_checklist_item(uuid,timestamptz,integer,boolean) to authenticated;
commit;
