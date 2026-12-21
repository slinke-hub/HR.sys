-- Synthetic staging test only. All records and removals roll back.
begin;
set local statement_timeout='35s';
do $setup$
declare
  manager uuid:=gen_random_uuid(); former uuid:=gen_random_uuid();
  person uuid:=gen_random_uuid(); colleague uuid:=gen_random_uuid();
  preview jsonb; batch jsonb; separate jsonb;
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid'
    from unnest(array[manager,former,person,colleague]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Synthetic transfer',case when id=manager then 'ADMIN' else 'EMPLOYEE' end,true,'Administrative Assistant'
    from unnest(array[manager,former,person,colleague]) id;
  insert into employee_removal.task_recipients select id,emp_index from public.profiles where id=person;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    select 'Administrative','Bulk '||g,manager,manager,former,array[former],'todo' from generate_series(1,47) g;
  preview:=public.admin_employee_handoff(former);
  perform public.admin_employee_handoff(former,preview->>'snapshot',person);
  preview:=public.admin_remove_employee(former);
  perform public.admin_remove_employee(former,preview->>'snapshot');
  update employee_removal.task_handoffs h set source='reviewed_batch'
    from public.tasks t where h.recipient=person and h.task_id=t.id and t.title<>'Bulk 47';
  perform set_config('request.jwt.claim.sub',person::text,true);
  select jsonb_agg(jsonb_build_object('task_id',x->>'id','handoff_id',x->>'transfer_removal_id') order by x->>'id')
    into batch from public.list_accessible_tasks_secure() x
    where x->>'can_bulk_remove_transfer'='true' and x->>'transfer_removal_id' is not null;
  select jsonb_build_object('task_id',x->>'id','handoff_id',x->>'transfer_removal_id')
    into strict separate from public.list_accessible_tasks_secure() x
    where x->>'can_bulk_remove_transfer'='false' and x->>'transfer_removal_id' is not null;
  if jsonb_array_length(batch) is distinct from 46 then raise exception 'Wrong eligible count'; end if;
  perform set_config('test.bulk',jsonb_build_object('manager',manager,'person',person,
    'other',colleague,'items',batch,'separate',separate)::text,true);
end $setup$;
set local role authenticated;
do $checks$
declare
  d jsonb:=current_setting('test.bulk')::jsonb;
  batch jsonb:=d->'items';
  pair jsonb:=jsonb_build_array(batch->0,batch->1);
  invalid jsonb;
begin
  if has_function_privilege('anon','public.remove_transferred_tasks(jsonb)','execute')
    then raise exception 'Anonymous execution'; end if;
  perform set_config('request.jwt.claim.sub',d->>'other',true);
  begin
    perform public.remove_transferred_tasks(batch);
    raise exception 'Wrong recipient allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',d->>'person',true);
  foreach invalid in array array['[]'::jsonb,pair||pair,batch||(d->'separate')] loop
    begin
      perform public.remove_transferred_tasks(invalid);
      raise exception 'Invalid count or duplicate accepted';
    exception when invalid_parameter_value then null; end;
  end loop;
  begin
    perform public.remove_transferred_tasks(pair||(d->'separate'));
    raise exception 'Unreviewed task accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.remove_transferred_tasks(jsonb_set(pair,'{1,handoff_id}',to_jsonb(gen_random_uuid())));
    raise exception 'Stale handoff accepted';
  exception when insufficient_privilege then null; end;
  begin
    if public.remove_transferred_tasks(pair)<>2 then raise exception 'Subset failed'; end if;
    raise sqlstate 'P4001';
  exception when sqlstate 'P4001' then null; end;
  if public.remove_transferred_tasks(batch)<>46 then raise exception 'Batch failed'; end if;
  if exists(select from public.list_accessible_tasks_secure() x where x->>'can_bulk_remove_transfer'='true')
     or public.get_task_secure((d->'separate'->>'task_id')::uuid) is null then
    raise exception 'Unexpected visible tasks';
  end if;
  perform set_config('request.jwt.claim.sub',d->>'manager',true);
  if (select count(*) from public.admin_archive_bin() b join jsonb_to_recordset(batch) x(task_id uuid)
      on x.task_id=b.task_id)<>46 then raise exception 'Missing recovery records'; end if;
end $checks$;
reset role;
select 'PASS' as bulk_transfer_tests;
rollback;
