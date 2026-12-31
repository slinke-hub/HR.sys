-- Synthetic users and writes exist only in a rolled-back Staging subtransaction.
do $pilot$
declare
 ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 sid uuid; claims jsonb[]:='{}'; k uuid; other uuid; stamp timestamptz; bad jsonb; req jsonb; draft jsonb; pair jsonb; lid uuid; snap jsonb; urls jsonb:='["https://one.example.test/?a=1&b=2","https://two.example.test/"]';
begin
 if not exists(select from tm2_web.gate where staging and enabled_until is null and schedule_until is null)
 or exists(select from tm2_web.member) then raise exception 'Unsafe pilot state'; end if;
 begin
  for i in 1..3 loop
   sid:=gen_random_uuid();
   insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
   values(ids[i],'tm2-'||ids[i]||'@hrsys.example.test','authenticated','authenticated',now(),now(),now(),'{"tm2":"staging-only"}','{"synthetic":true}');
   insert into public.profiles(id,full_name,role,is_active,emp_index,task_email_notifications)
   values(ids[i],'Links fixture '||i,case when i=1 then 'MANAGER' else 'EMPLOYEE' end,true,91500+i,false);
   insert into public.user_permissions(user_id,allowed_pages) values(ids[i],'["tasks"]') on conflict(user_id) do update set allowed_pages='["tasks"]';
   insert into auth.sessions(id,user_id,created_at,updated_at,not_after) values(sid,ids[i],now(),now(),now()+interval '5 minutes');
   claims[i]:=jsonb_build_object('sub',ids[i],'role','authenticated','session_id',sid,'aal','aal1');
   insert into tm2_web.member values(ids[i],now()+interval '4 minutes');
  end loop;
  update tm2_web.gate set enabled_until=clock_timestamp()+interval '2 minutes' where singleton and staging and enabled_until is null;
  perform set_config('request.jwt.claims',claims[1]::text,true);
  set local role authenticated;
  lid:=(public.tm2_web(jsonb_build_object('op','list-save','key',gen_random_uuid(),'name','Link group','members',
    jsonb_build_object(ids[2],'viewer',ids[3],'contributor')))->>'id')::uuid;
  draft:=jsonb_build_object('op','create','title','Links','category','Work','status','todo','priority','medium',
   'checklist','[]'::jsonb,'description','Keep instructions','list',lid,'web_links',urls);
  k:=(public.tm2_web(draft||jsonb_build_object('key',gen_random_uuid()))->>'id')::uuid;
  snap:=public.tm2_web('{"op":"read"}')->'tasks'->0;
  if snap->'web_links' is distinct from urls then raise exception 'Creation'; end if;
  req:=jsonb_build_object('op','links','id',k,'version',snap->'updated_at','key',gen_random_uuid(),'web_links',jsonb_build_array('https://new.test/'));
  for bad in select value from jsonb_array_elements('[null,["javascript:alert(1)"],["https://user@fake.test"],["https://test/ bad"],["https://one.test/","https://one.test/"],[12],{}]') loop
   begin perform public.tm2_web(req||jsonb_build_object('web_links',bad)); raise exception 'Bad link accepted';
   exception when invalid_parameter_value then null; end;
  end loop;
  perform set_config('request.jwt.claims',claims[2]::text,true);
  snap:=public.tm2_web('{"op":"read"}');
  if snap->'tasks'<>'[]'::jsonb or snap->'listCards'->0 ? 'web_links' then raise exception 'Viewer disclosure'; end if;
  begin perform public.tm2_web(req);raise exception 'Viewer edit'; exception when insufficient_privilege then null; end;
  begin perform * from tm2_web.task_links;raise exception 'Direct read'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',claims[3]::text,true);
  if public.tm2_web('{"op":"read"}')->'tasks'->0->'web_links' is distinct from urls then raise exception 'Contributor read'; end if;
  begin perform public.tm2_web(req);raise exception 'Contributor edit'; exception when insufficient_privilege then null; end;
  perform public.tm2_web(jsonb_build_object('op','list-comment','id',k,'key',gen_random_uuid(),'text','https://feedback.test/'));
  perform set_config('request.jwt.claims',claims[1]::text,true);
  perform public.tm2_web(req);
  perform public.tm2_web(req);
  begin perform public.tm2_web(req||jsonb_build_object('key',gen_random_uuid(),'version',now()-interval '1 minute'));raise exception 'Stale'; exception when sqlstate 'PT409' then null; end;
  snap:=public.tm2_web('{"op":"read"}')->'tasks'->0;
  if snap->'web_links' is distinct from req->'web_links' or snap->>'description'<>'Keep instructions' then raise exception 'Details'; end if;
  perform public.tm2_web(draft||jsonb_build_object('op','edit','key',gen_random_uuid(),'targets',jsonb_build_array(jsonb_build_object('id',k,'version',snap->'updated_at'))));
  snap:=public.tm2_web('{"op":"read"}')->'tasks'->0;
  if snap->'web_links' is distinct from urls then raise exception 'Editor'; end if;
  perform public.tm2_web(draft||jsonb_build_object('op','list-edit','key',gen_random_uuid(),'id',k,'version',snap->'updated_at','web_links','[]'::jsonb));
  if public.tm2_web('{"op":"read"}')->'tasks'->0->'web_links' is distinct from '[]'::jsonb then raise exception 'Removal'; end if;
  draft:=(draft-'list')||jsonb_build_object('people',jsonb_build_array(ids[2]));
  other:=(public.tm2_web(jsonb_build_object('op','confirm','key',gen_random_uuid(),'ticket',public.tm2_web(jsonb_build_object('op','prepare','body',draft))->>'ticket'))->>'id')::uuid;
  reset role;
  if not exists(select from tm2_web.task_links where task_id=other and to_jsonb(task_links.urls)=draft->'web_links') then raise exception 'Assigned creation'; end if;
  raise sqlstate 'ZTM05' using message='rollback fixtures';
 exception when sqlstate 'ZTM05' then null;
 end;
 if exists(select from auth.users where id=any(ids)) or exists(select from public.tasks where created_by=any(ids)) or exists(select from tm2_web.gate where enabled_until is not null) then raise exception 'Incomplete rollback'; end if;
end $pilot$;
select 'PASS' as link_checks,staging,enabled_until is null as disabled from tm2_web.gate;
