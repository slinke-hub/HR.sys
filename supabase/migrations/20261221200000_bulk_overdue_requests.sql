-- Preview returns only eligible recipients of accessible overdue tasks.
-- Send rechecks every selection and applies the existing single-request rules.
begin;
set local lock_timeout='5s';
create function public.bulk_overdue_requests(p_items jsonb,p_send boolean default false,
  p_step text default null,p_follow date default null)
returns jsonb language plpgsql security definer set search_path='' as $batch$
declare
  actor uuid:=auth.uid();
  today date:=(now() at time zone 'Asia/Riyadh')::date;
  selected record;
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
      perform public.save_task_follow_up(task.id,selected.version,selected.members,'request',
        coalesce(plan.next_step,p_step),case when plan.follow_on<today then today
        else coalesce(plan.follow_on,p_follow) end);
      if plan.follow_on<today then
        update task_followup.entries set follow_on=plan.follow_on where task_id=task.id;
      end if;
    end if;
    result:=result||jsonb_build_object(task.id::text,recipients);
  end loop;
  return result;
end $batch$;
revoke all on function public.bulk_overdue_requests(jsonb,boolean,text,date) from public,anon,authenticated,service_role;
grant execute on function public.bulk_overdue_requests(jsonb,boolean,text,date) to authenticated;
notify pgrst,'reload schema';
commit;
