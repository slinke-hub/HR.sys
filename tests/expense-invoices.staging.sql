-- Rollback-only security and lifecycle checks on Security Staging.
begin;
set local statement_timeout='18s';
do $seed$
declare person uuid; label text; idx int;
begin
  if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid')
    or exists(select from public.profiles where emp_index=4)
    or exists(select from expense_private.entries) then raise exception 'Requires empty Security Staging ledger'; end if;
  foreach label in array array['controller','owner','peer','blocked','admin'] loop
    person:=gen_random_uuid(); perform set_config('fixture.'||label,person::text,true);
    select n into strict idx from generate_series(9000,9999)n where not exists(select from public.profiles where emp_index=n) order by n limit 1;
    insert into auth.users(id,email) values(person,'expense-'||label||'@hrsys-staging.invalid');
    insert into public.profiles(id,full_name,role,is_active,task_email_notifications,emp_index)
      values(person,'Synthetic '||label,case when label='admin' then 'ADMIN' else 'EMPLOYEE' end,true,false,case when label='controller' then 4 else idx end);
    if label in ('owner','peer') then
      insert into public.user_permissions(user_id,allowed_pages) values(person,'["expenses_beta"]')
        on conflict(user_id) do update set allowed_pages=excluded.allowed_pages;
    end if;
  end loop;
  insert into expense_private.controller select id from public.profiles where emp_index=4 and is_active;
  if has_function_privilege('anon','public.expense_ledger(uuid)','execute')
    or has_schema_privilege('authenticated','expense_private','usage') then raise exception 'Incorrect grants'; end if;
end $seed$;
set local role authenticated;
do $checks$
declare
  manager uuid:=current_setting('fixture.controller')::uuid;
  employee uuid:=current_setting('fixture.owner')::uuid;
  blocked uuid:=current_setting('fixture.blocked')::uuid;
  other uuid;
  id1 uuid; id2 uuid; funds uuid; row1 jsonb;
  base jsonb:='{"day":"2026-12-15","item":"Art paper","department":"Art","amount":123.45}';
  image text:='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ZFcAAAAASUVORK5CYII=';
begin
  perform set_config('request.jwt.claim.sub',blocked::text,true);
  begin perform public.expense_ledger(blocked); raise exception 'No grant'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',employee::text,true);
  begin perform public.expense_ledger(manager); raise exception 'Actor spoof'; exception when insufficient_privilege then null; end;
  begin perform public.expense_write(employee,'funds',base); raise exception 'Unauthorized funds'; exception when insufficient_privilege then null; end;
  begin perform public.expense_write(employee,'invoice',base||'{"department":"Other"}'); raise exception 'Invalid department'; exception when check_violation then null; end;
  begin perform public.expense_write(employee,'invoice',base||'{"amount":1.123}'); raise exception 'Precision'; exception when check_violation then null; end;
  begin perform public.expense_write(employee,'invoice',base||'{"mime":"image/jpeg","image":"AAAA"}'); raise exception 'Invalid image'; exception when check_violation then null; end;
  id1:=public.expense_write(employee,'invoice',base||jsonb_build_object('image',image,'mime','image/png','owner',manager));
  id2:=public.expense_write(employee,'invoice',base);
  row1:=base||jsonb_build_object('id',id1,'revision',1);
  perform public.expense_write(employee,'edit',row1);
  begin perform public.expense_write(employee,'remove',row1); raise exception 'Stale version'; exception when no_data_found then null; end;
  row1:=row1||'{"revision":2}';
  perform public.expense_write(employee,'remove',jsonb_build_object('id',id2,'revision',1));
  foreach other in array array[current_setting('fixture.peer')::uuid,current_setting('fixture.admin')::uuid] loop
    perform set_config('request.jwt.claim.sub',other::text,true);
    if public.expense_ledger(other)<>'{"manager":false,"entries":[]}'::jsonb or public.expense_image(other,id1) is not null then raise exception 'Private read'; end if;
    begin perform public.expense_write(other,'edit',row1); raise exception 'Private edit'; exception when no_data_found then null; end;
    begin perform public.expense_write(other,'remove',row1); raise exception 'Private delete'; exception when no_data_found then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  funds:=public.expense_write(manager,'funds','{"day":"2026-12-14","item":"Advance","amount":500}');
  if jsonb_array_length(public.expense_ledger(manager)->'entries')<>2 or public.expense_image(manager,id1) is null then raise exception 'Manager scope'; end if;
  perform public.expense_write(manager,'edit',row1||'{"amount":124}');
  perform set_config('request.jwt.claim.sub',employee::text,true);
  if jsonb_array_length(public.expense_ledger(employee)->'entries')<>1 or public.expense_ledger(employee)#>>'{entries,0,amount}'<>'124'
    or public.expense_image(employee,id1) is null then raise exception 'Owner scope or funds leak'; end if;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform public.expense_write(manager,'remove',row1||'{"revision":3}');
  if public.expense_image(manager,id1) is not null then raise exception 'Removed receipt'; end if;
end $checks$;
reset role;
do $verify$
begin
  if (select count(*) from expense_private.entries where removed_at is not null)<>2 or
    not exists(select from expense_private.entries where removed_at is not null and image_bytes is not null)
    then raise exception 'Recoverability'; end if;
end $verify$;
select 'PASS: access, owner, manager, funds, images, validation, concurrency, recovery' as staging;
rollback;
