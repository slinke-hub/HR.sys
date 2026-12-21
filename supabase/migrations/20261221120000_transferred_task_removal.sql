-- A recipient is enrolled separately, by immutable profile ID. Reusing an
-- employee number never confers access. No employee or task IDs are shipped.
begin;
set local lock_timeout='5s';
create table employee_removal.task_recipients (
  recipient uuid primary key references public.profiles(id),
  recipient_index integer not null
);
create table employee_removal.task_handoffs (
  handoff_id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  recipient uuid not null references public.profiles(id),
  departing uuid not null references public.profiles(id),
  recorded_at timestamptz not null default clock_timestamp(),
  source text not null check (source in ('admin_handoff','reviewed_batch')),
  ended_at timestamptz,
  check (recipient<>departing)
);
create unique index current_task_handoff on employee_removal.task_handoffs(task_id)
  where ended_at is null;
alter table employee_removal.task_recipients enable row level security;
alter table employee_removal.task_handoffs enable row level security;
revoke all on employee_removal.task_recipients,employee_removal.task_handoffs
  from public,anon,authenticated,service_role;

-- A later reassignment, archive or deletion invalidates the old reference,
-- even if someone later assigns the same task back to the same recipient.
create function employee_removal.end_task_handoff() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' or old.assignee_id is distinct from new.assignee_id
     or old.assignee_ids is distinct from new.assignee_ids or new.archived_at is not null then
    update employee_removal.task_handoffs set ended_at=clock_timestamp()
      where task_id=old.id and ended_at is null;
  end if;
  return null;
end $$;
revoke all on function employee_removal.end_task_handoff() from public,anon,authenticated,service_role;
create trigger expire_task_handoff after update of assignee_id,assignee_ids,archived_at or delete on public.tasks
  for each row execute function employee_removal.end_task_handoff();

-- Record only handoffs through the existing locked, version-checked admin
-- workflow. Deactivation alone does not activate the recipient's permission.
do $install$
declare
  definition text:=pg_get_functiondef('public.admin_employee_handoff(uuid,text,uuid,uuid)'::regprocedure);
  anchor text:='then raise exception ''Task transfer failed''; end if;';
begin
  if array_length(string_to_array(definition,anchor),1)<>2 then
    raise exception 'Unexpected handoff implementation';
  end if;
  execute replace(definition,anchor,anchor || $capture$
    insert into employee_removal.task_handoffs(task_id,recipient,departing,source)
    select t.id,p_tasks_to,p_employee,'admin_handoff'
    from public.tasks t join employee_removal.task_recipients r on r.recipient=p_tasks_to
    where t.id=any(task_ids) and t.assignee_id=p_tasks_to
      and not exists (select from unnest(t.assignee_ids) x where x<>p_tasks_to);
$capture$);
end $install$;

create function employee_removal.task_removal_ref(t public.tasks)
returns uuid language sql stable set search_path='' as $$
  select h.handoff_id
  from employee_removal.task_handoffs h
  join employee_removal.task_recipients r on r.recipient=h.recipient
  join employee_removal.accounts a on a.employee_id=h.departing
  join public.profiles p on p.id=h.recipient and p.is_active and p.emp_index=r.recipient_index
  where h.task_id=t.id and h.ended_at is null and h.recipient=auth.uid()
    and t.assignee_id=h.recipient
    and not exists (select from unnest(t.assignee_ids) x where x<>h.recipient)
    and public.handoff_open_task(t.status,t.archived_at)
    and lower(trim(t.status)) not in ('approved','done')
    and coalesce(t.crm_workflow_kind,'') in ('','CONTACT_DISCUSSION')
    and not public.is_mq20_profile(h.recipient)
    and not exists (select from public.tasks child where child.parent_task_id=t.id)
    and not exists (select from public.user_permissions u where u.user_id=p.id
      and (u.disabled_features ? 'task_delete' or u.disabled_pages ? 'tasks'))
    and not exists (select from public.role_permissions u where u.role in (p.role,'DEPT_'||p.department_id)
      and (u.disabled_features ? 'task_delete' or u.disabled_pages ? 'tasks'))
$$;
revoke all on function employee_removal.task_removal_ref(public.tasks) from public,anon,authenticated,service_role;

-- Add the reference only to full active details. This security-definer list
-- must also honor the archive bin filter used by direct task reads.
do $projection$
declare
  definition text:=pg_get_functiondef('public.list_accessible_tasks_secure()'::regprocedure);
  anchor text:='''card_people'',task_cards.people(t),''can_open_task'',not public.is_mq20_profile(auth.uid())';
  projection text:='from task_cards.details() item join public.tasks t on t.id=(item->>''id'')::uuid';
begin
  if array_length(string_to_array(definition,anchor),1)<>2
    or array_length(string_to_array(definition,projection),1)<>2 then
    raise exception 'Unexpected task projection';
  end if;
  definition:=replace(definition,projection,projection ||
    ' and (t.archived_at is null or archive_recovery.visible(t.id,t.archived_at))');
  execute replace(definition,anchor,anchor || ',''transfer_removal_id'',employee_removal.task_removal_ref(t)');
end $projection$;

create function public.remove_transferred_task(p_task_id uuid,p_handoff uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  task public.tasks%rowtype;
  archived timestamptz;
begin
  perform 1 from employee_removal.task_recipients r join public.profiles p on p.id=r.recipient
    where r.recipient=actor and p.is_active and p.emp_index=r.recipient_index for share;
  if not found or p_handoff is null then
    raise exception 'Task removal denied' using errcode='42501';
  end if;
  select * into task from public.tasks where id=p_task_id for update;
  if not found or employee_removal.task_removal_ref(task) is distinct from p_handoff
     or public.can_access_task(p_task_id,actor) is not true then
    raise exception 'Task removal denied' using errcode='42501';
  end if;
  update public.tasks set archived_at=clock_timestamp() where id=p_task_id and archived_at is null
    returning archived_at into strict archived;
  insert into archive_recovery.removals(task_id,archived_at,removed_by)
    values (p_task_id,archived,actor);
  return true;
end $$;
revoke all on function public.remove_transferred_task(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.remove_transferred_task(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
