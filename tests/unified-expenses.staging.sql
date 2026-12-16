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
end $seed$;
set local role authenticated;
do $checks$
declare
  manager uuid:=current_setting('fixture.controller')::uuid;
  employee uuid:=current_setting('fixture.owner')::uuid;
  blocked uuid:=current_setting('fixture.blocked')::uuid;
  other uuid;
  invoice uuid; funds uuid; row1 jsonb;
  base jsonb:=jsonb_build_object('day',current_date-1,'item','Art paper','department','Art','amount',123.45,
    'source','cash','key',gen_random_uuid(),'status','approved');
  image text:='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ZFcAAAAASUVORK5CYII=';
  result jsonb;
begin
  if has_function_privilege('authenticated','public.expense_write(uuid,text,jsonb)','execute')
    or has_function_privilege('authenticated','public.expense_ledger(uuid)','execute')
    or has_table_privilege('authenticated','public.expenses','insert') then raise exception 'Legacy write'; end if;
  if has_function_privilege('anon','public.can_open_expenses()','execute') or
     has_table_privilege('authenticated','expense_private.members','select') then raise exception 'Membership visibility'; end if;
  foreach other in array array[blocked,current_setting('fixture.outsider')::uuid] loop
    perform set_config('request.jwt.claim.sub',other::text,true);
    if public.can_open_expenses() then raise exception 'Unexpected page grant'; end if;
    begin perform public.expense_overview(other); raise exception 'No grant'; exception when insufficient_privilege then null; end;
    begin perform public.expense_transition(other,'invoice',base); raise exception 'No writes'; exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',employee::text,true);
  if not public.can_open_expenses() then raise exception 'Owner page'; end if;
  begin perform public.expense_overview(manager); raise exception 'Spoof'; exception when insufficient_privilege then null; end;
  begin perform public.expense_transition(employee,'funds',base); raise exception 'Funds'; exception when insufficient_privilege then null; end;
  begin perform public.expense_transition(employee,'invoice',base||'{"source":"invalid"}'); raise exception 'Source'; exception when check_violation then null; end;
  invoice:=public.expense_transition(employee,'invoice',base||jsonb_build_object('image',image,'mime','image/png','owner',manager));
  row1:=base||jsonb_build_object('id',invoice,'revision',1);
  begin perform public.expense_transition(employee,'invoice',base); raise exception 'Repeated submit'; exception when unique_violation then null; end;
  begin perform public.expense_transition(employee,'invoice',base||jsonb_build_object('key',gen_random_uuid(),'image',image,'mime','image/png'));
    raise exception 'Repeated image'; exception when unique_violation then null; end;
  perform public.expense_transition(employee,'edit',row1);
  begin perform public.expense_transition(employee,'remove',row1); raise exception 'Stale version'; exception when no_data_found then null; end;
  row1:=row1||'{"revision":2}';
  begin perform public.expense_transition(employee,'approve',row1); raise exception 'Self approval'; exception when insufficient_privilege then null; end;
  foreach other in array array[current_setting('fixture.peer')::uuid] loop
    perform set_config('request.jwt.claim.sub',other::text,true);
    if public.expense_overview(other)<>'{"manager":false,"entries":[]}'::jsonb or public.expense_image(other,invoice) is not null then raise exception 'Private read'; end if;
    begin perform public.expense_transition(other,'approve',row1); raise exception 'Private approve'; exception when no_data_found then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  foreach other in array array[manager,current_setting('fixture.admin')::uuid,current_setting('fixture.second')::uuid] loop
    perform set_config('request.jwt.claim.sub',other::text,true);
    if not public.can_open_expenses() or (public.expense_overview(other)->>'manager')<>'true'
      or public.expense_image(other,invoice) is null then raise exception 'Full access'; end if;
  end loop;
  manager:=current_setting('fixture.admin')::uuid;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  funds:=public.expense_transition(manager,'funds',jsonb_build_object('day',current_date-2,'item','Advance','amount',500,'key',gen_random_uuid()));
  result:=public.expense_overview(manager);
  if jsonb_array_length(result->'entries')<>2 or result#>>'{entries,1,status}'<>'pending' or result#>>'{entries,1,posted}' is not null or public.expense_image(manager,invoice) is null then raise exception 'Pending'; end if;
  perform public.expense_transition(manager,'approve',row1);
  begin perform public.expense_transition(manager,'approve',row1); raise exception 'Repeated approval'; exception when no_data_found then null; end;
  row1:=row1||'{"revision":3}';
  perform set_config('request.jwt.claim.sub',employee::text,true);
  result:=public.expense_overview(employee);
  if jsonb_array_length(result->'entries')<>1 or result#>>'{entries,0,posted}' is null or result#>>'{entries,0,status}'<>'approved' then raise exception 'Cash or privacy'; end if;
  begin perform public.expense_transition(employee,'remove',row1); raise exception 'Locked'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  begin perform public.expense_transition(manager,'edit',row1); raise exception 'Unlogged correction'; exception when check_violation then null; end;
  perform public.expense_transition(manager,'void',row1||'{"note":"Correction"}');
  if public.expense_overview(manager)#>>'{entries,1,reversed}' is null then raise exception 'Reversal'; end if;
  for i in 1..4 loop
    perform set_config('request.jwt.claim.sub',employee::text,true);
    invoice:=public.expense_transition(employee,'invoice',base||jsonb_build_object('key',gen_random_uuid(),'source',case when i=1 then 'personal' else 'card' end));
    row1:=jsonb_build_object('id',invoice,'revision',1);
    if i=4 then perform public.expense_transition(employee,'remove',row1); continue; end if;
    perform set_config('request.jwt.claim.sub',manager::text,true);
    perform public.expense_transition(manager,case when i=3 then 'reject' else 'approve' end,row1||'{"note":"Review"}');
    result:=public.expense_overview(manager);
    if result#>>'{entries,-1,posted}' is not null then raise exception 'Unexpected debit'; end if;
    row1:=row1||'{"revision":2,"note":"Test reference"}';
    if i=1 then
      perform public.expense_transition(manager,'reimburse',row1);
      if public.expense_overview(manager)#>>'{entries,-1,posted}' is null then raise exception 'No reimbursement'; end if;
      begin perform public.expense_transition(manager,'reimburse',row1||'{"revision":3}'); raise exception 'Repeated payment'; exception when check_violation then null; end;
    else
      begin perform public.expense_transition(manager,'reimburse',row1); raise exception 'Card or rejected'; exception when check_violation then null; end;
    end if;
  end loop;
end $checks$;
reset role;
do $verify$
begin
  if (select count(*) from expense_private.events)<>14 or
    (select count(*) from expense_private.entries where removed_at is not null)<>1 or
    (select count(*) from expense_private.entries where posted_on is not null and reversed_on is null and kind='invoice')<>1
    then raise exception 'Audit or ledger totals'; end if;
end $verify$;
select 'PASS unified workflow, permissions, payment sources, locking, audit and reversals' as staging;
rollback;
