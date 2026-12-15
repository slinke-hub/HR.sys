-- One transaction per confirmed selection. No change to tasks or their children.
begin;
set local lock_timeout='4s';

create function public.admin_delete_archived_tasks(p_items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  actor uuid := archive_recovery.require_admin();
  removed integer;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Expected an archive selection' using errcode='22023';
  end if;
  if jsonb_array_length(p_items)=0 then
    raise exception 'Select at least one archived task' using errcode='22023';
  end if;

  -- Lock in a consistent order. The unique open-removal index handles
  -- duplicate selections and simultaneous deletes. A mismatch rolls back
  -- the entire batch, including any successfully inserted removal records.
  with locked as materialized (
    select t.id,t.archived_at
    from jsonb_to_recordset(p_items) as input(task_id uuid,archived_at timestamptz)
    join public.tasks t on t.id=input.task_id and t.archived_at=input.archived_at
    where t.archived_at is not null
    order by t.id for update of t
  )
  insert into archive_recovery.removals(task_id,archived_at,removed_by)
    select id,archived_at,actor from locked
    on conflict do nothing;
  get diagnostics removed=row_count;
  if removed<>jsonb_array_length(p_items) then
    raise exception 'Archive selection changed. Refresh and retry.' using errcode='P0002';
  end if;
  return removed;
end $$;
revoke all on function public.admin_delete_archived_tasks(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_delete_archived_tasks(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
