begin;
set local lock_timeout='2s';
set local statement_timeout='20s';

-- Do not create tm2_web.detail rows for older tasks. Those rows confer V2
-- scheduling, assignment and attachment behavior unrelated to checklists.
create table tm2_web.legacy_checklist(
 task_id uuid primary key references public.tasks(id) on delete cascade,
 items jsonb not null check(jsonb_typeof(items)='array' and jsonb_array_length(items)<=30)
);
alter table tm2_web.legacy_checklist enable row level security;
revoke all on tm2_web.legacy_checklist from public,anon,authenticated,service_role;

-- Extend only the filtered page projection. Abort on an unexpected definition.
do $page$
declare
 src text:=pg_get_functiondef('tm2_web.page(uuid,uuid,integer)'::regprocedure);
 anchor text:='d.progress,d.checklist,d.cover';
begin
 if array_length(string_to_array(src,anchor),1)<>2 or
    position('public.can_access_task(t.id,a)' in src)=0 then raise exception 'Unexpected task page'; end if;
 execute replace(src,anchor,$projection$d.progress,
  case when d.id is null then coalesce((select c.items from tm2_web.legacy_checklist c where c.task_id=t.id),'[]'::jsonb)
  else d.checklist end as checklist,d.cover$projection$);
end $page$;

create function public.tm2_edit_legacy_task(p_task_id uuid,p_version timestamptz,p_checklist jsonb,p_patch jsonb)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); stamp timestamptz; result jsonb;
begin
 perform tm2_web.v2('v2','{"op":"me"}');
 if tm2_web.access(actor,'task_edit') is not true or exists(select from tm2_web.gate where staging)
 then raise insufficient_privilege; end if;
 select updated_at into stamp from public.tasks t where t.id=p_task_id and t.archived_at is null
  and public.can_access_task(t.id,actor) and public.can_manage_task(t.id,actor)
  and not exists(select from tm2_web.detail d where d.id=t.id) for update;
 if not found then raise insufficient_privilege; end if;
 if stamp is distinct from p_version then raise sqlstate 'PT409'; end if;
 if jsonb_typeof(p_checklist) is distinct from 'array' or octet_length(p_checklist::text)>65536
  or jsonb_array_length(p_checklist)>30 or exists(
    select from jsonb_array_elements(p_checklist) e where jsonb_typeof(e->'text') is distinct from 'string'
     or jsonb_typeof(e->'done') is distinct from 'boolean' or e - 'text' - 'done'<>'{}'::jsonb
     or length(e->>'text')>700 or (e->>'text')!~'[^[:space:]]')
  or jsonb_typeof(p_patch) is distinct from 'object'
  or p_patch-array['title','title_i18n','description','priority','start_date','due_date','estimated_time','visibility',
   'watchers','project_id','visible_to','task_list_id','department','supervisor_id','sub_type','marketing_department',
   'content_type','source_link','delivery_status','content_links','submission_links','upload_link','file_links']<>'{}'::jsonb
 then raise invalid_parameter_value; end if;
 if p_patch<>'{}'::jsonb then
  result:=public.update_task_secure(p_task_id,p_patch);
  if (result->>'id')::uuid is distinct from p_task_id then raise exception 'Task edit was not applied'; end if;
 end if;
 update public.tasks set updated_at=clock_timestamp() where id=p_task_id and updated_at is not distinct from stamp;
 if not exists(select from public.tasks where id=p_task_id and updated_at is distinct from stamp)
 then raise sqlstate 'PT409'; end if;
 insert into tm2_web.legacy_checklist(task_id,items) values(p_task_id,p_checklist)
 on conflict(task_id) do update set items=excluded.items;
 return true;
end $$;
revoke all on function public.tm2_edit_legacy_task(uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tm2_edit_legacy_task(uuid,timestamptz,jsonb,jsonb) to authenticated;
commit;
