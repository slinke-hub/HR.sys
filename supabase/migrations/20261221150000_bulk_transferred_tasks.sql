-- Bulk removal is limited to reviewed transfers, even when another
-- handoff qualifies for the individual action.
begin;
set local lock_timeout='5s';
do $projection$
declare
  definition text:=pg_get_functiondef('public.list_accessible_tasks_secure()'::regprocedure);
  anchor text:='''transfer_removal_id'',employee_removal.task_removal_ref(t)';
begin
  if array_length(string_to_array(definition,anchor),1)<>2
     or position('can_bulk_remove_transfer' in definition)>0 then
    raise exception 'Unexpected task projection';
  end if;
  execute replace(definition,anchor,anchor || $flag$,
    'can_bulk_remove_transfer',exists(
      select from employee_removal.task_handoffs h where h.task_id=t.id
        and h.recipient=auth.uid() and h.ended_at is null and h.source='reviewed_batch'
    )$flag$);
end $projection$;

create function public.remove_transferred_tasks(p_items jsonb)
returns integer language plpgsql security definer set search_path='' as $bulk$
declare
  item record;
  actor uuid:=auth.uid();
  removed integer:=0;
begin
  if actor is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Invalid selection' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 46 or
     (select count(distinct x.task_id) from jsonb_to_recordset(p_items) x(task_id uuid))
       <>jsonb_array_length(p_items) then
    raise exception 'Invalid selection' using errcode='22023';
  end if;
  -- Lock tasks in a consistent order via the existing single-task operation.
  -- Propagate every error to roll back the entire selection.
  for item in select * from jsonb_to_recordset(p_items) x(task_id uuid,handoff_id uuid) order by task_id loop
    if not exists(select from employee_removal.task_handoffs h
      where h.handoff_id=item.handoff_id and h.task_id=item.task_id
        and h.recipient=actor and h.ended_at is null and h.source='reviewed_batch') then
      raise exception 'Task removal denied' using errcode='42501';
    end if;
    if public.remove_transferred_task(item.task_id,item.handoff_id) is not true then
      raise exception 'Task removal denied' using errcode='42501';
    end if;
    removed:=removed+1;
  end loop;
  return removed;
end $bulk$;
revoke all on function public.remove_transferred_tasks(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.remove_transferred_tasks(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
