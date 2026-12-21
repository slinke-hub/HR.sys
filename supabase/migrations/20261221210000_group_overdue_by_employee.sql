-- Group one bulk send by recipient. No task titles or IDs in grouped alerts.
-- Each task keeps its own plan, version, request time and response.
begin;
set local lock_timeout='5s';
create or replace function public.bulk_overdue_requests(p_items jsonb,p_send boolean default false,
  p_step text default null,p_follow date default null)
returns jsonb language plpgsql security definer set search_path='' as $batch$
declare
  actor uuid:=auth.uid();
  today date:=(now() at time zone 'Asia/Riyadh')::date;
  selected record;
  sent_at timestamptz:=clock_timestamp();
  delivered int;
  task public.tasks%rowtype;
  plan task_followup.entries%rowtype;
  recipients uuid[];
  result jsonb:='{}';
begin
  if actor is null or not task_followup.permitted('tasks',true) then raise insufficient_privilege; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or p_send is null then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_items) not between 1 and 100
     or (select count(distinct x.id) from jsonb_to_recordset(p_items) x(id uuid))<>jsonb_array_length(p_items)
    then raise invalid_parameter_value; end if;
  for selected in select * from jsonb_to_recordset(p_items)
    x(id uuid,version uuid,members uuid[],due date,notify uuid[]) order by id
  loop
    -- Never take row locks on tasks outside the caller's scope.
    select * into task from public.tasks t where t.id=selected.id
      and public.can_access_task(t.id,actor) and task_followup.in_team(t);
    if found and p_send then
      select * into task from public.tasks t where t.id=selected.id for update;
    end if;
    if task.id is null or task.archived_at is not null or task.due_date is null or task.due_date>=today
       or task.due_date is distinct from selected.due
       or lower(trim(task.status)) in ('completed','approved','done','canceled','cancelled')
       or public.can_access_task(task.id,actor) is not true or not task_followup.in_team(task)
       or task_followup.members(task) is distinct from array(select distinct m from unnest(selected.members) m order by m)
    then
      if p_send then raise insufficient_privilege; end if;
      continue;
    end if;
    select * into plan from task_followup.entries where task_id=task.id;
    if plan.version is distinct from selected.version or
       (plan.requested_at>clock_timestamp()-interval '24 hours' and
        (plan.replied_at is null or plan.replied_at<plan.requested_at))
    then
      if p_send then raise exception 'Selection changed'; end if;
      continue;
    end if;
    if p_send then
      perform 1 from public.profiles where id=any(selected.members) order by id for share;
    end if;
    recipients:=array(select p.id from public.profiles p
      where p.id=any(selected.members) and p.is_active and p.id<>actor and not public.is_mq20_profile(p.id)
      order by p.id);
    if cardinality(recipients)=0 then
      if p_send then raise exception 'No eligible recipient'; end if;
      continue;
    end if;
    if p_send then
      if recipients is distinct from selected.notify then raise exception 'Recipients changed'; end if;
      -- A reminder never replaces a previously saved plan, including a past date.
      -- Reuse the single-task checks without inserting individual notifications.
      perform public.save_task_follow_up(task.id,selected.version,selected.members,'save',
        coalesce(plan.next_step,p_step),case when plan.follow_on<today then today
        else coalesce(plan.follow_on,p_follow) end);
      update task_followup.entries set requested_at=sent_at,requester=actor,
        follow_on=coalesce(plan.follow_on,p_follow) where task_id=task.id;
    end if;
    result:=result||jsonb_build_object(task.id::text,recipients);
  end loop;
  if p_send then
    with per_person as (
      select r.recipient::uuid as employee, count(*) as total, min(t.key)::uuid as first_task
      from jsonb_each(result) t cross join lateral jsonb_array_elements_text(t.value) r(recipient)
      group by r.recipient
    )
    insert into public.notifications(user_id,message,event_type,task_id,actor_id,action_url,metadata,push_sent_at)
    select employee,
      case when total=1 then 'Please update your task. · يرجى تحديث المهمة'
        else format('Updates requested for %s overdue tasks.',total) end,
      case when total=1 then 'task_follow_up_request' else 'task_follow_up_batch' end,
      case when total=1 then first_task end,actor,
      case when total=1 then '/?view=tasks&task='||first_task else '/?view=tasks' end,
      case when total=1 then '{}'::jsonb else jsonb_build_object('requested_at',sent_at,'task_count',total) end,
      now()
    from per_person;
    get diagnostics delivered=row_count;
    if delivered<>(select count(distinct r.recipient) from jsonb_each(result) t
        cross join lateral jsonb_array_elements_text(t.value) r(recipient))
      then raise exception 'Delivery changed'; end if;
  end if;
  return result;
end $batch$;
-- Only the recipient can resolve the alert. Match the original requester and
-- full-precision send time, so a later reminder never revives an older list.
create function public.my_overdue_update_tasks(p_notification uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $list$
declare
  viewer uuid:=auth.uid();
  note public.notifications%rowtype;
begin
  if viewer is null or not task_followup.permitted('tasks',false) then raise insufficient_privilege; end if;
  select * into note from public.notifications n
    where n.id=p_notification and n.user_id=viewer and n.event_type='task_follow_up_batch';
  if not found then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',t.id,'title',t.title,'title_i18n',t.title_i18n,'due_date',t.due_date,
      'members',task_followup.members(t),'version',e.version,'step',e.next_step,'follow',e.follow_on,
      'reason',e.reason,'progress',e.progress) order by t.due_date,t.id),'[]'::jsonb)
    from task_followup.entries e join public.tasks t on t.id=e.task_id
    where e.requester=note.actor_id and e.requested_at=(note.metadata->>'requested_at')::timestamptz
      and (e.replied_at is null or e.replied_at<e.requested_at)
      and t.archived_at is null and lower(trim(t.status)) not in ('completed','approved','done','canceled','cancelled')
      and viewer=any(task_followup.members(t)) and public.can_access_task(t.id,viewer));
end $list$;
revoke all on function public.my_overdue_update_tasks(uuid) from public,anon,authenticated,service_role;
grant execute on function public.my_overdue_update_tasks(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
