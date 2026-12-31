-- Synthetic users and writes exist only in a rolled-back Staging subtransaction.
do $pilot$
declare
 ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 sid uuid; claims jsonb[]:='{}'; k uuid; other uuid; stamp timestamptz; bad jsonb; req jsonb; draft jsonb; pair jsonb;
begin
 if not exists(select from tm2_web.gate where staging and enabled_until is null and schedule_until is null)
 or exists(select from tm2_web.member) then raise exception 'Unsafe pilot state'; end if;
 begin
  for i in 1..3 loop
   sid:=gen_random_uuid();
   insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
   values(ids[i],'tm2-'||ids[i]||'@hrsys.example.test','authenticated','authenticated',now(),now(),now(),'{"tm2":"staging-only"}','{"synthetic":true}');
   insert into public.profiles(id,full_name,role,is_active,emp_index,task_email_notifications)
   values(ids[i],'Completion fixture '||i,case when i=1 then 'MANAGER' else 'EMPLOYEE' end,true,91500+i,false);
   insert into public.user_permissions(user_id,allowed_pages) values(ids[i],'["tasks"]') on conflict(user_id) do update set allowed_pages='["tasks"]';
   insert into auth.sessions(id,user_id,created_at,updated_at,not_after) values(sid,ids[i],now(),now(),now()+interval '5 minutes');
   claims[i]:=jsonb_build_object('sub',ids[i],'role','authenticated','session_id',sid,'aal','aal1');
   insert into tm2_web.member values(ids[i],now()+interval '4 minutes');
  end loop;
  update tm2_web.gate set enabled_until=clock_timestamp()+interval '2 minutes' where singleton and staging and enabled_until is null;
  perform set_config('request.jwt.claims',claims[1]::text,true);
  draft:='{"op":"create","status":"in_progress","title":"Synthetic job","priority":"medium","category":"Work","checklist":[]}';
  set local role authenticated;
  k:=(public.tm2_web(draft||jsonb_build_object('key',gen_random_uuid()))->>'id')::uuid;
  other:=(public.tm2_web(draft||jsonb_build_object('key',gen_random_uuid()))->>'id')::uuid;
  reset role;
  select updated_at into strict stamp from public.tasks where id=k;
  req:=jsonb_build_object('op','move','key',gen_random_uuid(),'status','completed','targets',jsonb_build_array(jsonb_build_object('id',k,'version',stamp,'summary','Inspection complete')));
  pair:=req||jsonb_build_object('targets',(req->'targets')||jsonb_build_array(jsonb_build_object('id',other,'version',(select updated_at from public.tasks where id=other),'summary','')));
  perform set_config('request.jwt.claims',claims[3]::text,true);
  set local role authenticated;
  begin perform public.tm2_web(req); raise exception 'Unauthorized completion'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',claims[1]::text,true);
  begin perform public.tm2_web(req#-'{targets,0,summary}'); raise exception 'Missing summary'; exception when invalid_parameter_value then null; end;
  for bad in select value from jsonb_array_elements('[null," ",true,{},42]') loop
   begin perform public.tm2_web(jsonb_set(req,'{targets,0,summary}',bad)); raise exception 'Invalid summary'; exception when invalid_parameter_value then null; end;
  end loop;
  begin perform public.tm2_web(jsonb_set(req,'{targets,0,summary}',to_jsonb(repeat('x',801)))); raise exception 'Long summary'; exception when invalid_parameter_value then null; end;
  begin perform public.tm2_web(jsonb_set(req,'{targets,0,version}',to_jsonb(stamp-interval '1 day'))); raise exception 'Stale write'; exception when sqlstate 'PT409' then null; end;
  begin perform public.tm2_web(pair); raise exception 'Partial batch'; exception when invalid_parameter_value then null; end;
  reset role;
  if exists(select from public.task_comments where task_id in(k,other)) or exists(select from public.tasks where id in(k,other) and status<>'in_progress') then raise exception 'Partial save'; end if;
  set local role authenticated;
  pair:=jsonb_set(pair,'{targets,1,summary}','"تم التسليم"');
  perform public.tm2_web(pair); perform public.tm2_web(pair);
  begin perform public.tm2_web(req); raise exception 'Changed replay'; exception when sqlstate 'PT409' then null; end;
  draft:=draft||jsonb_build_object('status','completed','key',gen_random_uuid());
  begin perform public.tm2_web(draft); raise exception 'Empty creation'; exception when invalid_parameter_value then null; end;
  perform public.tm2_web(draft||'{"summary":"Created complete"}'::jsonb);
  reset role;
  if (select count(*) from public.tasks where created_by=ids[1] and status='completed')<>3 or
   (select count(*) from public.task_comments where user_id=ids[1])<>3 or
   not exists(select from public.task_comments where task_id=k and content='Inspection complete') or
   not exists(select from public.task_comments where task_id=other and content='تم التسليم') then raise exception 'Unexpected result'; end if;
  set local role authenticated;
  draft:=jsonb_set(draft,'{status}','"in_progress"')-'key'||jsonb_build_object('people',jsonb_build_array(ids[2]));
  k:=(public.tm2_web(jsonb_build_object('op','confirm','key',gen_random_uuid(),'ticket',public.tm2_web(jsonb_build_object('op','prepare','body',draft))->>'ticket'))->>'id')::uuid;
  reset role;
  select updated_at into strict stamp from public.tasks where id=k and assignee_id=ids[2];
  perform set_config('request.jwt.claims',claims[2]::text,true);
  set local role authenticated;
  perform public.tm2_web(jsonb_build_object('op','move','key',gen_random_uuid(),'status','completed','targets',jsonb_build_array(jsonb_build_object('id',k,'version',stamp,'summary','Crew delivery'))));
  reset role;
  if not exists(select from public.task_comments where task_id=k and user_id=ids[2] and content='Crew delivery') then raise exception 'Missing assignee note'; end if;
  raise sqlstate 'ZTM05' using message='rollback fixtures';
 exception when sqlstate 'ZTM05' then null;
 end;
 if exists(select from auth.users where id=any(ids)) or exists(select from public.tasks where created_by=any(ids)) or exists(select from tm2_web.gate where enabled_until is not null) then raise exception 'Incomplete rollback'; end if;
end $pilot$;
select 'PASS' as completion_checks,staging,enabled_until is null as disabled from tm2_web.gate;
