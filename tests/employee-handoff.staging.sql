-- Staging only. All fixture, notification and activity writes are rolled back.
begin;
set local statement_timeout='12s';
do $test$
declare
  admin_id uuid:=gen_random_uuid(); departing uuid:=gen_random_uuid();
  recipient uuid:=gen_random_uuid(); colleague uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid(); task uuid; extra uuid; done uuid; deal uuid; client uuid;
  summary jsonb; saved jsonb;
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(array[admin_id,departing,recipient,colleague,other]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Handoff fixture',case when id=admin_id then 'ADMIN' else 'EMPLOYEE' end,true,
      case when id=recipient then 'Sales Employee' else 'Administrative Assistant' end
    from unnest(array[admin_id,departing,recipient,colleague,other]) id
    on conflict(id) do update set full_name=excluded.full_name,role=excluded.role,is_active=true,job_title=excluded.job_title;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,assignee_ids,visible_to,status)
    values ('Administrative','Shared handoff',admin_id,admin_id,colleague,array[colleague,departing,recipient],array[colleague,departing,recipient],'todo') returning id into task;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,status)
    values ('Administrative','History',admin_id,admin_id,departing,'completed') returning id into done;
  insert into public.crm_clients(name) values ('Handoff fixture') returning id into client;
  insert into public.crm_deals(title,client_id,created_by,assigned_to,assignee_ids,stage,first_contact_date,contact_method)
    values ('Shared lead',client,admin_id,departing,array[departing,colleague],'LEAD',current_date,'Phone') returning id into deal;
  begin
    update public.profiles set is_active=false where id=departing;
    raise exception 'Direct deactivation succeeded';
  exception when check_violation then if sqlerrm not like 'Reassign open%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',colleague::text,true);
  begin
    perform public.admin_employee_handoff(departing);
    raise exception 'Non-admin preview succeeded';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  begin
    perform public.admin_employee_handoff(admin_id);
    raise exception 'Self deactivation allowed';
  exception when insufficient_privilege then null; end;
  summary:=public.admin_employee_handoff(departing);
  if summary->>'tasks'<>'1' or summary->>'deals'<>'1' then raise exception 'Preview mismatch %, %',summary->>'tasks',summary->>'deals'; end if;
  begin
    perform public.admin_employee_handoff(departing,summary->>'snapshot',null,recipient);
    raise exception 'Missing task recipient accepted';
  exception when sqlstate 'P1002' then null; end;
  begin
    perform public.admin_employee_handoff(departing,summary->>'snapshot',recipient,colleague);
    raise exception 'Missing CRM access accepted';
  exception when sqlstate 'P1003' then null; end;
  insert into public.tasks(department,title,created_by,supervisor_id,assignee_id,status)
    values ('Administrative','New work',admin_id,admin_id,departing,'in_progress') returning id into extra;
  begin
    perform public.admin_employee_handoff(departing,summary->>'snapshot',recipient,recipient);
    raise exception 'Outdated preview accepted';
  exception when sqlstate 'P1001' then null; end;
  summary:=public.admin_employee_handoff(departing);
  saved:=public.admin_employee_handoff(departing,summary->>'snapshot',recipient,recipient);
  if not (saved @> '{"tasks":2,"deals":1,"deactivated":true}')
    or not exists(select 1 from public.tasks where id=task and assignee_id=colleague and assignee_ids=array[colleague,recipient] and visible_to=array[colleague,recipient])
    or not exists(select 1 from public.tasks where id=extra and assignee_id=recipient and status='in_progress')
    or not exists(select 1 from public.tasks where id=done and assignee_id=departing)
    or not exists(select 1 from public.crm_deals where id=deal and assigned_to=recipient and assignee_ids=array[recipient,colleague] and stage='LEAD')
    or not exists(select 1 from public.crm_deal_activity where deal_id=deal and actor_id=admin_id and action='DEAL_REASSIGNED')
    or not exists(select 1 from public.task_activity where task_id=extra and actor_id=admin_id and action='TASK_ASSIGNED')
    or not exists(select 1 from public.profiles where id=departing and not is_active)
    or public.handoff_open_deal('LOST') or public.handoff_open_deal('WON') or public.handoff_open_task('todo',now())
    then raise exception 'Handoff verification failed'; end if;
  begin
    update public.tasks set assignee_id=departing,assignee_ids=array[departing] where id=extra;
    raise exception 'Inactive owner allowed';
  exception when check_violation then null; end;
  summary:=public.admin_employee_handoff(other);
  perform public.admin_employee_handoff(other,summary->>'snapshot');
  if (select is_active from public.profiles where id=other) then raise exception 'Empty handoff failed'; end if;
end $test$;
select 'PASS' as handoff_tests;
rollback;
