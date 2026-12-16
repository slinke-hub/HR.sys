-- Rollback only. Synthetic Security Staging or disposable local database.
begin;
set local statement_timeout='25s';
do $seed$
declare who uuid; n int; i integer:=0; label text; job text;
begin
 if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid')
    or exists(select from expense_private.entries) or exists(select from expense_private.members)
    then raise exception 'Empty Security Staging required'; end if;
 foreach label in array array['boss','admin','lead','member','peer','reviewer','observer','blocked'] loop
   who:=gen_random_uuid(); perform set_config('fixture.'||label,who::text,true);
   select x into strict n from generate_series(9000,9999)x where not exists(select from public.profiles where emp_index=x) limit 1;
   insert into auth.users(id,email) values(who,'test-custody-'||label||'@hrsys-staging.invalid');
   insert into public.profiles(id,full_name,role,is_active,task_email_notifications,emp_index)
      values(who,'Synthetic '||label,case when label in ('boss','admin','blocked') then 'ADMIN' else 'EMPLOYEE' end,true,false,n);
   job:=case when label in ('boss','admin') then 'management' when label='lead' then 'custodian'
     when label in ('member','peer','reviewer') then 'recipient' else 'viewer' end;
   if label<>'blocked' then
     insert into expense_private.members(account,employee_no,full_access,duty)
       values(who,n,label in ('boss','admin','lead','reviewer'),job);
   end if;
 end loop;
 if has_table_privilege('authenticated','expense_private.handovers','select') or has_function_privilege('authenticated','expense_private.expense_transition(uuid,text,jsonb)','execute')
   or has_function_privilege('anon','public.expense_transition(uuid,text,jsonb)','execute') then raise exception 'privileges'; end if;
end $seed$;
set local role authenticated;
do $exercise$
declare
 boss uuid:=current_setting('fixture.boss')::uuid; adm uuid:=current_setting('fixture.admin')::uuid;
 lead_id uuid:=current_setting('fixture.lead')::uuid; worker uuid:=current_setting('fixture.member')::uuid;
 peer uuid:=current_setting('fixture.peer')::uuid; blocked uuid:=current_setting('fixture.blocked')::uuid;
 reviewer uuid:=current_setting('fixture.reviewer')::uuid; observer uuid:=current_setting('fixture.observer')::uuid;
 d date:=(now() at time zone 'Asia/Riyadh')::date;
 req jsonb:=jsonb_build_object('recipient',lead_id,'amount',450,'key',gen_random_uuid(),'flow','issue');
 bill jsonb:=jsonb_build_object('item','Synthetic','day',d,'amount',300,'source','cash','department','Art','key',gen_random_uuid());
 h uuid; inv uuid; rec jsonb; view_data jsonb;
begin
 perform set_config('request.jwt.claim.sub',blocked::text,true);
 begin perform public.expense_overview(blocked);raise exception 'blocked';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.expense_transition(reviewer,'funds',bill);raise exception 'reviewer funds';exception when insufficient_privilege then null;end;
 begin perform public.expense_transition(reviewer,'send',req);raise exception 'reviewer issue';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',boss::text,true);
 perform public.expense_transition(boss,'funds',jsonb_build_object('amount',450,'item','Reserve','day',d,'key',gen_random_uuid()));
 h:=public.expense_transition(boss,'send',req);
 begin perform public.expense_transition(boss,'send',req||jsonb_build_object('key',gen_random_uuid()));raise exception 'overspend' using errcode='23514';
 exception when sqlstate 'P0001' then if sqlerrm<>'INSUFFICIENT_CASH' then raise;end if;end;
 begin perform public.expense_transition(boss,'accept',jsonb_build_object('id',h));raise exception 'sender approval';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',lead_id::text,true);
 perform public.expense_transition(lead_id,'decline',jsonb_build_object('id',h,'note','Wrong amount'));
 perform set_config('request.jwt.claim.sub',adm::text,true);
 h:=public.expense_transition(adm,'send',req||jsonb_build_object('key',gen_random_uuid()));
 perform set_config('request.jwt.claim.sub',lead_id::text,true);
 perform public.expense_transition(lead_id,'accept',jsonb_build_object('id',h));
 begin perform public.expense_transition(lead_id,'accept',jsonb_build_object('id',h));raise exception 'replay';exception when no_data_found then null;end;
 req:=jsonb_build_object('recipient',worker,'amount',400,'flow','allocate','key',gen_random_uuid());
 begin perform public.expense_transition(lead_id,'send',req||jsonb_build_object('recipient',observer));raise exception 'wrong target';exception when insufficient_privilege then null;end;
 h:=public.expense_transition(lead_id,'send',req);
 perform set_config('request.jwt.claim.sub',peer::text,true);
 view_data:=public.expense_overview(peer);
 if view_data#>>'{custody,records}'<>'[]' or jsonb_array_length(view_data#>'{custody,wallets}')<>1 or view_data->>'entries'<>'[]' then raise exception 'peer leak';end if;
 begin perform public.expense_transition(peer,'accept',jsonb_build_object('id',h));raise exception 'other recipient';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',worker::text,true);
 perform public.expense_transition(worker,'accept',jsonb_build_object('id',h));
 inv:=public.expense_transition(worker,'invoice',bill||jsonb_build_object('mime','image/png','image','iVBORw0KGgoAAAAN'));
 if public.expense_image(worker,inv) is null then raise exception 'own image';end if;
 rec:=bill||jsonb_build_object('id',inv,'revision',1);
 if (public.expense_overview(worker)#>>'{custody,wallets,0,available}')::numeric<>100 then raise exception 'reservation'; end if;
 begin perform public.expense_transition(worker,'edit',rec||'{"amount":501}');raise exception 'overdraw edit' using errcode='23514';
 exception when sqlstate 'P0001' then if sqlerrm<>'INSUFFICIENT_CASH' then raise;end if;end;
 perform public.expense_transition(worker,'edit',rec||'{"amount":250}');
 perform set_config('request.jwt.claim.sub',lead_id::text,true);
 view_data:=public.expense_overview(lead_id);
 if view_data->>'manager' is distinct from 'false' or view_data->>'entries'<>'[]'
   or view_data#>>'{custody,role}' is distinct from 'custodian'
   or jsonb_array_length(view_data#>'{custody,wallets}')<>1
   or view_data#>>'{custody,wallets,0,holder}' is distinct from lead_id::text
   or view_data#>>'{custody,closed}' is not null or view_data#>>'{custody,blocked}' is not null
   or exists(select from jsonb_array_elements(view_data#>'{custody,counts}') c where c->>'holder' is distinct from lead_id::text)
   or not exists(select from jsonb_array_elements(view_data#>'{custody,records}') hnd
     where hnd->>'status'='accepted' and hnd->>'fromName'='Synthetic admin')
   or public.expense_image(lead_id,inv) is not null then raise exception 'custodian privacy';end if;
 begin perform public.expense_transition(lead_id,'approve',rec||'{"revision":2}');raise exception 'custodian review';exception when no_data_found then null;end;
 begin perform public.expense_transition(lead_id,'remove',rec||'{"revision":2}');raise exception 'custodian remove';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.expense_transition(reviewer,'approve',rec||'{"revision":2}');
 perform set_config('request.jwt.claim.sub',worker::text,true);
 if (public.expense_overview(worker)#>>'{custody,wallets,0,available}')::numeric<>150 then raise exception 'double debit';end if;
 h:=public.expense_transition(worker,'send',jsonb_build_object('recipient',lead_id,'amount',150,'flow','return','key',gen_random_uuid()));
 perform set_config('request.jwt.claim.sub',lead_id::text,true);
 perform public.expense_transition(lead_id,'accept',jsonb_build_object('id',h));
 h:=public.expense_transition(lead_id,'send',jsonb_build_object('recipient',boss,'amount',100,'flow','deposit','key',gen_random_uuid()));
 perform set_config('request.jwt.claim.sub',boss::text,true);
 perform public.expense_transition(boss,'accept',jsonb_build_object('id',h));
 h:=public.expense_transition(boss,'send',jsonb_build_object('recipient',lead_id,'fresh',true,'amount',1000,'flow','issue','key',gen_random_uuid()));
 perform set_config('request.jwt.claim.sub',lead_id::text,true);
 perform public.expense_transition(lead_id,'accept',jsonb_build_object('id',h));
 inv:=public.expense_transition(lead_id,'invoice',bill||jsonb_build_object('key',gen_random_uuid()));
 if public.expense_overview(lead_id)#>>'{entries,0,id}' is distinct from inv::text then raise exception 'own invoice';end if;
 begin perform public.expense_transition(lead_id,'approve',jsonb_build_object('id',inv,'revision',1));raise exception 'self approval' using errcode='23514';
 exception when sqlstate 'P0001' then if sqlerrm<>'SECOND_REVIEWER' then raise;end if;end;
 perform public.expense_transition(lead_id,'remove',jsonb_build_object('id',inv,'revision',1));
end $exercise$;
reset role;
do $verify$
begin
 update expense_private.members set full_access=false where duty='custodian';
 if not exists(select from expense_private.participants where account=current_setting('fixture.lead')::uuid and duty='custodian' and not full_access)
   then raise exception 'personal duty'; end if;
 if (select available from expense_private.cash_totals())<>1200 or
    (select available from expense_private.wallets where holder is null)<>100 or
    (select available from expense_private.wallets where holder=current_setting('fixture.lead')::uuid)<>1100 or
    (select sum(available) from expense_private.wallets)<>1200 then raise exception 'reconciliation'; end if;
 if not exists(select from public.notifications where event_type='expense_handover' and user_id=current_setting('fixture.member')::uuid)
   then raise exception 'missing notification';end if;
 update expense_private.period set starts=starts-7,first_day=first_day-7;
 -- A synthetic confirmed handover during the prior week.
 perform set_config('expense.action','funds',true);
 insert into expense_private.entries(owner_id,day,kind,item,amount,changed_by,request_key,status,posted_on)
   select current_setting('fixture.boss')::uuid,starts,'funds','Prior week',50,current_setting('fixture.boss')::uuid,
   gen_random_uuid(),'approved',starts from expense_private.period;
 insert into expense_private.handovers(id,sender,recipient,flow,amount,sent,note,status,answered,decided_by)
   select gen_random_uuid(),current_setting('fixture.boss')::uuid,current_setting('fixture.lead')::uuid,'issue',30,starts+2,'','accepted',starts+2,current_setting('fixture.lead')::uuid from expense_private.period;
end $verify$;
set local role authenticated;
do $weekly$
declare
 boss uuid:=current_setting('fixture.boss')::uuid; lead_id uuid:=current_setting('fixture.lead')::uuid;
 v jsonb; rec jsonb; closure uuid;
begin
 perform set_config('request.jwt.claim.sub',lead_id::text,true);
 v:=public.expense_overview(lead_id)->'custody';
 rec:=jsonb_build_object('week',v->'week','expected',30,'amount',30,'key',gen_random_uuid());
 begin perform public.expense_transition(lead_id,'close',rec);raise exception 'closing role';exception when insufficient_privilege then null;end;
 perform public.expense_transition(lead_id,'count',rec||'{"amount":27,"note":"Recount"}');
 perform set_config('request.jwt.claim.sub',boss::text,true);
 begin perform public.expense_transition(boss,'close',rec||jsonb_build_object('version',public.expense_overview(boss)#>'{custody,version}','amount',20));raise exception 'count mismatch' using errcode='23514';
 exception when sqlstate 'P0001' then if sqlerrm<>'UNRESOLVED' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',lead_id::text,true);
 perform public.expense_transition(lead_id,'count',rec);
 perform set_config('request.jwt.claim.sub',boss::text,true);
 closure:=public.expense_transition(boss,'close',rec||jsonb_build_object('version',public.expense_overview(boss)#>'{custody,version}','amount',20));
 begin perform public.expense_transition(boss,'invoice',jsonb_build_object('day',v->'week'));raise exception 'backdate' using errcode='23514';
 exception when sqlstate 'P0001' then if sqlerrm<>'WEEK_LOCKED' then raise;end if;end;
 perform public.expense_transition(boss,'reopen',jsonb_build_object('key',gen_random_uuid(),'id',closure,'week',public.expense_overview(boss)#>'{custody,week}','note','Recount'));
end $weekly$;
select 'PASS identity, privacy, transfers, returns, reservations, invoice controls, totals, weekly close and reopening' as custody;
rollback;
