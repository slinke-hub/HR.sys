-- Synthetic, rollback-only checks for HR.sys Security Staging.
begin;
set local statement_timeout='30s';
do $seed$
declare
    team uuid:=gen_random_uuid(); other_team uuid:=gen_random_uuid();
    ids uuid[]:=array(select gen_random_uuid() from generate_series(1,7));
    a uuid; b uuid; c uuid;
begin
    if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid')
        then raise exception 'Requires security staging'; end if;
    insert into public.departments(id,name) values(team,'Request fixture'),(other_team,'Other fixture');
    insert into public.job_titles(department_id,name) values(team,'Request tester'),(other_team,'Other tester');
    insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(ids) id;
    insert into public.profiles(id,full_name,role,is_active,department_id,job_title,task_email_notifications)
        select id,'Request test '||n,case n when 1 then 'ADMIN' when 3 then 'EMPLOYEE' when 4 then 'SUPERVISOR'
            else 'MANAGER' end,true,case when n=5 then other_team else team end,
            case when n=5 then 'Other tester' else 'Request tester' end,false
        from unnest(ids) with ordinality x(id,n);
    update public.profiles set manager_id=ids[2] where id=ids[3];
    update public.departments set head_id=ids[2] where id=team;
    insert into public.user_permissions(user_id,allowed_pages,disabled_features)
        select id,'["requests"]'::jsonb,case when id=ids[7] then '["request_approval"]'::jsonb else '[]'::jsonb end
        from unnest(ids) id on conflict(user_id) do update set allowed_pages=excluded.allowed_pages,
            disabled_features=excluded.disabled_features;
    perform set_config('request.jwt.claim.sub',ids[3]::text,true);
    insert into public.requests(employee_id,request_type,loan_amount,status)
        values(ids[3],'Loan Request',235,'PENDING') returning id into a;
    insert into public.leave_requests(employee_id,leave_type,start_date,end_date)
        values(ids[3],'Annual/Vacation',current_date+3,current_date+4) returning id into b;
    insert into public.requests(employee_id,request_type,status)
        values(ids[3],'IT Support','PENDING') returning id into c;
    -- Only synthetic reviewers participate. Include out-of-scope and disabled reviewers.
    update public.request_approval_steps s set approver_id=ids[2] from public.request_approval_workflows f
        where f.id=s.workflow_id and f.source_id in (a,b,c);
    insert into public.request_approval_steps(workflow_id,step_order,stage_key,approver_id)
        select f.id,10+n,'TEST',ids[n] from public.request_approval_workflows f
            cross join unnest(array[4,5,7]) n where f.source_id=a;
    update public.request_approval_steps s set status='APPROVED',decided_by=s.approver_id,decided_at=now(),decision_note='Test approval'
        from public.request_approval_workflows f where f.id=s.workflow_id and f.source_id in (a,b,c);
    update public.request_approval_workflows set status='APPROVED',completed_at=now(),
        current_step=(select max(step_order) from public.request_approval_steps where workflow_id=request_approval_workflows.id)
        where source_id in (a,b,c);
    update public.requests set status='APPROVED' where id=a;
    update public.leave_requests set status='APPROVED' where id=b;
    update public.requests set status='APPROVED' where id=c;
    perform set_config('test.requests',jsonb_build_object('ids',ids,'loan',a,'leave',b,'other',c)::text,true);
end $seed$;

set local role authenticated;
do $checks$
declare
    fixture jsonb:=current_setting('test.requests')::jsonb;
    ids uuid[]:=array(select jsonb_array_elements_text(fixture->'ids')::uuid);
    a uuid:=(fixture->>'loan')::uuid; b uuid:=(fixture->>'leave')::uuid; c uuid:=(fixture->>'other')::uuid;
    i int; response jsonb;
begin
    if has_function_privilege('anon','public.return_approved_employee_request(text,uuid,timestamptz)','execute')
        then raise exception 'Anonymous access'; end if;
    foreach i in array array[3,4,5,6,7] loop
        perform set_config('request.jwt.claim.sub',ids[i]::text,true);
        begin
            perform public.return_approved_employee_request('requests',a,now());
            raise exception 'Unauthorized access %',i;
        exception when insufficient_privilege then null; end;
    end loop;
    perform set_config('request.jwt.claim.sub',ids[2]::text,true);
    begin
        perform public.return_approved_employee_request('requests',a,now()-interval '1 day');
        raise exception 'Stale request accepted';
    exception when raise_exception then if sqlerrm not like 'Approval changed%' then raise; end if; end;
    response:=public.return_approved_employee_request('requests',a,now());
    if response->>'status' is distinct from 'PENDING' then raise exception 'Loan failed'; end if;
    begin
        perform public.return_approved_employee_request('requests',a,now());
        raise exception 'Repeat accepted';
    exception when raise_exception then if sqlerrm not like 'Approval changed%' then raise; end if; end;
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    perform public.return_approved_employee_request('leave_requests',b,now());
    perform public.return_approved_employee_request('requests',c,now());
    begin
        perform public.return_approved_employee_request('expenses',c,now());
        raise exception 'Retired source accepted';
    exception when insufficient_privilege then null; end;
end $checks$;
reset role;
do $verify$
declare
    fixture jsonb:=current_setting('test.requests')::jsonb;
    a uuid:=(fixture->>'loan')::uuid; b uuid:=(fixture->>'leave')::uuid; c uuid:=(fixture->>'other')::uuid;
begin
    if (select count(*) from public.employee_request_approval_cycles where source_id in (a,b,c)
        and prior_status='APPROVED' and prior_workflow->>'status'='APPROVED'
        and prior_steps->0->>'decision_note'='Test approval' and prior_steps->0->>'decided_by' is not null
        and changed_by=(fixture->'ids'->>(case when source_id=a then 1 else 0 end))::uuid)<>3
        then raise exception 'Missing approval history'; end if;
    if (select count(*) from public.request_approval_workflows where source_id in (a,b,c)
        and status='PENDING' and current_step=1 and completed_at is null)<>3 or exists(
        select from public.request_approval_steps s join public.request_approval_workflows f on s.workflow_id=f.id
        where f.source_id in (a,b,c) and (s.status<>'PENDING' or s.decided_by is not null
            or s.decision_note is not null or s.decided_at is not null))
        then raise exception 'Workflow reset failed'; end if;
    if not exists(select from public.requests where id=a and status='PENDING' and loan_amount=235)
        or not exists(select from public.leave_requests where id=b and status='PENDING' and end_date=current_date+4)
        or not exists(select from public.requests where id=c and status='PENDING' and request_type='IT Support')
        then raise exception 'Request reset failed'; end if;
end $verify$;
set local role authenticated;
do $again$
declare
  fixture jsonb:=current_setting('test.requests')::jsonb;
  b uuid:=(fixture->>'leave')::uuid;
  response jsonb;
begin
  perform set_config('request.jwt.claim.sub',fixture->'ids'->>1,true);
  response:=public.decide_request_approval('leave_requests',b,'APPROVED','Synthetic review');
  if response->>'status' is distinct from 'APPROVED' then raise exception 'Retry failed'; end if;
end $again$;
reset role;
rollback;
select 'permission, status, history, retry and source checks passed; fixtures rolled back' as outcome;
