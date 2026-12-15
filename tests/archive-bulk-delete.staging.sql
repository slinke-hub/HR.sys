-- Synthetic staging test only. No changes survive this transaction.
begin;
set local statement_timeout='12s';
do $setup$
declare
  admin_id uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid();
  second_id uuid; archived uuid; active_id uuid; stamp timestamptz:=now();
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(array[admin_id,staff,inactive]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Archive test fixture',case when id=staff then 'EMPLOYEE' else 'ADMIN' end,id<>inactive,'Administrative Assistant'
    from unnest(array[admin_id,staff,inactive]) id on conflict(id) do update set
    full_name=excluded.full_name,role=excluded.role,is_active=excluded.is_active,job_title=excluded.job_title;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status,archived_at)
    values ('Administrative','Synthetic archive test',admin_id,admin_id,staff,array[staff],'completed',stamp) returning id into archived;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status,archived_at)
    values ('Administrative','Second archive test',admin_id,admin_id,staff,array[staff],'completed',stamp) returning id into second_id;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Synthetic active task',admin_id,admin_id,staff,array[staff],'todo') returning id into active_id;
  perform set_config('test.archive_data',jsonb_build_object('admin',admin_id,'staff',staff,'inactive',inactive,
    'archived',archived,'second',second_id,'active',active_id,'stamp',stamp)::text,true);
end $setup$;
set local role authenticated;
do $checks$
declare
  d jsonb:=current_setting('test.archive_data')::jsonb;
  first_id uuid:=(d->>'archived')::uuid; second_id uuid:=(d->>'second')::uuid;
  stamp timestamptz:=(d->>'stamp')::timestamptz;
  a jsonb:=jsonb_build_object('task_id',first_id,'archived_at',stamp);
  b jsonb:=jsonb_build_object('task_id',second_id,'archived_at',stamp);
  batch jsonb:=jsonb_build_array(a,b); who text; invalid jsonb; token uuid;
begin
  foreach who in array array['staff','inactive'] loop
    perform set_config('request.jwt.claim.sub',d->>who,true);
    begin
      perform public.admin_delete_archived_tasks(batch);
      raise exception 'Unauthorized batch succeeded';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',d->>'admin',true);
  begin
    perform public.admin_delete_archived_tasks('[]');
    raise exception 'Empty batch succeeded';
  exception when invalid_parameter_value then null; end;
  foreach invalid in array array[a, b||jsonb_build_object('task_id',d->>'active'),
      b||jsonb_build_object('archived_at',stamp-interval '1 day'), '{}'::jsonb] loop
    begin
      perform public.admin_delete_archived_tasks(jsonb_build_array(a,invalid));
      raise exception 'Invalid selection accepted';
    exception when no_data_found then null; end;
    if (select count(*) from public.tasks where id in (first_id,second_id))<>2 then
      raise exception 'Partial deletion'; end if;
  end loop;
  if public.admin_delete_archived_tasks(batch)<>2 then raise exception 'Incorrect count'; end if;
  if exists(select 1 from public.tasks where id in (first_id,second_id))
    or (select count(*) from public.admin_archive_bin() where task_id in (first_id,second_id))<>2
    then raise exception 'Recovery list mismatch'; end if;
  select removal_id into strict token from public.admin_archive_bin() where task_id=first_id;
  perform public.admin_change_archived_task(first_id,stamp,'restore',token);
  begin
    perform public.admin_delete_archived_tasks(batch);
    raise exception 'Already deleted selection succeeded';
  exception when no_data_found then null; end;
  if not exists(select 1 from public.tasks where id=first_id)
    or exists(select 1 from public.tasks where id=second_id)
    then raise exception 'Recovery or conflict rollback failed'; end if;
end $checks$;
reset role;
select count(*)=2 as both_logged,count(restored_by)=1 as one_restored,
  not has_function_privilege('anon','public.admin_delete_archived_tasks(jsonb)','execute') as anonymous_denied
from archive_recovery.removals where removed_by=(current_setting('test.archive_data')::jsonb->>'admin')::uuid;
rollback;
