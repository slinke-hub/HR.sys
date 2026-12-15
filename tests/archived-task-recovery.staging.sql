-- Synthetic staging test only. No changes survive this transaction.
begin;
set local statement_timeout='12s';
do $setup$
declare
  admin_id uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid();
  archived uuid; active_id uuid; stamp timestamptz:=now();
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(array[admin_id,staff,inactive]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Archive test fixture',case when id=staff then 'EMPLOYEE' else 'ADMIN' end,id<>inactive,'Administrative Assistant'
    from unnest(array[admin_id,staff,inactive]) id on conflict(id) do update set
    full_name=excluded.full_name,role=excluded.role,is_active=excluded.is_active,job_title=excluded.job_title;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status,archived_at)
    values ('Administrative','Synthetic archive test',admin_id,admin_id,staff,array[staff],'completed',stamp) returning id into archived;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Synthetic active task',admin_id,admin_id,staff,array[staff],'todo') returning id into active_id;
  perform set_config('test.archive_data',jsonb_build_object('admin',admin_id,'staff',staff,'inactive',inactive,
    'archived',archived,'active',active_id,'stamp',stamp)::text,true);
end $setup$;
set local role authenticated;
do $checks$
declare
  d jsonb:=current_setting('test.archive_data')::jsonb; task uuid:=(d->>'archived')::uuid;
  stamp timestamptz:=(d->>'stamp')::timestamptz; removal uuid; who text;
begin
  if has_schema_privilege(current_user,'archive_recovery','usage') then raise exception 'Direct write permitted'; end if;
  foreach who in array array['staff','inactive'] loop
    perform set_config('request.jwt.claim.sub',d->>who,true);
    begin
      perform public.admin_change_archived_task(task,stamp,'delete');
      raise exception 'Unauthorized deletion';
    exception when insufficient_privilege then null; end;
    begin
      perform public.admin_archive_bin();
      raise exception 'Unauthorized recovery list';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',d->>'admin',true);
  if not exists(select 1 from public.tasks where id=task) then raise exception 'Admin fixture not visible'; end if;
  begin
    perform public.admin_change_archived_task((d->>'active')::uuid,stamp,'delete');
    raise exception 'Active task accepted';
  exception when no_data_found then null; end;
  begin
    perform public.admin_change_archived_task(task,stamp+interval '1 day','delete');
    raise exception 'Wrong archive version accepted';
  exception when no_data_found then null; end;
  removal:=public.admin_change_archived_task(task,stamp,'delete');
  if exists(select 1 from public.tasks where id=task) or not exists(
      select 1 from public.admin_archive_bin() where removal_id=removal and task_id=task)
    then raise exception 'Archive visibility failed'; end if;
  begin
    perform public.admin_change_archived_task(task,stamp,'delete');
    raise exception 'Duplicate deletion';
  exception when no_data_found then null; end;
  perform set_config('request.jwt.claim.sub',d->>'staff',true);
  if exists(select 1 from public.tasks where id=task) then raise exception 'Staff can see removed row'; end if;
  begin
    perform public.admin_change_archived_task(task,stamp,'restore',removal);
    raise exception 'Unauthorized restoration';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',d->>'admin',true);
  begin
    perform public.admin_change_archived_task(task,stamp,'restore',gen_random_uuid());
    raise exception 'Stale recovery token accepted';
  exception when no_data_found then null; end;
  perform public.admin_change_archived_task(task,stamp,'restore',removal);
  if not exists(select 1 from public.tasks where id=task and archived_at=stamp and status='completed')
      or exists(select 1 from public.admin_archive_bin() where task_id=task)
    then raise exception 'Restoration failed'; end if;
end $checks$;
reset role;
select count(*)=1 as audit_ok,not has_function_privilege('anon','public.admin_archive_bin()','execute') as anonymous_denied
from archive_recovery.removals where task_id=(current_setting('test.archive_data')::jsonb->>'archived')::uuid and restored_by=removed_by;
rollback;
