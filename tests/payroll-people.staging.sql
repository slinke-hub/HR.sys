-- Only Security Staging or a disposable payroll fixture. All writes roll back.
begin;
set local statement_timeout='25s';
do $seed$
declare who uuid; n int; label text;
begin
 if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid') then
   raise exception 'Security Staging required';
 end if;
 foreach label in array array['manager','other','first','second'] loop
   who:=gen_random_uuid();
   perform set_config('fixture.'||label,who::text,true);
   select x into strict n from generate_series(9000,9999)x where not exists(select from public.profiles where emp_index=x) limit 1;
   insert into auth.users(id,email) values(who,'test-payroll-person-'||label||'@hrsys-staging.invalid');
   insert into public.profiles(id,full_name,role,is_active,task_email_notifications,emp_index)
     values(who,'Synthetic '||label,case when label in ('manager','other') then 'ADMIN' else 'EMPLOYEE' end,true,false,n);
 end loop;
 if has_table_privilege('authenticated','payroll_private.people','select')
    or has_function_privilege('anon','public.payroll_add_people(jsonb)','execute') then raise exception 'grants';end if;
end $seed$;
set local role authenticated;
do $exercise$
declare
 manager_id uuid:=current_setting('fixture.manager')::uuid;
 other_id uuid:=current_setting('fixture.other')::uuid;
 a uuid:=current_setting('fixture.first')::uuid;
 b uuid:=current_setting('fixture.second')::uuid;
 payee jsonb; emp jsonb; amount jsonb; draft jsonb; saved jsonb; released jsonb; expected uuid;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin perform public.payroll_add_people('[{"employee_name":"Not allowed"}]'); raise exception 'employee created payee';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 begin perform public.payroll_add_people('[{"employee_name":"Synthetic first"}]');raise exception 'employee recreated';
 exception when raise_exception then if sqlerrm<>'PAYROLL_PERSON_EXISTS' then raise; end if;end;
 begin perform public.payroll_add_people('[{"employee_name":"Payroll Example"},{"employee_name":"payroll  example"}]');
 raise exception 'duplicate name';exception when unique_violation then null;end;
 payee:=public.payroll_add_people('[{"employee_name":"Payroll Example","source_code":"TEMP-67"},{"employee_name":"تجربة الرواتب"}]')->0;
 expected:=(payee->>'employee_id')::uuid;
 perform set_config('fixture.payee',expected::text,true);
 if expected is null or payee->>'employee_code' not like 'PR-%' or (payee->>'payroll_only')::boolean is not true then raise exception 'identity';end if;
 select value into strict emp from jsonb_array_elements(public.payroll_review_inputs('2026-12')) where value->>'employee_id'=a::text;
 amount:='{"month_year":"2026-12","days":15,"base_salary":6000,"actual_salary":3000,"previous_loan":1565,"new_loan":500,"loan_deduction":700,"remaining_loan":1365,"bonus":200,"deductions":100,"modad":400,"net_pay":2000,"payment_method":"Cash","payroll_note":"Synthetic"}';
 draft:=jsonb_build_array(jsonb_build_object('employee_id',expected,'days','15','selected',true),
    jsonb_build_object('employee_id',a,'days','15','selected',true));
 saved:=public.payroll_draft('2026-12','save',null,draft);
 if public.payroll_draft('2026-12','load',null,null)->'items' is distinct from draft then raise exception 'resume';end if;
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 if public.payroll_draft('2026-12','load',null,null)->>'items'<>'[]' then raise exception 'other manager';end if;
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 begin
  perform public.payroll_draft('2026-12','release',(saved->>'revision')::uuid,
    jsonb_build_array(emp||amount,payee||amount||'{"net_pay":5}'));
  raise exception 'accepted invalid total';
 exception when raise_exception then if sqlerrm<>'Recheck payroll inputs' then raise;end if;end;
 if exists(select from public.released_payslips where employee_id=a or payroll_person_id=expected) then raise exception 'partial release';end if;
 released:=public.payroll_draft('2026-12','release',(saved->>'revision')::uuid,
    jsonb_build_array(emp||amount||'{"payroll_only":true}',payee||amount||'{"payroll_only":false}'));
 if released->>'released'<>'2' or not exists(select from public.released_payslips where payroll_person_id=expected and employee_id is null and net_pay=2000)
    or not exists(select from public.released_payslips where employee_id=a and payroll_person_id is null)
    or public.payroll_draft('2026-12','load',null,null)->>'items'<>'[]' then raise exception 'mixed release';end if;
 begin perform public.release_reviewed_payslips('2026-12',jsonb_build_array(payee||amount));raise exception 'double release';
 exception when raise_exception then if sqlerrm<>'Recheck payroll inputs' then raise;end if;end;
 if not exists(select from jsonb_array_elements(public.payroll_review_inputs('2027-01')) p
    where (p->>'employee_id')::uuid=expected and (p->>'previous_loan')::numeric=1365 and p->>'source_code'='TEMP-67')
    then raise exception 'loan rollover';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if exists(select from public.released_payslips where payroll_person_id is not null) then raise exception 'payroll-only leak';end if;
end $exercise$;
reset role;
do $$begin
 if exists(select from public.profiles where id=current_setting('fixture.payee')::uuid or full_name='Payroll Example')
    or exists(select from auth.users where id=current_setting('fixture.payee')::uuid) then raise exception 'account created';end if;
end$$;
select 'PASS payroll-only identities, no accounts, mixed release, access, duplicate checks and loan carryover' as verification;
rollback;
