-- All fixture rows, sessions, tasks and notices are intentionally rolled back.
do $pilot$
declare
 actors uuid[]=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 session_ids uuid[]=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 claims jsonb[]='{}'; req jsonb; job jsonb; review jsonb; taskid uuid;
 today date:=(now() at time zone 'Asia/Riyadh')::date; duplicate jsonb; baseline text; ref jsonb; snap jsonb; events int; before_tasks bigint; notices int; lid uuid; obj jsonb;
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
 reset role;
 insert into tm2_web.member values(actors[4],now()+interval '4 minutes');
 set local role authenticated;
 perform set_config('request.jwt.claims',(claims[1]||jsonb_build_object('session_id',session_ids[2]))::text,true);
 begin perform public.tm2_web('{"op":"read"}'); raise exception 'wrong session';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',claims[1]::text,true);
 snap=public.tm2_web('{"op":"read"}');

 req=jsonb_build_object('op','list-save','key',gen_random_uuid(),'name','TM2 list verification','members',
 jsonb_build_object(actors[2],'viewer',actors[3],'contributor',actors[4],'editor'));
 lid=(public.tm2_web(req)->>'id')::uuid;
 if lid is null or (public.tm2_web(req)->>'id')::uuid is distinct from lid then raise exception 'list dedup'; end if;
 req=jsonb_build_object('title','TM2 collaboration check','due',today+1,'start',today,'category','Work','status','todo',
 'priority','medium','checklist','[]'::jsonb,'key',gen_random_uuid(),'op','create','list',lid);
 taskid=(public.tm2_web(req)->>'id')::uuid;
 snap=public.tm2_web('{"op":"read"}')->'tasks'->0;
 if snap->>'task_list_id' is distinct from lid::text or snap->'people'<>'[]'::jsonb then raise exception 'link'; end if;
 obj=jsonb_build_object('id',taskid,'version',snap->'updated_at','op','list-edit','title','Updated','description','Synthetic','priority','high','key',gen_random_uuid());
 perform set_config('request.jwt.claims',claims[2]::text,true);
 snap=public.tm2_web('{"op":"read"}');
 if snap->'listCards'->0->>'id' is distinct from taskid::text or snap->'listCards'->0 ? 'description'
 or snap->'tasks'<>'[]'::jsonb or snap->'lists'->0->>'members' is not null then raise exception 'viewer'; end if;
 begin perform public.tm2_web(req||jsonb_build_object('key',gen_random_uuid())); raise exception 'viewer create'; exception when insufficient_privilege then null; end;
 begin perform public.tm2_web(obj||'{"op":"list-comment","text":"No"}'); raise exception 'viewer comment'; exception when insufficient_privilege then null; end;
 begin perform public.tm2_web(obj||'{"op":"list-save","name":"No","members":{}}'||jsonb_build_object('id',lid)); raise exception 'foreign owner'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',claims[3]::text,true);
 if public.tm2_web('{"op":"read"}')->'tasks'->0->>'id' is distinct from taskid::text then raise exception 'contributor read'; end if;
 begin perform public.tm2_web(req||jsonb_build_object('key',gen_random_uuid())); raise exception 'contributor create'; exception when insufficient_privilege then null; end;
 begin perform public.tm2_web(obj); raise exception 'contributor edit'; exception when insufficient_privilege then null; end;
 perform public.tm2_web(obj||'{"op":"list-comment","text":"Synthetic reply"}');
 perform set_config('request.jwt.claims',claims[4]::text,true);
 snap=public.tm2_web('{"op":"read"}')->'tasks'->0;
 if snap->'comments'->0->>'text' is distinct from 'Synthetic reply' then raise exception 'reply missing'; end if;
 begin perform public.tm2_web(obj||'{"op":"watchers","watchers":[]}'); raise exception 'editor shares'; exception when insufficient_privilege then null; end;
 perform public.tm2_web(obj||jsonb_build_object('version',snap->'updated_at'));
 if public.tm2_web('{"op":"read"}')->'tasks'->0->>'title' is distinct from 'Updated' then raise exception 'edit'; end if;
 perform public.tm2_web(req||jsonb_build_object('key',gen_random_uuid(),'watchers',array[actors[3]]));
 perform set_config('request.jwt.claims',claims[1]::text,true);
 snap=public.tm2_web('{"op":"read"}');
 if jsonb_array_length(snap->'tasks')<>2 then raise exception 'owner'; end if;
 perform public.tm2_web(jsonb_build_object('op','list-save','id',lid,'key',gen_random_uuid(),'name','Revoked','members','{}'::jsonb,'version',snap->'lists'->0->'version'));
 perform set_config('request.jwt.claims',claims[3]::text,true);
 snap=public.tm2_web('{"op":"read"}');
 if jsonb_array_length(snap->'tasks')<>1 or snap->'tasks'->0->>'watching' is distinct from 'true' or snap->'lists'<>'[]'::jsonb then raise exception 'revocation or watcher'; end if;
 perform set_config('request.jwt.claims',claims[1]::text,true);
 select item into strict snap from jsonb_array_elements(public.tm2_web('{"op":"read"}')->'tasks') item where item->>'id'=taskid::text;
 perform public.tm2_web(jsonb_build_object('op','watchers','id',taskid,'key',gen_random_uuid(),'watchers',array[actors[2]],'version',snap->'updated_at'));
 perform set_config('request.jwt.claims',claims[2]::text,true);
 snap=public.tm2_web('{"op":"read"}');
 if snap->'tasks'->0->>'watching' is distinct from 'true' or snap->'tasks'->0->'people'<>'[]'::jsonb then raise exception 'watcher edit'; end if;
 reset role;
 raise sqlstate 'ZTM02' using message='rollback verified pilot';
 exception when sqlstate 'ZTM02' then null; end;
 if (select md5(string_agg(id::text||xmin::text,',' order by id)) from public.tasks) is distinct from baseline
 or exists(select from public.task_lists where id=lid) or exists(select from auth.users where id=any(actors))
 or exists(select from tm2_web.member) or exists(select from tm2_web.gate where enabled_until is not null)
 then raise exception 'cleanup'; end if;
end $pilot$;
select 'PASS' as collaboration,'synthetic records rolled back' as cleanup;
