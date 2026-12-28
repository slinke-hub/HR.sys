-- Simulate deployed legacy visibility only inside a staging subtransaction.
-- Every change to fixtures, permissions and the rollout gate is rolled back.
do $pilot$
declare
 ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 sid uuid; claims jsonb[]:='{}'; k uuid; stamp timestamptz; reply jsonb; checks jsonb;
 starting jsonb; actual jsonb; before_task jsonb; actor integer; native boolean;
begin
 if not exists(select from tm2_web.gate where staging and enabled_until is null and schedule_until is null)
 or has_function_privilege('anon','public.tm2_set_checklist_item(uuid,timestamptz,integer,boolean)','execute')
 or has_schema_privilege('authenticated','tm2_web','usage') then raise exception 'unsafe initial state'; end if;
 begin
  for i in 1..4 loop
   sid:=gen_random_uuid();
   insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
    values(ids[i],'tm2-'||ids[i]||'@hrsys.example.test','authenticated','authenticated',now(),now(),now(),
    '{"tm2":"staging-only"}','{"synthetic":true}');
   insert into public.profiles(id,full_name,role,is_active,emp_index,task_email_notifications)
    values(ids[i],'Checklist fixture '||i,case when i=1 then 'MANAGER' else 'EMPLOYEE' end,true,91330+i,false);
   insert into public.user_permissions(user_id,allowed_pages,disabled_features) values(ids[i],'["tasks"]','["task_edit"]')
    on conflict(user_id) do update set allowed_pages='["tasks"]',disabled_features='["task_edit"]';
   insert into auth.sessions(id,user_id,created_at,updated_at,not_after) values(sid,ids[i],now(),now(),now()+interval '5 minutes');
   claims[i]:=jsonb_build_object('sub',ids[i],'role','authenticated','session_id',sid,'aal','aal1');
  end loop;
  perform set_config('request.jwt.claims',claims[2]::text,true);
  set local role authenticated;
  begin perform public.tm2_set_checklist_item(gen_random_uuid(),now(),0,true);
   raise exception 'disabled gate'; exception when insufficient_privilege then null; end;
  reset role;
  update tm2_web.gate set staging=false,enabled_until=clock_timestamp()+interval '1 minute';
  foreach native in array array[false,true] loop
   for actor in 2..3 loop
    k:=gen_random_uuid();
    starting:=jsonb_build_array(jsonb_build_object('text','Inspect','done',true),jsonb_build_object('text','تسليم','done',actor=3));
    perform set_config('request.jwt.claims',claims[1]::text,true);
    insert into public.tasks(id,created_by,assignee_id,assignee_ids,watchers,supervisor_id,title,sub_type,status,priority,category,visibility,updated_at)
    values(k,ids[1],ids[2],array[ids[2],ids[3]],array[ids[4]],ids[1],'Synthetic check','Regular Task','todo','medium','Work','private',now()-interval '1 day');
    if native then insert into tm2_web.detail(id,checklist) values(k,starting);
    else insert into tm2_web.legacy_checklist(task_id,items) values(k,starting); end if;
    select updated_at,to_jsonb(t)-'updated_at' into stamp,before_task from public.tasks t where id=k;
    perform set_config('request.jwt.claims',claims[4]::text,true);
    set local role authenticated;
    if public.can_access_task(k,ids[4]) is not true then raise exception 'watcher fixture'; end if;
    begin perform public.tm2_set_checklist_item(k,stamp,1,actor=2); raise exception 'watcher wrote'; exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claims',claims[actor]::text,true);
    begin perform public.tm2_set_checklist_item(k,stamp,-1,true); raise exception 'negative index'; exception when invalid_parameter_value then null; end;
    begin perform public.tm2_set_checklist_item(k,stamp,2,true); raise exception 'added item'; exception when invalid_parameter_value then null; end;
    begin perform public.tm2_set_checklist_item(k,stamp,1,null); raise exception 'null state'; exception when invalid_parameter_value then null; end;
    reply:=public.tm2_set_checklist_item(k,stamp,1,actor=2);
    begin perform public.tm2_set_checklist_item(k,stamp,1,actor=3); raise exception 'stale write'; exception when sqlstate 'PT409' then null; end;
    if reply is distinct from public.tm2_set_checklist_item(k,(reply->>'updated_at')::timestamptz,1,actor=2) then raise exception 'repeat'; end if;
    select v->'checklist' into strict checks from jsonb_array_elements(public.tm2_web('{"op":"read"}')->'tasks') v where v->>'id'=k::text;
    reset role;
    select to_jsonb(t)-'updated_at' into actual from public.tasks t where id=k;
    if actual is distinct from before_task or checks is distinct from jsonb_set(starting,'{1,done}',to_jsonb(actor=2))
    or reply->'done' is distinct from to_jsonb(actor=2) then raise exception 'unexpected changes'; end if;
   end loop;
  end loop;
  raise sqlstate 'ZTM04' using message='rollback fixtures';
 exception when sqlstate 'ZTM04' then null;
 end;
 if exists(select from auth.users where id=any(ids)) or exists(select from public.tasks where created_by=any(ids))
 or exists(select from tm2_web.gate where not staging or enabled_until is not null) then raise exception 'rollback incomplete'; end if;
end $pilot$;
select 'PASS' as assigned_checks,staging,enabled_until is null as disabled from tm2_web.gate;
