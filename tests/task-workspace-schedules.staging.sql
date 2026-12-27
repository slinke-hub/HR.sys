-- All fixture rows, sessions, tasks and notices are intentionally rolled back.
do $pilot$
declare
 actors uuid[]=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 session_ids uuid[]=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 claims jsonb[]='{}'; req jsonb; job jsonb; review jsonb; taskid uuid;
 today date:=(now() at time zone 'Asia/Riyadh')::date; duplicate jsonb; baseline text; ref jsonb; snap jsonb; events int; before_tasks bigint; notices int;
begin
 if not exists(select from tm2_web.gate where staging and schedule_until is null)
 or exists(select from tm2_web.gate where enabled_until is not null)
 or exists(select from tm2_web.member) or exists(select from tm2_web.detail)
 or has_function_privilege('anon','public.tm2_web(jsonb)','execute')
 or has_schema_privilege('authenticated','tm2_web','usage') then raise exception 'unsafe initial state'; end if;
 select count(*),md5(string_agg(id::text||xmin::text,',' order by id)) into before_tasks,baseline from public.tasks;
 begin
 for i in 1..4 loop
   insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
    values(actors[i],'tm2-'||actors[i]||'@hrsys.example.test','authenticated','authenticated',now(),now(),now(),
    '{"tm2":"staging-only"}','{"synthetic":true}');
   insert into public.profiles(id,full_name,role,is_active,emp_index,task_email_notifications)
    values(actors[i],'TM2 Test '||i,case when i=1 then 'MANAGER' else 'EMPLOYEE' end,true,91000+i,false);
   insert into public.user_permissions(user_id,allowed_pages) values(actors[i],'["tasks"]'::jsonb)
   on conflict(user_id) do update set allowed_pages='["tasks"]'::jsonb;
   insert into auth.sessions(id,user_id,created_at,updated_at,not_after) values(session_ids[i],actors[i],now(),now(),now()+interval '5 minutes');
   claims[i]=jsonb_build_object('sub',actors[i],'role','authenticated','session_id',session_ids[i],'aal','aal1');
   if i<4 then insert into tm2_web.member values(actors[i],now()+interval '4 minutes'); end if;
 end loop;
 perform set_config('request.jwt.claims',claims[1]::text,true);
 set local role authenticated;
 begin perform public.tm2_web('{"op":"read"}'); raise exception 'disabled gate';
 exception when insufficient_privilege then null; end;
 reset role;
 update tm2_web.gate set enabled_until=clock_timestamp()+interval '3 minutes';
 set local role authenticated;
 perform set_config('request.jwt.claims',claims[4]::text,true);
 begin perform public.tm2_web('{"op":"read"}'); raise exception 'roster';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',(claims[1]||jsonb_build_object('session_id',session_ids[2]))::text,true);
 begin perform public.tm2_web('{"op":"read"}'); raise exception 'wrong session';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',claims[1]::text,true);
 snap=public.tm2_web('{"op":"read"}');
 if jsonb_array_length(snap->'tasks')<>0 or jsonb_array_length(snap->'people')<>3 or snap->'projects'<>'[]'::jsonb or snap->'inbox'<>'[]'::jsonb then raise exception 'scope'; end if;
 req=jsonb_build_object('title','TM2 schedule verification','due',today+1,'start',today,'category','Work','status','todo','priority','medium','checklist','[{"text":"item","done":true}]'::jsonb,'key',gen_random_uuid(),'op','create');
 begin perform public.tm2_web(req||jsonb_build_object('people',array[actors[2]])); raise exception 'implicit assignment';
 exception when insufficient_privilege then null; end;
 taskid=(public.tm2_web(req)->>'id')::uuid;
 if taskid is null or (public.tm2_web(req)->>'id')::uuid is distinct from taskid then raise exception 'dedup'; end if;
 snap=public.tm2_web('{"op":"read"}')->'tasks'->0;
 if snap->>'status' is distinct from 'todo' then raise exception 'unexpected creation status'; end if;
 if snap->'people' is distinct from '[]'::jsonb then raise exception 'automatic assignment'; end if;
 ref=jsonb_build_array(jsonb_build_object('id',taskid,'version',snap->'updated_at'));
 job=jsonb_build_object('op','assign','targets',ref,'people',array[actors[2]]);
 begin perform public.tm2_web(job||jsonb_build_object('key',gen_random_uuid())); raise exception 'no confirmation';
 exception when insufficient_privilege then null; end;
 review=public.tm2_web(jsonb_build_object('op','prepare','body',job));
 req=review||jsonb_build_object('op','confirm','key',gen_random_uuid());
 perform set_config('request.jwt.claims',claims[3]::text,true);
 begin perform public.tm2_web(req); raise exception 'foreign approval';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',claims[1]::text,true);
 perform public.tm2_web(req);
 perform public.tm2_web(req);
 perform set_config('request.jwt.claims',claims[2]::text,true);
 snap=public.tm2_web('{"op":"read"}')->'tasks'->0;
 if snap->>'status' is distinct from 'todo' then raise exception 'assignment changed status'; end if;
 if snap->'people' is distinct from to_jsonb(array[actors[2]]) then raise exception 'recipient read'; end if;

 req=jsonb_build_object('op','schedule','id',taskid,'version',snap->'updated_at','kind','weekly','next',today,'key',gen_random_uuid());
 begin perform public.tm2_web(req);raise exception 'disabled worker';
 exception when insufficient_privilege then null;end;
 reset role;
 update tm2_web.gate set schedule_until=enabled_until where staging;
 set local role authenticated;
 begin perform public.tm2_web(req);raise exception 'assignee copied a task';
 exception when insufficient_privilege then null;end;
 begin perform tm2_web.run_due();raise exception 'public worker';
 exception when insufficient_privilege then null;end;
 begin perform public.tm2_web('{"op":"tick"}');raise exception 'interactive tick';
 exception when insufficient_privilege then null;end;
 job=req||jsonb_build_object('kind','off','days',1,'key',gen_random_uuid());
 perform public.tm2_web(job);
 perform public.tm2_web(job);
 perform set_config('request.jwt.claims',claims[1]::text,true);
 if jsonb_array_length(public.tm2_web('{"op":"read"}')->'rules')<>0 then raise exception 'foreign reminder';end if;
 begin perform public.tm2_web(req||'{"people":[]}');raise exception 'accepted assignment field';
 exception when invalid_parameter_value then null;end;
 perform public.tm2_web(req);
 perform public.tm2_web(req);
 begin perform public.tm2_web(req||jsonb_build_object('key',gen_random_uuid()));raise exception 'stale request';
 exception when sqlstate 'PT409' then null;end;
 reset role;
 perform set_config('request.jwt.claims','{}',true);
 if (select count(*) from tm2_web.rule)<>2 then raise exception 'expected two rules';end if;

 if tm2_web.next_date('monthly','2028-01-31',31,'2028-01-31')<>'2028-02-29' or tm2_web.next_date('monthly','2028-02-29',31,'2028-02-29')<>'2028-03-31'
 or tm2_web.next_date('daily',today-5,1,today)<>today+1 then raise exception 'calendar';end if;
 snap=tm2_web.run_due();
 if snap->>'runs' is distinct from '2' then raise exception 'tick % %',snap,(select array_agg(outcome) from tm2_web.execution);end if;
 update tm2_web.rule set next_run=today where source=taskid;
 duplicate=tm2_web.run_due();
 if duplicate->>'skipped' is distinct from '1' then raise exception 'duplicate';end if;
 if (select count(*) from tm2_web.execution where success)<>2 then
  raise exception 'execution failed %',(select array_agg(outcome) from tm2_web.execution);end if;
 if (select count(*) from tm2_web.detail)<>2 or not exists(
  select from public.tasks t join tm2_web.detail d using(id) where t.id<>taskid and t.created_by=actors[1] and t.status='todo' and t.assignee_id is null
  and coalesce(cardinality(t.assignee_ids),0)=0 and d.progress=0 and d.related is null and d.checklist->0->>'done'='false')
 then raise exception 'bad repeat';end if;
 if (select count(*) from public.notifications where task_id=taskid and user_id=actors[2] and event_type='task_reminder')<>1
 or exists(select from public.notifications n join tm2_web.detail d on d.id=n.task_id where user_id<>all(actors) or (task_id<>taskid and event_type='task_assigned'))
 or exists(select from public.task_email_outbox n join tm2_web.detail d on d.id=n.task_id)
 then raise exception 'notification isolation';end if;
 if (select count(*) from tm2_web.rule)<>1 or not exists(select from tm2_web.rule where next_run=today+7)
 then raise exception 'advancement';end if;

 -- Induce a private failure via an invalid monthly anchor. No partial copy can remain.
 update tm2_web.rule set next_run=today-1,kind='monthly',anchor_day=null where source=taskid;
 update tm2_web.execution set ran_at=now()-interval '2 days' where source=taskid;
 for i in 1..3 loop perform tm2_web.run_due(); end loop;
 if (select count(*) from tm2_web.detail)<>2 or not exists(select from tm2_web.execution where kind='monthly' and not success and attempts=3)
 or tm2_web.run_due()->>'failed'<>'0' then raise exception 'retry limit or atomicity';end if;
 update tm2_web.rule set next_run=today,kind='daily',failures=0 where source=taskid;
 update public.user_permissions set disabled_pages='["tasks"]' where user_id=actors[1];
 perform tm2_web.run_due();
 if exists(select from tm2_web.rule) or (select count(*) from tm2_web.detail)<>2 or not exists(select from tm2_web.execution where outcome='ineligible') then raise exception 'revoked';end if;
 raise sqlstate 'ZTM02' using message='successful synthetic pilot';
 exception when sqlstate 'ZTM02' then null;
 end;
 if (select md5(string_agg(id::text||xmin::text,',' order by id)) from public.tasks) is distinct from baseline
 or (select count(*) from public.tasks)<>before_tasks or exists(select from auth.users where id=any(actors))
 or exists(select from public.notifications where task_id=taskid) or exists(select from tm2_web.detail)
 or exists(select from tm2_web.rule) or exists(select from tm2_web.execution) or exists(select from tm2_web.gate where enabled_until is not null or schedule_until is not null) or exists(select from tm2_web.member)
 then raise exception 'rollback incomplete'; end if;
end $pilot$;
select 'PASS' as pilot,(select count(*) from public.tasks) as remaining_tasks,(select count(*) from tm2_web.member) as members,
 (select enabled_until is null from tm2_web.gate) as disabled;
