-- Tasks Follow-Up. Private state, no changes to task or comment permissions.
begin;
set local lock_timeout='5s';
create schema task_followup;
revoke all on schema task_followup from public,anon,authenticated,service_role;

create table task_followup.entries (
  task_id uuid primary key references public.tasks(id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  next_step text, follow_on date,
  requester uuid, requested_at timestamptz,
  reason text, progress text, replied_at timestamptz
);
create table task_followup.weekly (
  week_end date not null, task_id uuid not null references public.tasks(id) on delete cascade,
  deadline date not null, outcome text not null, primary key(week_end,task_id)
);
alter table task_followup.entries enable row level security;
alter table task_followup.weekly enable row level security;
revoke all on all tables in schema task_followup from public,anon,authenticated,service_role;

-- Store only the outcome at close. Current task and archive access is always
-- checked again before including a task in the viewer's weekly comparison.
create function task_followup.snapshot() returns void language sql set search_path='' as $week$
  with cutoff as (select (now() at time zone 'Asia/Riyadh')::date-1 as last_day)
  insert into task_followup.weekly(week_end,task_id,deadline,outcome)
  select last_day,t.id,t.due_date,
    case when lower(trim(t.status)) in ('completed','approved','done') then
      case when t.completed_at is null then 'unknown'
        when (t.completed_at at time zone 'Asia/Riyadh')::date<=t.due_date then 'ontime' else 'late' end
      else 'overdue' end
  from public.tasks t cross join cutoff
  where t.due_date between last_day-6 and last_day
    and lower(trim(t.status)) not in ('canceled','cancelled')
    and (t.archived_at is null or archive_recovery.visible(t.id,t.archived_at))
  on conflict do nothing
$week$;

create function task_followup.permitted(page_name text,report boolean) returns boolean
language sql stable set search_path='' as $access$
  select exists (
    select from public.profiles p where p.id=auth.uid() and p.is_active is true
      and not public.is_mq20_profile(p.id)
      and (p.role='ADMIN' or (
        (not report or p.role in ('MANAGER','SUPERVISOR'))
        and (select coalesce(bool_or(allowed_pages ? page_name),false)
          and not coalesce(bool_or(coalesce(disabled_pages,'[]') ? page_name or
            (report and (coalesce(disabled_pages,'[]') ? 'task_reports' or coalesce(disabled_features,'[]') ? 'reports'))),false)
          from (
            select allowed_pages,disabled_pages,disabled_features from public.user_permissions u where u.user_id=p.id
            union all
            select allowed_pages,disabled_pages,disabled_features from public.role_permissions r
              where r.role in (p.role,'DEPT_'||p.department_id)
          ) grants)
      ))
  )
$access$;

create function task_followup.members(t public.tasks) returns uuid[]
language sql immutable set search_path='' as $members$
  select array(select distinct a from unnest(array[t.assignee_id]||t.assignee_ids) a where a is not null order by a)
$members$;

-- A pending request cannot follow a task to different employees.
create function task_followup.assignment_changed() returns trigger language plpgsql security definer set search_path='' as $change$
begin
  if task_followup.members(old) is distinct from task_followup.members(new) then
    delete from task_followup.entries where task_id=new.id;
  end if;
  return null;
end $change$;
create trigger reset_task_follow_up after update of assignee_id,assignee_ids on public.tasks
  for each row execute function task_followup.assignment_changed();

create function task_followup.in_team(t public.tasks) returns boolean
language sql stable set search_path='' as $team$
  select exists(select from public.profiles viewer where viewer.id=auth.uid() and (
    viewer.role='ADMIN' or viewer.id=t.supervisor_id or exists(
      select from public.profiles staff where staff.id=any(task_followup.members(t))
        and (staff.manager_id=viewer.id or (viewer.role='MANAGER' and
          (staff.department_id=viewer.department_id or exists(
            select from public.departments d where d.id=staff.department_id and d.head_id=viewer.id))))
    )))
$team$;

create function public.task_follow_up_state(p_ids uuid[],p_week date default null,p_personal boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $state$
declare
  actor uuid:=auth.uid();
  live boolean:=task_followup.permitted('tasks',true);
  history boolean:=task_followup.permitted('archived_tasks',true);
  personal boolean:=task_followup.permitted('tasks',false);
begin
  if actor is null or cardinality(p_ids)>200 then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_object_agg(t.id,jsonb_build_object(
    'version',e.version,'step',e.next_step,'follow',e.follow_on,
    'requested',e.requested_at,'reason',e.reason,'progress',e.progress,'replied',e.replied_at,
    'activity',greatest(t.created_at,t.updated_at,e.replied_at,
      (select max(c.created_at) from public.task_comments c where c.task_id=t.id),
      (select max(a.created_at) from public.task_activity a where a.task_id=t.id)),
    'snapshot',w.outcome
  )),'{}'::jsonb)
  from public.tasks t
  left join task_followup.entries e on e.task_id=t.id
  left join task_followup.weekly w on w.task_id=t.id and w.week_end=p_week and w.deadline=t.due_date and
    (case when t.archived_at is null then live else history end)
  where t.id=any(p_ids) and public.can_access_task(t.id,actor)
    and case when p_personal then personal and t.archived_at is null and actor=any(task_followup.members(t))
      when not task_followup.in_team(t) then false
      when t.archived_at is not null then history and archive_recovery.visible(t.id,t.archived_at)
      else live end);
end $state$;

create function public.save_task_follow_up(p_task uuid,p_version uuid,p_members uuid[],p_action text,
  p_text text,p_date date default null,p_reason text default null)
returns uuid language plpgsql security definer set search_path='' as $save$
declare
  actor uuid:=auth.uid();
  item public.tasks%rowtype;
  entry task_followup.entries%rowtype;
  members uuid[];
  today date:=(now() at time zone 'Asia/Riyadh')::date;
  token uuid:=gen_random_uuid();
begin
  if actor is null or p_action is null or p_action not in ('save','request','reply') or
     not task_followup.permitted('tasks',p_action<>'reply') or not public.can_access_task(p_task,actor)
    then raise insufficient_privilege; end if;
  select * into item from public.tasks where id=p_task for update;
  if not found or item.archived_at is not null or lower(trim(item.status)) in ('completed','approved','done','canceled','cancelled')
     or not public.can_access_task(item.id,actor) or (p_action<>'reply' and not task_followup.in_team(item))
    then raise insufficient_privilege; end if;
  members:=task_followup.members(item);
  if members is distinct from array(select distinct m from unnest(p_members) m order by m)
    then raise exception 'Assignment changed'; end if;
  select * into entry from task_followup.entries where task_id=p_task;
  if entry.version is distinct from p_version then raise exception 'Follow-up changed'; end if;
  if p_text is null or p_text !~ '[^[:space:]]' or length(p_text)>500 then raise invalid_parameter_value; end if;

  if p_action='reply' then
    if not (actor=any(members)) then raise insufficient_privilege; end if;
    if p_reason is null or p_reason not in ('none','approval','client','employee','resources','technical','other')
      or p_date is not null then raise invalid_parameter_value; end if;
    entry.progress:=btrim(p_text);
    entry.reason:=p_reason;
    entry.replied_at:=clock_timestamp();
    if entry.requester is not null and entry.requester<>actor and entry.requested_at>coalesce(
        (select replied_at from task_followup.entries where task_id=p_task),'-infinity'::timestamptz) then
      insert into public.notifications(user_id,message,event_type,task_id,actor_id,action_url,push_sent_at)
      select p.id,'A task update is available. · يتوفر تحديث للمهمة','task_follow_up_reply',item.id,actor,
        '/?view=tasks&task='||item.id,now() from public.profiles p where p.id=entry.requester and p.is_active;
    end if;
  else
    if p_reason is not null or p_date is null or p_date<today or p_date>today+366 then raise invalid_parameter_value; end if;
    entry.next_step:=btrim(p_text);
    entry.follow_on:=p_date;
    if p_action='request' then
      if entry.requested_at>clock_timestamp()-interval '24 hours' and
        (entry.replied_at is null or entry.replied_at<entry.requested_at) then raise exception 'Update already requested'; end if;
      insert into public.notifications(user_id,message,event_type,task_id,actor_id,action_url,push_sent_at)
      select p.id,'Please update your task. · يرجى تحديث المهمة','task_follow_up_request',item.id,actor,
        '/?view=tasks&task='||item.id,now()
      from public.profiles p where p.id=any(members) and p.is_active and p.id<>actor and not public.is_mq20_profile(p.id);
      if not found then raise exception 'No eligible assignee'; end if;
      entry.requester:=actor;
      entry.requested_at:=clock_timestamp();
    end if;
  end if;
  entry.task_id:=item.id;
  entry.version:=token;
  insert into task_followup.entries select entry.*
    on conflict(task_id) do update set version=excluded.version,next_step=excluded.next_step,
      follow_on=excluded.follow_on,requester=excluded.requester,requested_at=excluded.requested_at,
      reason=excluded.reason,progress=excluded.progress,replied_at=excluded.replied_at;
  return token;
end $save$;

revoke all on all functions in schema task_followup from public,anon,authenticated,service_role;
revoke all on function public.task_follow_up_state(uuid[],date,boolean),public.save_task_follow_up(uuid,uuid,uuid[],text,text,date,text)
  from public,anon,authenticated,service_role;
grant execute on function public.task_follow_up_state(uuid[],date,boolean),public.save_task_follow_up(uuid,uuid,uuid[],text,text,date,text) to authenticated;
-- Sunday 00:00 Riyadh = Saturday 21:00 UTC.
select cron.schedule('tasks-follow-up-weekly','0 21 * * 6','select task_followup.snapshot();');
notify pgrst,'reload schema';
commit;
