-- Isolated staging only. No fixture or elevation survives the transaction.
begin;
set local statement_timeout='20s';
do $setup$
declare
  manager uuid:=gen_random_uuid(); former uuid:=gen_random_uuid();
  recipient uuid:=gen_random_uuid(); colleague uuid:=gen_random_uuid();
  eligible uuid; normal uuid; reassigned uuid; shared uuid; locked uuid; handoff uuid;
  preview jsonb;
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid'
    from unnest(array[manager,former,recipient,colleague]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Synthetic transfer',case when id=manager then 'ADMIN' else 'EMPLOYEE' end,true,'Administrative Assistant'
    from unnest(array[manager,former,recipient,colleague]) id;
  insert into employee_removal.task_recipients select id,emp_index from public.profiles where id=recipient;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Handoff',manager,manager,former,array[former],'todo') returning id into eligible;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Direct',former,manager,recipient,array[recipient],'todo') returning id into normal;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Return',manager,manager,former,array[former],'todo') returning id into reassigned;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Shared',manager,manager,former,array[former,colleague],'todo') returning id into shared;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Closed',manager,manager,former,array[former],'todo') returning id into locked;
  preview:=public.admin_employee_handoff(former);
  perform public.admin_employee_handoff(former,preview->>'snapshot',recipient);
  perform set_config('request.jwt.claim.sub',recipient::text,true);
  if (public.get_task_secure(eligible)->>'transfer_removal_id') is not null then
    raise exception 'Deactivation alone authorized removal';
  end if;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  preview:=public.admin_remove_employee(former);
  perform public.admin_remove_employee(former,preview->>'snapshot');
  update public.tasks set assignee_id=colleague,assignee_ids=array[colleague] where id=reassigned;
  update public.tasks set assignee_id=recipient,assignee_ids=array[recipient] where id=reassigned;
  update public.tasks set status='completed' where id=locked;
  perform set_config('request.jwt.claim.sub',recipient::text,true);
  handoff:=(public.get_task_secure(eligible)->>'transfer_removal_id')::uuid;
  if handoff is null or exists(select from public.list_accessible_tasks_secure() x
     where (x->>'id')::uuid in (normal,reassigned,shared,locked) and x->>'transfer_removal_id' is not null)
    then raise exception 'Incorrect task eligibility'; end if;
  perform set_config('test.transfer',jsonb_build_object('manager',manager,'person',recipient,
    'other',colleague,'eligible',eligible,'direct',normal,'ref',handoff)::text,true);
end $setup$;
set local role authenticated;
do $checks$
declare
  d jsonb:=current_setting('test.transfer')::jsonb;
  target uuid:=(d->>'eligible')::uuid; ref uuid:=(d->>'ref')::uuid;
  removal uuid; stamp timestamptz;
begin
  if has_schema_privilege(current_user,'employee_removal','usage')
     or has_function_privilege('anon','public.remove_transferred_task(uuid,uuid)','execute')
     then raise exception 'Excess privilege'; end if;
  perform set_config('request.jwt.claim.sub',d->>'other',true);
  begin
    perform public.remove_transferred_task(target,ref);
    raise exception 'Wrong user authorized';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',d->>'person',true);
  begin
    perform public.remove_transferred_task((d->>'direct')::uuid,ref);
    raise exception 'Ordinary task authorized';
  exception when insufficient_privilege then null; end;
  begin
    perform public.remove_transferred_task(target,gen_random_uuid());
    raise exception 'Stale reference accepted';
  exception when insufficient_privilege then null; end;
  if public.remove_transferred_task(target,ref) is not true then raise exception 'Removal failed'; end if;
  if exists(select from public.tasks where id=target) then raise exception 'Task still visible'; end if;
  if public.get_task_secure(target) is not null or exists(
    select from public.list_accessible_tasks_secure() x where x->>'id'=target::text
  ) then raise exception 'Removed task still available through task services'; end if;
  begin
    perform public.remove_transferred_task(target,ref);
    raise exception 'Already removed task accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',d->>'manager',true);
  select removal_id,archived_at into strict removal,stamp from public.admin_archive_bin() where task_id=target;
  perform public.admin_change_archived_task(target,stamp,'restore',removal);
  if not exists(select from public.tasks where id=target and archived_at=stamp and status='todo')
    then raise exception 'Restoration failed'; end if;
end $checks$;
reset role;
select 'PASS' as transferred_task_tests;
rollback;
