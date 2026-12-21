-- Synthetic staging only. No user, task, notification or snapshot survives.
begin;
set local statement_timeout='30s';
do $seed$
declare
  ids uuid[]:=array(select gen_random_uuid() from generate_series(1,6));
  item uuid; finished uuid;
begin
  if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid')
    then raise exception 'Requires security staging'; end if;
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(ids) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Follow-up fixture',case n when 1 then 'ADMIN' when 2 then 'SUPERVISOR'
      when 5 then 'MANAGER' else 'EMPLOYEE' end,true,'Administrative Assistant'
      from unnest(ids) with ordinality x(id,n);
  insert into public.user_permissions(user_id,allowed_pages)
    select id,'["tasks","archived_tasks"]'::jsonb from unnest(ids) id
    on conflict(user_id) do update set allowed_pages=excluded.allowed_pages;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,watchers,status,due_date)
    values('Administrative','Weekly test',ids[1],ids[2],ids[3],array[ids[3],ids[4]],array[ids[5]],'todo',
      (now() at time zone 'Asia/Riyadh')::date-2) returning id into item;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status)
    values('Administrative','Completed test',ids[1],ids[2],ids[3],array[ids[3]],'completed') returning id into finished;
  perform task_followup.snapshot();
  perform task_followup.snapshot();
  perform set_config('test.follow',jsonb_build_object('people',ids,'task',item,'closed',finished)::text,true);
end $seed$;
set local role authenticated;
do $checks$
declare
  fixture jsonb:=current_setting('test.follow')::jsonb;
  ids uuid[]:=array(select jsonb_array_elements_text(fixture->'people')::uuid);
  item uuid:=(fixture->>'task')::uuid;
  recipients uuid[]:=ids[3:4];
  today date:=(now() at time zone 'Asia/Riyadh')::date;
  token uuid; state jsonb; i int;
begin
  if has_function_privilege('anon','public.task_follow_up_state(uuid[],date,boolean)','execute')
    or has_schema_privilege('authenticated','task_followup','usage') then raise exception 'Excess grants'; end if;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  if public.task_follow_up_state(array[item],today-1)->item::text->>'snapshot' is distinct from 'overdue'
    then raise exception 'Sunday snapshot missing'; end if;
  begin
    perform public.save_task_follow_up((fixture->>'closed')::uuid,null,array[ids[3]],'save','Closed',today);
    raise exception 'Closed task edited';
  exception when insufficient_privilege then null; end;
  for i in 3..6 loop
    perform set_config('request.jwt.claim.sub',ids[i]::text,true);
    if public.task_follow_up_state(array[item])<>'{}' then raise exception 'Unexpected report access'; end if;
    begin
      perform public.save_task_follow_up(item,null,recipients,'request','Forbidden',today);
      raise exception 'Unauthorized request';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  token:=public.save_task_follow_up(item,null,recipients,'save','Check progress',today);
  begin
    perform public.save_task_follow_up(item,null,recipients,'request','Stale',today);
    raise exception 'Stale update accepted';
  exception when raise_exception then if sqlerrm<>'Follow-up changed' then raise; end if; end;
  token:=public.save_task_follow_up(item,token,recipients,'request','Check progress',today);
  begin
    perform public.save_task_follow_up(item,token,recipients,'request','Duplicate',today);
    raise exception 'Duplicate request accepted';
  exception when raise_exception then if sqlerrm<>'Update already requested' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',ids[5]::text,true);
  begin
    perform public.save_task_follow_up(item,token,recipients,'reply','Forbidden',null,'other');
    raise exception 'Watcher answered';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',ids[4]::text,true);
  state:=public.task_follow_up_state(array[item],null,true)->item::text;
  if state->>'step' is distinct from 'Check progress' then raise exception 'No assignee prompt'; end if;
  token:=public.save_task_follow_up(item,token,recipients,'reply','Waiting',null,'client');
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  state:=public.task_follow_up_state(array[item])->item::text;
  if state->>'reason' is distinct from 'client' or state->>'progress' is distinct from 'Waiting'
    then raise exception 'Missing update'; end if;
end $checks$;
reset role;
do $verify$
declare
  fixture jsonb:=current_setting('test.follow')::jsonb;
  item uuid:=(fixture->>'task')::uuid;
  ids uuid[]:=array(select jsonb_array_elements_text(fixture->'people')::uuid);
begin
  if (select count(distinct user_id) from public.notifications where task_id=item and
       event_type='task_follow_up_request' and user_id=any(ids[3:4]) and push_sent_at is not null)<>2
     or (select count(*) from public.notifications where task_id=item and event_type like 'task_follow_up_%')<>3
     or not exists(select from public.notifications where task_id=item and event_type='task_follow_up_reply' and user_id=ids[2])
    then raise exception 'Incorrect notifications'; end if;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  update public.user_permissions set disabled_features='["reports"]' where user_id=ids[2];
  if public.task_follow_up_state(array[item])<>'{}' then raise exception 'Report opt-out ignored'; end if;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  update public.tasks set assignee_id=ids[6],assignee_ids=array[ids[6]] where id=item;
  if exists(select from task_followup.entries where task_id=item) then raise exception 'Stale state survived'; end if;
end $verify$;
select 'PASS' as follow_up_tests;
rollback;
