-- Separate active card summaries from access to the underlying task.
begin;
set local lock_timeout='5s';
create schema task_cards;
revoke all on schema task_cards from public,anon,authenticated,service_role;

-- Keep both installations' current dependency projection and existing list visibility.
-- Refuse to wrap unreviewed definitions. The helpers stay private to these functions.
do $copy$
declare
  access_body text; list_body text; manage_body text;
begin
  select prosrc into strict access_body from pg_proc where oid='public.can_access_task(uuid,uuid)'::regprocedure;
  select prosrc into strict list_body from pg_proc where oid='public.list_accessible_tasks_secure()'::regprocedure;
  select prosrc into strict manage_body from pg_proc where oid='public.can_manage_task(uuid,uuid)'::regprocedure;
  if md5(access_body)<>'8a54f7b6fe8e8a47b73d73cc2ed6e23e'
    or md5(list_body) not in ('83c6874f01bfb97f2ea723c3d11be43f','97d3d7f4168af0b96a8338cca3fea6a8')
    or md5(manage_body)<>'628e13f7d2c068f5da0c820c649c344a'
  then raise exception 'Task functions changed. Recheck before deployment.'; end if;
  execute format('create function task_cards.visible(p_task_id uuid,p_user_id uuid)
    returns boolean language sql stable set search_path=public,pg_temp as %L',access_body);
  execute format('create function task_cards.details()
    returns setof jsonb language sql stable set search_path=public,pg_temp as %L',list_body);
  execute format('create function task_cards.manage(p_task_id uuid,p_user_id uuid)
    returns boolean language sql stable set search_path=public,pg_temp as %L',manage_body);
end $copy$;

create or replace function public.can_access_task(p_task_id uuid,p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
  select case
    when p_user_id is null then false
    when auth.uid() is null then task_cards.visible(p_task_id,p_user_id)
    when p_user_id<>auth.uid() then false
    else exists (
      select from public.tasks t
      join public.profiles viewer on viewer.id=p_user_id and viewer.is_active is true
      left join public.task_lists l on l.id=t.task_list_id
      left join public.profiles person on person.id=t.assignee_id
      where t.id=p_task_id and case
        when t.archived_at is not null or public.is_mq20_profile(p_user_id)
          then task_cards.visible(t.id,p_user_id)
        else (
          p_user_id in (t.assignee_id,t.supervisor_id)
          or p_user_id=any(t.assignee_ids) or p_user_id=any(t.watchers)
          or (t.created_by=p_user_id and t.crm_workflow_kind is distinct from 'QUOTE_PROPOSAL')
          or public.can_assign_tasks_company_wide(p_user_id)
          or exists (
            select from public.departments d where d.head_id=p_user_id and
              case when l.department_id is not null then d.id=l.department_id
                when nullif(trim(t.department),'') is null then d.id=person.department_id
                else d.name=t.department and (d.id=person.department_id or
                  not exists(select from public.departments other where other.name=t.department and other.id<>d.id))
              end
          )
        ) end
    ) end
$$;

-- A management RPC can return an entire task. Require its original permission as well.
create or replace function public.can_manage_task(p_task_id uuid,p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
  select task_cards.manage(p_task_id,p_user_id) and
    (auth.uid() is null or public.can_access_task(p_task_id,p_user_id))
$$;

create function task_cards.people(t public.tasks) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,
    'display_name_ar',p.display_name_ar) order by p.id),'[]'::jsonb)
  from public.profiles p where p.id in (t.created_by,t.assignee_id) or p.id=any(t.assignee_ids)
$$;

create or replace function public.list_accessible_tasks_secure()
returns setof jsonb language sql stable security definer set search_path='' as $$
  with visible as (
    -- The prior projection now consults the stricter can_access_task above.
    select case when t.archived_at is not null then item else item ||
      jsonb_build_object('card_people',task_cards.people(t),'can_open_task',not public.is_mq20_profile(auth.uid()))
      end as result,t.created_at,t.id
    from task_cards.details() item join public.tasks t on t.id=(item->>'id')::uuid
    where exists(select from public.profiles where id=auth.uid() and is_active)
    union all
    -- Explicit allowlist. No description, watcher list, private links, files or comments.
    select jsonb_build_object('id',t.id,'title',t.title,'title_i18n',t.title_i18n,
      'task_list_id',t.task_list_id,'project_id',t.project_id,'parent_task_id',t.parent_task_id,
      'priority',t.priority,'status',t.status,'due_date',t.due_date,'created_at',t.created_at,
      'created_by',t.created_by,'assignee_id',t.assignee_id,'assignee_ids',t.assignee_ids,
      'card_people',task_cards.people(t),'can_open_task',false),t.created_at,t.id
    from public.tasks t where t.archived_at is null
      and exists(select from public.profiles where id=auth.uid() and is_active)
      and task_cards.visible(t.id,auth.uid()) and not public.can_access_task(t.id,auth.uid())
  )
  select result from visible order by created_at desc,id
$$;

create or replace function public.get_task_secure(p_task_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select item from public.list_accessible_tasks_secure() item
  where item->>'id'=p_task_id::text and public.can_access_task(p_task_id,auth.uid()) limit 1
$$;

-- Keep existing read-only archive guards. Also cover legacy direct writes and comment edit RPCs.
create function task_cards.check_discussion() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- A parent deletion may cascade after the task has already disappeared.
  if tg_op='DELETE' and not exists(select from public.tasks where id=old.task_id) then return old; end if;
  if auth.uid() is not null and (
       public.is_mq20_profile(auth.uid())
       or (tg_op<>'INSERT' and not public.can_access_task(old.task_id,auth.uid()))
       or (tg_op<>'DELETE' and not public.can_access_task(new.task_id,auth.uid()))
  ) then raise insufficient_privilege; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger require_task_discussion_access before insert or update or delete on public.task_comments
for each row execute function task_cards.check_discussion();
revoke all on all functions in schema task_cards from public,anon,authenticated,service_role;
commit;
