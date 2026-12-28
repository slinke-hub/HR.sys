-- Staging only. Simulate the production read branch inside an uncommitted
-- subtransaction because the normal pilot hides every legacy task.
do $pilot$
declare
 a uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); k uuid:=gen_random_uuid();
 other_id uuid:=gen_random_uuid(); other_sid uuid:=gen_random_uuid(); person uuid;
 stamp timestamptz; card jsonb; initial jsonb; items jsonb:='[{"text":"Inspect","done":true},{"text":"تسليم","done":false}]';
begin
 if not exists(select from tm2_web.gate where staging and enabled_until is null and schedule_until is null)
 or has_function_privilege('anon','public.tm2_edit_legacy_task(uuid,timestamptz,jsonb,jsonb)','execute')
 or has_table_privilege('authenticated','tm2_web.legacy_checklist','select') then raise exception 'unsafe initial state'; end if;
 begin
  foreach person in array array[a,other_id] loop
   insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
    values(person,'tm2-'||person||'@hrsys.example.test','authenticated','authenticated',now(),now(),now(),
    '{"tm2":"staging-only"}','{"synthetic":true}');
   insert into public.profiles(id,full_name,role,is_active,emp_index,task_email_notifications)
    values(person,'Checklist fixture','EMPLOYEE',true,case when person=a then 91121 else 91122 end,false);
   insert into public.user_permissions(user_id,allowed_pages) values(person,'["tasks"]')
    on conflict(user_id) do update set allowed_pages='["tasks"]';
   insert into auth.sessions(id,user_id,created_at,updated_at,not_after)
    values(case when person=a then sid else other_sid end,person,now(),now(),now()+interval '5 minutes');
  end loop;
  insert into public.tasks(id,created_by,title,sub_type,status,priority,category,visibility,updated_at)
   values(k,a,'Checklist test','Regular Task','todo','medium','Work','private',now()-interval '2 days');
  select updated_at,jsonb_build_array(assignee_id,assignee_ids,watchers,status) into stamp,initial from public.tasks where id=k;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','session_id',sid,'aal','aal1')::text,true);
  set local role authenticated;
  begin perform public.tm2_edit_legacy_task(k,stamp,items,'{}'); raise exception 'disabled gate'; exception when insufficient_privilege then null; end;
  reset role;
  update tm2_web.gate set staging=false,enabled_until=now()+interval '1 minute';
  set local role authenticated;
  begin perform public.tm2_edit_legacy_task(k,stamp,items,'{"assignee_ids":[]}'); raise exception 'assignment'; exception when invalid_parameter_value then null; end;
  begin perform public.tm2_edit_legacy_task(k,stamp,'[{"text":" ","done":false}]','{}'); raise exception 'empty row'; exception when invalid_parameter_value then null; end;
  perform public.tm2_edit_legacy_task(k,stamp,items,'{"title":"Updated fixture"}');
  begin perform public.tm2_edit_legacy_task(k,stamp,'[]','{}'); raise exception 'stale edit'; exception when sqlstate 'PT409' then null; end;
  select v into strict card from jsonb_array_elements(public.tm2_web('{"op":"read"}')->'tasks') v where v->>'id'=k::text;
  if card->'checklist' is distinct from items or card->>'title'<>'Updated fixture' or (card->>'native_task')::boolean then raise exception 'readback'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'role','authenticated','session_id',other_sid,'aal','aal1')::text,true);
  begin perform public.tm2_edit_legacy_task(k,(card->>'updated_at')::timestamptz,'[]','{}'); raise exception 'unrelated edit'; exception when insufficient_privilege then null; end;
  if exists(select from jsonb_array_elements(public.tm2_web('{"op":"read"}')->'tasks') v where v->>'id'=k::text) then raise exception 'unrelated read'; end if;
  reset role;
  if initial is distinct from (select jsonb_build_array(assignee_id,assignee_ids,watchers,status) from public.tasks where id=k)
  then raise exception 'unrelated change'; end if;
  raise sqlstate 'ZTM03' using message='rollback fixtures';
 exception when sqlstate 'ZTM03' then null;
 end;
 if exists(select from auth.users where id in (a,other_id)) or exists(select from public.tasks where id=k)
 or exists(select from tm2_web.legacy_checklist where task_id=k) or exists(select from tm2_web.gate where not staging or enabled_until is not null)
 then raise exception 'rollback incomplete'; end if;
end $pilot$;
select 'PASS' as pilot_result,staging,enabled_until is null as disabled from tm2_web.gate;
