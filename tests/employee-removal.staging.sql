-- Synthetic staging fixtures only. All account and history changes roll back.
begin;
set local statement_timeout='12s';
do $setup$
declare
  admin_id uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
  locked uuid:=gen_random_uuid(); recipient uuid:=gen_random_uuid();
  task uuid; history uuid; client uuid; deal uuid;
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(array[admin_id,staff,locked,recipient]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Removal fixture',case when id=admin_id then 'ADMIN' else 'EMPLOYEE' end,id<>locked,
      case when id=recipient then 'Sales Employee' else 'Administrative Assistant' end
    from unnest(array[admin_id,staff,locked,recipient]) id on conflict(id) do update set
      full_name=excluded.full_name,role=excluded.role,is_active=excluded.is_active,job_title=excluded.job_title;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','Removal fixture',admin_id,admin_id,staff,array[staff],'todo') returning id into task;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values ('Administrative','History fixture',staff,admin_id,staff,array[staff],'completed') returning id into history;
  insert into public.task_comments(task_id,user_id,content) values(history,staff,'Keep this history');
  update public.tasks set archived_at=now() where id=history;
  insert into public.contracts(employee_id,is_archived) values(staff,false);
  insert into public.crm_clients(name) values ('Removal fixture') returning id into client;
  insert into public.crm_deals(title,client_id,created_by,assigned_to,assignee_ids,stage,first_contact_date,contact_method)
    values ('Removal fixture',client,admin_id,staff,array[staff],'LEAD',current_date,'Phone') returning id into deal;
  perform set_config('test.removal_data',jsonb_build_object('admin',admin_id,'staff',staff,'locked',locked,
    'recipient',recipient,'archive',history,'task',task,'deal',deal)::text,true);
end $setup$;
set local role authenticated;
do $checks$
declare
  d jsonb:=current_setting('test.removal_data')::jsonb;
  staff uuid:=(d->>'staff')::uuid; locked uuid:=(d->>'locked')::uuid; recipient uuid:=(d->>'recipient')::uuid;
  preview jsonb; result jsonb;
begin
  perform set_config('request.jwt.claim.sub',d->>'recipient',true);
  begin
    perform public.admin_remove_employee(staff);
    raise exception 'Staff access allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_removed_employee_ids();
    raise exception 'Removal list exposed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',d->>'admin',true);
  begin
    perform public.admin_remove_employee((d->>'admin')::uuid);
    raise exception 'Self removal allowed';
  exception when insufficient_privilege then null; end;
  if (public.archive_and_delete_employee(staff)->>'success') is distinct from 'false' then
    raise exception 'Legacy call allowed'; end if;
  preview:=public.admin_remove_employee(staff);
  if not (preview @> '{"tasks":1,"deals":1,"contracts":1}'::jsonb) then raise exception 'Preview mismatch'; end if;
  begin
    perform public.admin_remove_employee(staff,'stale',recipient,recipient);
    raise exception 'Stale removal succeeded';
  exception when sqlstate 'P1001' then null; end;
  begin
    perform public.admin_remove_employee(staff,preview->>'snapshot');
    raise exception 'Missing recipient accepted';
  exception when sqlstate 'P1002' then null; end;
  result:=public.admin_remove_employee(staff,preview->>'snapshot',recipient,recipient);
  if not (result @> '{"removed":true,"archived_contracts":1}'::jsonb) then raise exception 'Removal failed'; end if;
  preview:=public.admin_remove_employee(locked);
  perform public.admin_remove_employee(locked,preview->>'snapshot');
  if not (public.admin_removed_employee_ids() @> array[staff,locked]) then raise exception 'Missing list entry'; end if;
  begin
    perform public.admin_remove_employee(staff);
    raise exception 'Repeated removal allowed';
  exception when no_data_found then null; end;
end $checks$;
reset role;
do $verify$
declare
  d jsonb:=current_setting('test.removal_data')::jsonb;
  staff uuid:=(d->>'staff')::uuid; locked uuid:=(d->>'locked')::uuid; recipient uuid:=(d->>'recipient')::uuid;
  history uuid:=(d->>'archive')::uuid;
begin
  if (select count(*) from public.profiles p join auth.users a on a.id=p.id
      where p.id in (staff,locked) and p.is_active=false and a.banned_until>now())<>2
    then raise exception 'Account lock failed'; end if;
  if not exists(select from public.tasks where id=history and archived_at=now() and assignee_id=staff and created_by=staff)
     or not exists(select from public.task_comments where task_id=history and user_id=staff and content='Keep this history')
     or not exists(select from public.task_activity where task_id=history)
    then raise exception 'Lost history'; end if;
  if not exists(select from public.contracts where former_employee_email=staff::text||'@example.invalid'
                and employee_id is null and is_archived and archived_by=(d->>'admin')::uuid)
    then raise exception 'Contract archival failed'; end if;
  if not exists(select from public.tasks where id=(d->>'task')::uuid and assignee_id=recipient)
     or not exists(select from public.crm_deals where id=(d->>'deal')::uuid and assigned_to=recipient)
    then raise exception 'Transfer failed'; end if;
  begin
    update public.profiles set is_active=true where id=locked;
    raise exception 'Removed user unlocked';
  exception when check_violation then if sqlerrm<>'Account has been removed' then raise; end if; end;
end $verify$;
select 'PASS removal, locks, handoff, contracts, archived history, access checks' as tests;
rollback;
