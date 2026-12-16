-- Rollback-only security and lifecycle checks on Security Staging.
begin;
set local statement_timeout='18s';
do $seed$
declare person uuid; label text; idx int;
begin
  if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid')
    or exists(select from public.profiles where emp_index=4)
    or exists(select from expense_private.entries) then raise exception 'Requires empty Security Staging ledger'; end if;
  foreach label in array array['controller','owner','peer','blocked','admin','outsider','second'] loop
    person:=gen_random_uuid(); perform set_config('fixture.'||label,person::text,true);
    select n into strict idx from generate_series(9000,9999)n where not exists(select from public.profiles where emp_index=n) order by n limit 1;
    insert into auth.users(id,email) values(person,'expense-'||label||'@hrsys-staging.invalid');
    insert into public.profiles(id,full_name,role,is_active,task_email_notifications,emp_index)
      values(person,'Synthetic '||label,case when label in ('admin','outsider') then 'ADMIN' else 'EMPLOYEE' end,true,false,case when label='controller' then 4 else idx end);
    if label not in ('blocked','outsider') then
      insert into expense_private.members(account,employee_no,full_access,requires_admin)
        select id,emp_index,label in ('controller','admin','second'),label='admin'
        from public.profiles where id=person;
    end if;
    if label in ('blocked','outsider') then
      insert into public.user_permissions(user_id,allowed_pages) values(person,'["expenses_beta"]')
        on conflict(user_id) do update set allowed_pages=excluded.allowed_pages;
    end if;
  end loop;
  if has_function_privilege('anon','public.expense_overview(uuid)','execute')
    or has_schema_privilege('authenticated','expense_private','usage') then raise exception 'Incorrect grants'; end if;
  if has_function_privilege('authenticated','expense_private.cash_totals()','execute') then raise exception 'Private totals'; end if;
end $seed$;
set local role authenticated;
do $checks$
declare
  manager uuid:=current_setting('fixture.controller')::uuid;
  employee uuid:=current_setting('fixture.owner')::uuid;
  other uuid:=current_setting('fixture.peer')::uuid;
  invoice uuid;
  request jsonb:=jsonb_build_object('key',gen_random_uuid(),'day',current_date-1,'amount',725,'item','Test party','department','Party','source','cash');
  prev uuid;
begin
  if has_table_privilege('anon','public.expense_refresh','select') or
     has_table_privilege('authenticated','public.expense_refresh','update') then raise exception 'Unexpected grants'; end if;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform public.expense_transition(manager,'funds',jsonb_build_object('key',gen_random_uuid(),'day',current_date-1,'amount',1000,'item','Test advance'));
  select change_token into strict prev from public.expense_refresh;
  if (select count(*) from public.expense_refresh)<>1 then raise exception 'Token privacy'; end if;
  perform set_config('request.jwt.claim.sub',employee::text,true);
  invoice:=public.expense_transition(employee,'invoice',request);
  if (select count(*) from public.expense_refresh)<>1 or exists(select from public.expense_refresh where viewer<>employee) then raise exception 'Owner scope'; end if;
  perform set_config('request.jwt.claim.sub',other::text,true);
  if exists(select from public.expense_refresh) then raise exception 'Peer scope'; end if;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  if (select change_token from public.expense_refresh) is not distinct from prev then raise exception 'Controller not refreshed'; end if;
  perform set_config('fixture.invoice',invoice::text,true);
end $checks$;
reset role;
do $exercise$
declare
  manager uuid:=current_setting('fixture.controller')::uuid;
  employee uuid:=current_setting('fixture.owner')::uuid;
  invoice uuid:=current_setting('fixture.invoice')::uuid;
  base jsonb:=jsonb_build_object('day',current_date-1,'item','Test party','department','Party','source','cash');
  request jsonb:=base||jsonb_build_object('id',invoice,'revision',1,'amount',950);
  other uuid;
  totals record;
begin
  select * into totals from expense_private.cash_totals();
  if (select count(*) from public.expense_refresh where viewer in (current_setting('fixture.admin')::uuid,current_setting('fixture.second')::uuid,manager,employee))<>4
    then raise exception 'Missing refresh'; end if;
  if totals.available<>275 or totals.severity<>1 or totals.reserved<>725 then raise exception 'First threshold'; end if;
  perform set_config('request.jwt.claim.sub',employee::text,true);
  perform public.expense_transition(employee,'edit',request);
  select * into totals from expense_private.cash_totals();
  if totals.available<>50 or totals.severity<>2 then raise exception 'Critical threshold'; end if;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform public.expense_transition(manager,'approve',request||'{"revision":2}');
  select * into totals from expense_private.cash_totals();
  if totals.available<>50 or totals.spent<>950 or totals.reserved<>0 then raise exception 'Double deduction'; end if;
  perform public.expense_transition(manager,'void',request||'{"revision":3,"note":"Correction"}');
  if (select available from expense_private.cash_totals())<>1000 then raise exception 'Reversal'; end if;
  for i in 1..4 loop
    perform set_config('request.jwt.claim.sub',employee::text,true);
    other:=public.expense_transition(employee,'invoice',base||jsonb_build_object('key',gen_random_uuid(),'amount',100,
      'source',case i when 3 then 'card' when 4 then 'personal' else 'cash' end));
    request:=jsonb_build_object('id',other,'revision',1,'note','Test reference');
    if i=1 then perform public.expense_transition(employee,'remove',request);
    else
      perform set_config('request.jwt.claim.sub',manager::text,true);
      perform public.expense_transition(manager,case when i=2 then 'reject' else 'approve' end,request);
    end if;
    if (select available from expense_private.cash_totals())<>1000 then raise exception 'Incorrect reserve %',i; end if;
  end loop;
  perform public.expense_transition(manager,'reimburse',request||'{"revision":2}');
  if (select available from expense_private.cash_totals())<>900 then raise exception 'Reimbursement'; end if;
  foreach other in array array[manager,current_setting('fixture.admin')::uuid,current_setting('fixture.second')::uuid] loop
    if (select count(*) from public.notifications where event_type='expense_cash_low' and user_id=other and push_sent_at is not null)<>2
      then raise exception 'Private alerts'; end if;
  end loop;
  if exists(select from public.notifications where event_type='expense_cash_low' and user_id in
    (employee,current_setting('fixture.peer')::uuid,current_setting('fixture.outsider')::uuid,current_setting('fixture.blocked')::uuid))
    then raise exception 'Unexpected alert'; end if;
  update expense_private.members set employee_no=employee_no+1 where account=manager;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  if public.can_open_expenses() then raise exception 'Reused number'; end if;
  other:=current_setting('fixture.admin')::uuid;
  perform set_config('request.jwt.claim.sub',current_setting('fixture.outsider'),true);
  update public.profiles set role='EMPLOYEE' where id=other;
  perform set_config('request.jwt.claim.sub',other::text,true);
  if public.can_open_expenses() then raise exception 'Former admin'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('fixture.outsider'),true);
  update public.profiles set is_active=false where id=employee;
  perform set_config('request.jwt.claim.sub',employee::text,true);
  if public.can_open_expenses() then raise exception 'Inactive account'; end if;
end $exercise$;
select 'PASS scoped signals, thresholds, approvals, releases, cards, reimbursement and private alerts' as staging;
rollback;
