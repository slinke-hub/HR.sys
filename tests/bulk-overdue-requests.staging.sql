-- Bulk reminders, synthetic staging only. Always roll back.
begin;
set local statement_timeout='30s';
do $seed$
declare
  ids uuid[]:=array(select gen_random_uuid() from generate_series(1,5));
  today date:=(now() at time zone 'Asia/Riyadh')::date;
  a uuid; b uuid; c uuid;
begin
  if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid')
    then raise exception 'Requires security staging'; end if;
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(ids) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Bulk fixture',case n when 1 then 'ADMIN' when 2 then 'MANAGER'
      when 5 then 'MANAGER' else 'EMPLOYEE' end,true,'Administrative Assistant'
      from unnest(ids) with ordinality x(id,n);
  insert into public.user_permissions(user_id,allowed_pages)
    select id,'["tasks"]'::jsonb from unnest(ids) id
    on conflict(user_id) do update set allowed_pages=excluded.allowed_pages;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status,due_date)
    values('Administrative','Shared',ids[1],ids[2],ids[3],ids[3:4],'todo',today-2) returning id into a;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status,due_date)
    values('Administrative','Single',ids[1],ids[2],ids[3],array[ids[3]],'todo',today-1) returning id into b;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,status,due_date)
    values('Administrative','Due today',ids[1],ids[2],ids[3],array[ids[3]],'todo',today) returning id into c;
  insert into task_followup.entries(task_id,next_step,follow_on) values(a,'Existing plan',today-1);
  perform set_config('test.batch',jsonb_build_object('people',ids,'a',a,'b',b,'c',c)::text,true);
end $seed$;
set local role authenticated;
do $checks$
declare
  fixture jsonb:=current_setting('test.batch')::jsonb;
  ids uuid[]:=array(select jsonb_array_elements_text(fixture->'people')::uuid);
  a uuid:=(fixture->>'a')::uuid; b uuid:=(fixture->>'b')::uuid; c uuid:=(fixture->>'c')::uuid;
  today date:=(now() at time zone 'Asia/Riyadh')::date;
  items jsonb; preview jsonb; changed jsonb; state jsonb;
begin
  if has_function_privilege('anon','public.bulk_overdue_requests(jsonb,boolean,text,date)','execute')
    then raise exception 'Excess grants'; end if;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  state:=public.task_follow_up_state(array[a,b]);
  items:=jsonb_build_array(
    jsonb_build_object('id',a,'members',ids[3:4],'due',today-2,'version',state->a::text->'version'),
    jsonb_build_object('id',b,'members',array[ids[3]],'due',today-1,'version',null),
    jsonb_build_object('id',c,'members',array[ids[3]],'due',today,'version',null));
  preview:=public.bulk_overdue_requests(items);
  if preview is distinct from jsonb_build_object(a::text,array(select m from unnest(ids[3:4]) m order by m),
      b::text,array[ids[3]]) then raise exception 'Incorrect preview'; end if;
  items:=jsonb_build_array(items->0||jsonb_build_object('notify',preview->a::text),
                           items->1||jsonb_build_object('notify',preview->b::text));
  perform set_config('request.jwt.claim.sub',ids[3]::text,true);
  begin
    perform public.bulk_overdue_requests(items,true,'Forbidden',today);
    raise exception 'Employee access';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',ids[5]::text,true);
  begin
    perform public.bulk_overdue_requests(items,true,'Forbidden',today);
    raise exception 'Outside team';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  begin
    perform public.bulk_overdue_requests(items||items,true,'Duplicate',today);
    raise exception 'Duplicate allowed';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.bulk_overdue_requests(jsonb_set(items,'{0,members}',to_jsonb(array[ids[3]])),true,'Stale',today);
    raise exception 'Stale assignment';
  exception when insufficient_privilege then null; end;
  -- Force failure on the last locked task. The first request must also roll back.
  changed:=jsonb_set(items,array[case when a>b then '0' else '1' end,'notify'],'[]');
  begin
    perform public.bulk_overdue_requests(changed,true,'Partial',today);
    raise exception 'Stale recipients';
  exception when raise_exception then if sqlerrm<>'Recipients changed' then raise; end if; end;
  if public.bulk_overdue_requests(items,true,'New plan',today) is distinct from preview
    then raise exception 'Incorrect recipients'; end if;
  state:=public.task_follow_up_state(array[a,b]);
  if state->a::text->>'step' is distinct from 'Existing plan'
     or state->a::text->>'follow' is distinct from (today-1)::text
     or state->b::text->>'step' is distinct from 'New plan'
    then raise exception 'Plan mismatch'; end if;
  items:=jsonb_set(jsonb_set(items,'{0,version}',state->a::text->'version'),'{1,version}',state->b::text->'version');
  if public.bulk_overdue_requests(items)<>'{}' then raise exception 'Cooldown ignored'; end if;
  begin
    perform public.bulk_overdue_requests(items,true,'Repeat',today);
    raise exception 'Repeated request';
  exception when raise_exception then if sqlerrm<>'Selection changed' then raise; end if; end;
end $checks$;
reset role;
do $verify$
declare
  fixture jsonb:=current_setting('test.batch')::jsonb;
  ids uuid[]:=array(select jsonb_array_elements_text(fixture->'people')::uuid);
  a uuid:=(fixture->>'a')::uuid; b uuid:=(fixture->>'b')::uuid; c uuid:=(fixture->>'c')::uuid;
begin
  if (select count(*) from public.notifications where task_id in (a,b,c) and event_type='task_follow_up_request')<>3
     or (select count(distinct (task_id,user_id)) from public.notifications where event_type='task_follow_up_request'
       and ((task_id=a and user_id=any(ids[3:4])) or (task_id=b and user_id=ids[3]))
       and actor_id=ids[2] and push_sent_at is not null)<>3
    then raise exception 'Delivery mismatch'; end if;
end $verify$;
select 'PASS' as bulk_request_tests;
rollback;
