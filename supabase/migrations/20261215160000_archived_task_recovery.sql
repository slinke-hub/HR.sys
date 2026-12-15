-- A recoverable archive deletion never writes to the task or its children.
begin;
set local lock_timeout = '4s';
create schema archive_recovery;
revoke all on schema archive_recovery from public,anon,authenticated,service_role;
create table archive_recovery.removals (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  archived_at timestamptz not null,
  removed_by uuid not null,
  removed_at timestamptz not null default clock_timestamp(),
  restored_by uuid,
  restored_at timestamptz,
  check ((restored_by is null) = (restored_at is null))
);
create unique index one_open_removal on archive_recovery.removals(task_id,archived_at)
  where restored_at is null;
alter table archive_recovery.removals enable row level security;
revoke all on archive_recovery.removals from public,anon,authenticated,service_role;

create function archive_recovery.visible(p_task uuid,p_archived timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists(select 1 from archive_recovery.removals r
    where r.task_id=p_task and r.archived_at=p_archived and r.restored_at is null)
$$;
revoke all on function archive_recovery.visible(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function archive_recovery.visible(uuid,timestamptz) to authenticated;

-- Combine with existing visibility rules. Never grant access to another task.
create policy archived_task_not_removed on public.tasks as restrictive for select to authenticated
  using (archived_at is null or archive_recovery.visible(id,archived_at));

create function archive_recovery.require_admin() returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  perform 1 from public.profiles p
    where p.id=actor and p.is_active and public.is_task_admin(p.id) for share;
  if not found then raise exception 'Active task administrator required' using errcode='42501'; end if;
  return actor;
end $$;
revoke all on function archive_recovery.require_admin() from public,anon,authenticated,service_role;

create function public.admin_archive_bin()
returns table(removal_id uuid,task_id uuid,title text,title_i18n jsonb,archived_at timestamptz,removed_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  perform archive_recovery.require_admin();
  return query select r.id,t.id,t.title::text,t.title_i18n,t.archived_at,r.removed_at
    from archive_recovery.removals r join public.tasks t on t.id=r.task_id and t.archived_at=r.archived_at
    where r.restored_at is null order by r.removed_at desc,r.id;
end $$;

-- Require the exact archive instance for removal and the exact removal ID
-- for restoration, so concurrent or stale dialogs cannot change a newer cycle.
create function public.admin_change_archived_task(
  p_task_id uuid,p_archived_at timestamptz,p_action text,p_removal_id uuid default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=archive_recovery.require_admin(); changed uuid;
begin
  perform 1 from public.tasks t where t.id=p_task_id and t.archived_at=p_archived_at for update;
  if not found then raise exception 'Archived task unavailable' using errcode='P0002'; end if;
  if p_action='delete' and p_removal_id is null then
    insert into archive_recovery.removals(task_id,archived_at,removed_by)
      values(p_task_id,p_archived_at,actor)
      on conflict do nothing returning id into changed;
  elsif p_action='restore' and p_removal_id is not null then
    update archive_recovery.removals set restored_by=actor,restored_at=clock_timestamp()
      where id=p_removal_id and task_id=p_task_id and archived_at=p_archived_at and restored_at is null
      returning id into changed;
  else
    raise exception 'Invalid archive action' using errcode='22023';
  end if;
  if changed is null then raise exception 'Archive changed. Refresh and retry.' using errcode='P0002'; end if;
  return changed;
end $$;

revoke all on function public.admin_archive_bin(),public.admin_change_archived_task(uuid,timestamptz,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.admin_archive_bin(),public.admin_change_archived_task(uuid,timestamptz,text,uuid)
  to authenticated;
notify pgrst,'reload schema';
commit;
