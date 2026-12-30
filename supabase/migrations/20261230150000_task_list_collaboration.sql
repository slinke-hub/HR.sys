begin;
set local lock_timeout='3s';
set local statement_timeout='25s';

-- Keep V1 as the system of record. Never turn a list role into a task
-- assignment, a watcher, a file permission or a general management grant.
create table tm2_web.list_member (
 list_id uuid references public.task_lists(id) on delete cascade,
 owner_id uuid not null references public.profiles(id),
 member_id uuid references public.profiles(id) on delete cascade,
 level text not null check(level in ('owner','viewer','contributor','editor')),
 primary key(list_id,member_id),
 check ((level='owner')=(owner_id=member_id))
);
alter table tm2_web.list_member enable row level security;
revoke all on tm2_web.list_member from public,anon,authenticated,service_role;

-- A V1 removal revokes the role even if that person is later re-added.
create function tm2_web.prune_list() returns trigger language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
begin
 delete from tm2_web.list_member where list_id=new.id and
 (owner_id<>new.owner_id or (member_id<>new.owner_id and not coalesce(member_id=any(new.shared_with),false)));
 return new;
end $$;
create trigger tm2_prune_list after update of owner_id,shared_with on public.task_lists
 for each row execute function tm2_web.prune_list();

create function tm2_web.list_level(lid uuid,a uuid) returns text language sql stable
set search_path=pg_catalog,pg_temp as $$
 select m.level from tm2_web.list_member m join public.task_lists l on l.id=m.list_id and l.owner_id=m.owner_id
 where lid=m.list_id and m.member_id=a and a=auth.uid()
 and (a=l.owner_id or a=any(l.shared_with)) and tm2_web.access(a,'tasks')
$$;
-- The original ownership trigger calls this helper on list inserts.
do $add$
declare src text:=pg_get_functiondef('public.can_add_task_to_list(uuid,uuid)'::regprocedure);
begin
 if (select md5(prosrc) from pg_proc where oid='public.can_add_task_to_list(uuid,uuid)'::regprocedure)<>'603f51da7ec5b72fd3222c580a0c3024'
 then raise exception 'Unexpected list creation policy'; end if;
 execute replace(src,'SELECT public.can_assign_tasks_company_wide(p_user_id)',
 'SELECT coalesce(tm2_web.list_level(p_list_id,p_user_id)=''editor'' and tm2_web.access(p_user_id,''task_create''),false) OR public.can_assign_tasks_company_wide(p_user_id)');
end $add$;

create function tm2_web.list_scope(a uuid) returns jsonb language sql stable
set search_path=pg_catalog,pg_temp as $$
 with lists as materialized (
 select l.*,tm2_web.list_level(l.id,a) as level
 from public.task_lists l where (public.can_view_task_list(l.id,a) or public.can_assign_tasks_company_wide(a)
 or public.is_mq07_design_list(l.id,a) or (public.is_marketing_task_manager(a) and public.is_marketing_managed_task_list(l.id))
 or public.can_view_task_list_via_employee_grant(l.id,a))
 and (not (select staging from tm2_web.gate) or exists(select from tm2_web.eligible() p where p.id=l.owner_id)))
 select jsonb_build_object('lists',coalesce((select jsonb_agg(jsonb_build_object(
 'id',l.id,'name',l.name,'own',l.owner_id=a,'department',l.department_id,'wide',l.visible_to_all,
 'level',l.level,'version',l.updated_at,'add',coalesce(public.can_add_task_to_list(l.id,a) or l.level='editor' or public.is_mq07_design_list(l.id,a),false),
 'members',case when l.owner_id=a then coalesce((select jsonb_object_agg(s.id,coalesce(m.level,'viewer'))
 from unnest(l.shared_with) s(id) left join tm2_web.list_member m on m.member_id=s.id and m.list_id=l.id
 where s.id is not null and s.id<>a),'{}'::jsonb) end) order by l.created_at,l.id) from lists l),'[]'::jsonb),
 'listCards',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'status',t.status,
 'priority',t.priority,'due_date',t.due_date,'task_list_id',l.id,'created_by',t.created_by,'assignee_id',t.assignee_id,'assignee_ids',t.assignee_ids))
 from lists l join public.tasks t on t.task_list_id=l.id
 where l.level='viewer' and t.archived_at is null and t.crm_workflow_kind is null and not public.can_access_task(t.id,a)
 and (not (select staging from tm2_web.gate) or exists(select from tm2_web.detail d where d.id=t.id))),'[]'::jsonb),
 'sharePeople',coalesce((select jsonb_agg(p.id) from tm2_web.eligible() p where p.id<>a and tm2_web.access(p.id,'tasks')),'[]'::jsonb))
$$;

create function tm2_web.check_watchers(a uuid, ids jsonb, previous uuid[] default '{}') returns uuid[]
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare chosen uuid[];
begin
 if jsonb_typeof(ids) is distinct from 'array' then raise invalid_parameter_value; end if;
 chosen=array(select distinct value::uuid from jsonb_array_elements_text(ids));
 if exists(select from unnest(chosen) w where not coalesce(w=any(previous),false)
 and not exists(select from tm2_web.eligible() p where p.id=w and p.id<>a and tm2_web.access(p.id,'tasks')))
 then raise insufficient_privilege; end if;
 return chosen;
end $$;

create function tm2_web.save_list(a uuid,b jsonb) returns uuid
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare lid uuid:=(b->>'id')::uuid; label text:=btrim(b->>'name'); l public.task_lists;
 members jsonb:=b->'members'; viewers uuid[];
begin
 if coalesce(length(label),0) not between 1 and 80 or jsonb_typeof(members) is distinct from 'object'
 then raise invalid_parameter_value; end if;
 if lid is not null then
   select * into l from public.task_lists where id=lid and owner_id=a for update;
   if not found then raise insufficient_privilege; end if;
   if l.updated_at is distinct from (b->>'version')::timestamptz then raise sqlstate 'PT409'; end if;
 end if;
 if exists(select from jsonb_each_text(members) r where r.value is null or r.value not in ('viewer','contributor','editor')
   or r.key::uuid=a or (not exists(select from tm2_web.eligible() p where p.id=r.key::uuid and tm2_web.access(p.id,'tasks'))
   and not (coalesce(r.key::uuid=any(l.shared_with),false) and r.value=coalesce((select level from tm2_web.list_member where list_id=lid and member_id=r.key::uuid),'viewer'))))
 then raise insufficient_privilege; end if;
 viewers=array(select k::uuid from jsonb_object_keys(members) k);
 if lid is null then
   insert into public.task_lists(name,owner_id,shared_with,department_id,visible_to_all,can_add_users,can_delete_users)
   values(label,a,viewers,null,false,'{}','{}') returning id into lid;
 else
   if l.visible_to_all and (b->>'private')::boolean is not true then raise insufficient_privilege; end if;
   update public.task_lists set name=label,shared_with=viewers,updated_at=clock_timestamp(),
    department_id=case when (b->>'private')::boolean then null else department_id end,
    visible_to_all=case when (b->>'private')::boolean then false else visible_to_all end where id=lid;
   delete from tm2_web.list_member where list_id=lid;
 end if;
 insert into tm2_web.list_member values(lid,a,a,'owner');
 insert into tm2_web.list_member select lid,a,key::uuid,value from jsonb_each_text(members);
 return lid;
end $$;

-- Authorize just one text comment inside this transaction. No change to
-- access checks for legacy writes, comment edits, attachments or deletes.
create table tm2_web.comment_permit(tx bigint,task_id uuid,actor uuid,primary key(tx,task_id,actor));
alter table tm2_web.comment_permit enable row level security;
revoke all on tm2_web.comment_permit from public,anon,authenticated,service_role;
do $guard$
declare src text:=pg_get_functiondef('task_cards.check_discussion()'::regprocedure);
begin
 if array_length(string_to_array(src,'if auth.uid() is not null and ('),1)<>2 then raise exception 'Unknown comment guard'; end if;
 execute replace(src,'if auth.uid() is not null and (',$patch$if tg_op='INSERT' and new.user_id=auth.uid() then
   delete from tm2_web.comment_permit where tx=txid_current() and task_id=new.task_id and actor=auth.uid();
   if found then return new; end if;
 end if;
 if auth.uid() is not null and ($patch$);
end $guard$;

create function tm2_web.collaborate(a uuid,b jsonb) returns uuid
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare t public.tasks; level text; op text:=b->>'op'; message text:=btrim(b->>'text');
begin
 if op='list-save' then return tm2_web.save_list(a,b); end if;
 select * into t from public.tasks where id=(b->>'id')::uuid and archived_at is null and crm_workflow_kind is null
 and (not (select staging from tm2_web.gate) or exists(select from tm2_web.detail where id=(b->>'id')::uuid)) for update;
 if not found then raise insufficient_privilege; end if;
 perform 1 from public.task_lists where id=t.task_list_id for share;
 level=tm2_web.list_level(t.task_list_id,a);
 if op='watchers' and t.created_by=a and tm2_web.access(a,'task_edit') and public.can_access_task(t.id,a) then
   if t.updated_at is distinct from (b->>'version')::timestamptz then raise sqlstate 'PT409'; end if;
   update public.tasks set watchers=tm2_web.check_watchers(a,b->'watchers',t.watchers),updated_at=clock_timestamp() where id=t.id;
 elsif op='list-edit' and level in ('editor','owner') and tm2_web.access(a,'task_edit') then
   if t.updated_at is distinct from (b->>'version')::timestamptz then raise sqlstate 'PT409'; end if;
   if coalesce(length(btrim(b->>'title')),0) not between 1 and 180 or length(b->>'description')>700
     or coalesce(b->>'priority','') not in ('low','medium','high','urgent') then raise invalid_parameter_value; end if;
   update public.tasks set title=btrim(b->>'title'),description=b->>'description',priority=b->>'priority',
    title_i18n=case when title=btrim(b->>'title') then title_i18n else '{}' end,updated_at=clock_timestamp() where id=t.id;
 elsif op='list-comment' and level in ('editor','owner','contributor') then
   if coalesce(length(message),0) not between 1 and 800 then raise invalid_parameter_value; end if;
   insert into tm2_web.comment_permit values(txid_current(),t.id,a);
   insert into public.task_comments(task_id,user_id,content,attachments) values(t.id,a,message,'[]');
   if exists(select from tm2_web.comment_permit where tx=txid_current()) then raise insufficient_privilege; end if;
 else raise insufficient_privilege;
 end if;
 return t.id;
end $$;

-- Patch the reviewed functions in place. Fail closed on schema drift.
do $install$
declare pg text:=pg_get_functiondef('tm2_web.page(uuid,uuid,integer)'::regprocedure);
 svc text:=pg_get_functiondef('tm2_web.v2(text,jsonb)'::regprocedure);
begin
 if (select md5(prosrc) from pg_proc where oid='tm2_web.page(uuid,uuid,integer)'::regprocedure)<>'1dce2d1f82fc3cef4e09e553b0711a0c'
 or (select md5(prosrc) from pg_proc where oid='tm2_web.v2(text,jsonb)'::regprocedure)<>'6b379240fe0e21aa58a0ee32fb7084e2'
 then raise exception 'Unexpected V2 revision'; end if;
 pg=replace(pg,'and public.can_access_task(t.id,a)','and (public.can_access_task(t.id,a) or
   (t.crm_workflow_kind is null and tm2_web.list_level(t.task_list_id,a) in (''owner'',''editor'',''contributor'')))');
 pg=replace(pg,'select t.id,t.title,t.description',$cards$select t.id,t.task_list_id,
  case when t.created_by=a and t.crm_workflow_kind is null and tm2_web.access(a,'task_edit') then coalesce(t.watchers,'{}') end as own_watchers,
  a=any(t.watchers) as watching,
  t.crm_workflow_kind is null and tm2_web.list_level(t.task_list_id,a) in ('owner','editor','contributor') as discuss_list,
  t.crm_workflow_kind is null and tm2_web.access(a,'task_edit') and tm2_web.list_level(t.task_list_id,a) in ('owner','editor') as edit_list,
  t.title,t.description$cards$);
 pg=replace(pg,'public.can_execute_task(t.id,a) and','public.can_access_task(t.id,a) and public.can_execute_task(t.id,a) and');
 pg=replace(pg,'d.id is not null and public.can_manage_task_attachments','d.id is not null and public.can_access_task(t.id,a) and public.can_manage_task_attachments');
 svc=replace(svc,'then return tm2_web.page(a,',$read$then return (case when b->>'cursor' is null then tm2_web.list_scope(a) else '{}'::jsonb end)||tm2_web.page(a,$read$);
 svc=replace(svc,'if op=''confirm'' then',$write$if op in ('list-save','list-comment','list-edit','watchers') then
   k=tm2_web.collaborate(a,b);
   insert into tm2_web.receipt values(a,key_id,b,jsonb_build_object('id',k));
   return jsonb_build_object('id',k);
 end if;
 if op='confirm' then$write$);
 svc=replace(svc,'k=gen_random_uuid();',$create$if draft->>'list' is not null then
    perform 1 from public.task_lists l where l.id=(draft->>'list')::uuid
      and (public.can_add_task_to_list(l.id,a) or tm2_web.list_level(l.id,a)='editor' or public.is_mq07_design_list(l.id,a))
      and (not (select staging from tm2_web.gate) or exists(select from tm2_web.eligible() p where p.id=l.owner_id)) for share;
    if not found then raise insufficient_privilege; end if;
   end if;
   k=gen_random_uuid();$create$);
 svc=replace(svc,'visibility,supervisor_id)','visibility,supervisor_id,task_list_id,watchers)');
 svc=replace(svc,'''private'',dep.head_id from',$values$'private',dep.head_id,(draft->>'list')::uuid,
    tm2_web.check_watchers(a,coalesce(draft->'watchers','[]')) from$values$);
 if position('as own_watchers' in pg)=0 or position('tm2_web.list_scope(a)' in svc)=0 or position('tm2_web.collaborate' in svc)=0
 or position('tm2_web.check_watchers' in svc)=0 or position('public.can_add_task_to_list' in svc)=0 then raise exception 'Missing patch'; end if;
 execute pg;
 execute svc;
end $install$;
revoke all on function tm2_web.prune_list(),tm2_web.list_level(uuid,uuid),tm2_web.list_scope(uuid),
 tm2_web.check_watchers(uuid,jsonb,uuid[]),tm2_web.save_list(uuid,jsonb),tm2_web.collaborate(uuid,jsonb)
 from public,anon,authenticated,service_role;
commit;
