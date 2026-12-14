-- Synchronize deactivation with new assignments and reopening closed work.
begin;
set local lock_timeout = '4s';
create or replace function public.handoff_open_task(state text, archived timestamptz)
returns boolean language sql immutable set search_path = '' as $$
  select archived is null and lower(trim(coalesce(state,''))) not in ('completed','cancelled','canceled')
$$;
create or replace function public.handoff_open_deal(stage text)
returns boolean language sql immutable set search_path = '' as $$
  select upper(trim(coalesce(stage,''))) not in ('WON','LOST')
$$;

create or replace function public.guard_employee_handoff()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owners uuid[]; person uuid;
begin
  if tg_table_name='profiles' then
    if exists (select 1 from public.tasks t where public.handoff_open_task(t.status,t.archived_at)
               and (old.id=t.assignee_id or old.id=any(t.assignee_ids)))
       or exists (select 1 from public.crm_deals d where public.handoff_open_deal(d.stage)
                  and (old.id=d.assigned_to or old.id=any(d.assignee_ids))) then
      raise exception 'Reassign open tasks and deals before deactivation' using errcode='23514';
    end if;
    return new;
  elsif tg_table_name='tasks' then
    if not public.handoff_open_task(new.status,new.archived_at) then return new; end if;
    owners := array_append(new.assignee_ids,new.assignee_id);
  else
    if not public.handoff_open_deal(new.stage) then return new; end if;
    owners := array_append(new.assignee_ids,new.assigned_to);
  end if;
  for person in select distinct x from unnest(owners) x where x is not null order by x loop
    perform 1 from public.profiles where id=person and is_active is distinct from false for share;
    if not found then raise exception 'Open work requires active assignees' using errcode='23514'; end if;
  end loop;
  return new;
end $$;
create or replace trigger require_employee_handoff after update of is_active on public.profiles
for each row when (old.is_active is distinct from false and new.is_active is false)
execute function public.guard_employee_handoff();
create or replace trigger require_active_task_assignees after insert or update of assignee_id,assignee_ids,status,archived_at on public.tasks
for each row execute function public.guard_employee_handoff();
create or replace trigger require_active_deal_assignees after insert or update of assigned_to,assignee_ids,stage on public.crm_deals
for each row execute function public.guard_employee_handoff();

-- Preserve ordering and co-owners even when the recipient is already assigned.
create or replace function public.handoff_ids(ids uuid[], departing uuid, recipient uuid)
returns uuid[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(person order by first_pos),'{}'::uuid[]) from (
    select case when entry=departing then recipient else entry end person,min(pos) first_pos
    from unnest(ids) with ordinality a(entry,pos) where entry is not null group by 1
  ) unique_people
$$;

-- Null snapshot only previews. The second call locks and compares the exact work set.
create or replace function public.admin_employee_handoff(
  p_employee uuid, p_snapshot text default null, p_tasks_to uuid default null, p_deals_to uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  outgoing public.profiles%rowtype;
  task_ids uuid[]; deal_ids uuid[]; task_version text; deal_version text;
  version text; candidates jsonb; changed int;
begin
  if actor is null or actor=p_employee or not exists (
    select 1 from public.profiles a where a.id=actor and a.is_active
    and upper(trim(a.role)) in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','ROLE_SYSTEM_ADMIN','SYSTEM_ADMIN')
    and not exists (
      select 1 from unnest(array[a.job_title,to_jsonb(a)->>'job_title_ar',to_jsonb(a)->>'job_title_en']) title
      where upper(trim(regexp_replace(title,'[_ -]+',' ','g'))) in
        ('GM','GENERAL MANAGER','CEO','CHIEF EXECUTIVE','CHIEF EXECUTIVE OFFICER',
         'GENERAL MANAGER (GM)','CHIEF EXECUTIVE OFFICER (CEO)','المدير العام','الرئيس التنفيذي')
    ) for share
  ) then raise exception 'Administrator required' using errcode='42501'; end if;

  select * into outgoing from public.profiles where id=p_employee and is_active is distinct from false for update;
  if not found then raise exception 'Employee is no longer active' using errcode='P0002'; end if;
  select array_agg(id order by id),string_agg(id::text||v,',' order by id) into task_ids,task_version
  from (select id,xmin::text v from public.tasks t
        where public.handoff_open_task(t.status,t.archived_at)
          and (t.assignee_id=p_employee or p_employee=any(t.assignee_ids)) order by id for update) locked;
  select array_agg(id order by id),string_agg(id::text||v,',' order by id) into deal_ids,deal_version
  from (select id,xmin::text v from public.crm_deals d
        where public.handoff_open_deal(d.stage)
          and (d.assigned_to=p_employee or p_employee=any(d.assignee_ids)) order by id for update) locked;
  version := md5(concat(actor,'/',p_employee,'/',task_version,'/',deal_version));
  if p_snapshot is null then
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'ar',p.display_name_ar,
      'number',p.emp_index,'crm',case when deal_ids is not null then public.can_access_crm(p.id) else false end)
      order by p.full_name,p.id),'[]'::jsonb) into candidates
      from public.profiles p where p.is_active and p.id<>p_employee and (task_ids is not null or deal_ids is not null);
    return jsonb_build_object('snapshot',version,'name',outgoing.full_name,'ar',outgoing.display_name_ar,
      'number',outgoing.emp_index,'tasks',coalesce(cardinality(task_ids),0),
      'deals',coalesce(cardinality(deal_ids),0),'candidates',candidates);
  end if;
  if version<>p_snapshot then raise exception 'Assignments changed' using errcode='P1001'; end if;
  if task_ids is not null then
    perform 1 from public.profiles where id=p_tasks_to and id<>p_employee and is_active for share;
    if not found then raise exception 'Select an active task owner' using errcode='P1002'; end if;
  end if;
  if deal_ids is not null then
    perform 1 from public.profiles where id=p_deals_to and id<>p_employee and is_active and public.can_access_crm(id) for share;
    if not found then raise exception 'Select an active CRM owner' using errcode='P1003'; end if;
  end if;
  if task_ids is not null then
    update public.tasks t set
      assignee_id=case when t.assignee_id=p_employee then p_tasks_to else t.assignee_id end,
      assignee_ids=public.handoff_ids(array_prepend(t.assignee_id,t.assignee_ids),p_employee,p_tasks_to),
      visible_to=case when p_employee=any(t.visible_to) then public.handoff_ids(t.visible_to,p_employee,p_tasks_to) else t.visible_to end,
      updated_at=now() where t.id=any(task_ids);
    get diagnostics changed=row_count;
    if changed<>cardinality(task_ids) or exists(select 1 from public.tasks where id=any(task_ids)
      and not coalesce(p_tasks_to=any(assignee_ids),false)) then raise exception 'Task transfer failed'; end if;
  end if;
  if deal_ids is not null then
    with moved as (
      update public.crm_deals d set
        assigned_to=case when d.assigned_to=p_employee then p_deals_to else d.assigned_to end,
        assignee_ids=public.handoff_ids(array_prepend(d.assigned_to,d.assignee_ids),p_employee,p_deals_to)
        where d.id=any(deal_ids) returning id,assigned_to,assignee_ids
    )
    insert into public.crm_deal_activity(deal_id,action,actor_id,note)
      select id,'DEAL_REASSIGNED',actor,jsonb_build_object('assigned_to',assigned_to,'assignee_ids',assignee_ids,
        'departing',p_employee,'source','employee_handoff')::text from moved where p_deals_to=any(assignee_ids);
    get diagnostics changed=row_count;
    if changed<>cardinality(deal_ids) then raise exception 'Deal transfer failed'; end if;
  end if;
  update public.profiles set is_active=false where id=p_employee and is_active is distinct from false;
  if not found or not exists(select 1 from public.profiles where id=p_employee and is_active=false)
    then raise exception 'Deactivation failed'; end if;
  return jsonb_build_object('deactivated',true,'tasks',coalesce(cardinality(task_ids),0),'deals',coalesce(cardinality(deal_ids),0));
end $$;
revoke all on function public.handoff_open_task(text,timestamptz), public.handoff_open_deal(text),
  public.handoff_ids(uuid[],uuid,uuid), public.guard_employee_handoff(),
  public.admin_employee_handoff(uuid,text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.admin_employee_handoff(uuid,text,uuid,uuid) to authenticated;
commit;
