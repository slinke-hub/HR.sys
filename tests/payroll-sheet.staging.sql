-- Only Security Staging or a disposable payroll fixture. All writes roll back.
begin;
set local statement_timeout='25s';
do $seed$
declare who uuid; n int; label text;
begin
 if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid') then
   raise exception 'Security Staging required';
 end if;
 foreach label in array array['manager','first','second'] loop
   who:=gen_random_uuid();
   perform set_config('fixture.'||label,who::text,true);
   select x into strict n from generate_series(9000,9999)x where not exists(select from public.profiles where emp_index=x) limit 1;
   insert into auth.users(id,email) values(who,'test-payroll-sheet-'||label||'@hrsys-staging.invalid');
   insert into public.profiles(id,full_name,role,is_active,task_email_notifications,emp_index)
     values(who,'Synthetic '||label,case when label='manager' then 'ADMIN' else 'EMPLOYEE' end,true,false,n);
 end loop;
 if has_function_privilege('authenticated','public.payroll_roster_before_loans(text)','execute')
   or has_function_privilege('anon','public.payroll_review_inputs(text)','execute') then raise exception 'grants';end if;
end $seed$;
set local role authenticated;
do $exercise$
declare
 manager_id uuid:=current_setting('fixture.manager')::uuid;
 a uuid:=current_setting('fixture.first')::uuid;
 b uuid:=current_setting('fixture.second')::uuid;
 input jsonb; r jsonb; other_row jsonb; bad jsonb;
begin
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 input:=public.payroll_review_inputs('2026-12');
 select value into strict r from jsonb_array_elements(input) where value->>'employee_id'=a::text;
 select value into strict other_row from jsonb_array_elements(input) where value->>'employee_id'=b::text;
 if r->>'previous_loan' is not null then raise exception 'opening loan'; end if;
 r:=r||'{"month_year":"2026-12","days":30,"base_salary":3000,"actual_salary":3000,"previous_loan":1565,"new_loan":500,"loan_deduction":700,"remaining_loan":1365,"bonus":200,"deductions":100,"modad":400,"net_pay":2000,"payment_method":"Cash","payroll_note":"Synthetic"}'::jsonb;
 other_row:=other_row||'{"month_year":"2026-12","days":15,"base_salary":7000.01,"actual_salary":3500.01,"previous_loan":0,"new_loan":0,"loan_deduction":0,"remaining_loan":0,"bonus":0,"deductions":0,"modad":3500.01,"net_pay":0,"payment_method":"Modad"}'::jsonb;
 for bad in select value from jsonb_array_elements('[{"actual_salary":90000},{"remaining_loan":1364},{"loan_deduction":3000,"remaining_loan":-935},{"net_pay":2100},{"days":32},{"payment_method":"unknown"},{"new_loan":0.005},{"employee_code":"invalid"}]') loop
    begin
      perform public.release_reviewed_payslips('2026-12',jsonb_build_array(other_row,r||bad));
      raise exception 'invalid row accepted';
    exception when raise_exception then if sqlerrm<>'Recheck payroll inputs' then raise;end if;end;
 end loop;
 if exists(select from public.released_payslips where employee_id in (a,b)) then raise exception 'partial batch'; end if;
 if public.release_reviewed_payslips('2026-12',jsonb_build_array(r,other_row))<>2 then raise exception 'release';end if;
 input:=public.payroll_review_inputs('2027-01');
 if not exists(select from jsonb_array_elements(input) x where x->>'employee_id'=a::text and (x->>'previous_loan')::numeric=1365)
    or not exists(select from jsonb_array_elements(input) x where x->>'employee_id'=b::text and (x->>'previous_loan')::numeric=0)
    then raise exception 'carry'; end if;
 r:=r||'{"month_year":"2027-01"}'::jsonb;
 begin perform public.release_reviewed_payslips('2027-01',jsonb_build_array(r));raise exception 'stale carry';
 exception when raise_exception then if sqlerrm<>'Recheck payroll inputs' then raise;end if;end;
 r:=r||'{"previous_loan":1365,"remaining_loan":1165}'::jsonb;
 perform public.release_reviewed_payslips('2027-01',jsonb_build_array(r));
 begin perform public.release_reviewed_payslips('2027-01',jsonb_build_array(r));raise exception 'duplicate';
 exception when raise_exception then if sqlerrm<>'Recheck payroll inputs' then raise;end if;end;
 begin perform public.release_reviewed_payslips('2026-11',jsonb_build_array(r||'{"month_year":"2026-11"}'));raise exception 'backdate';
 exception when raise_exception then if sqlerrm<>'Recheck payroll inputs' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if (select count(*) from public.released_payslips)<>2 or exists(select from public.released_payslips where employee_id<>a) then raise exception 'private slips';end if;
 begin perform public.payroll_review_inputs('2027-02');raise exception 'unauthorized roster';
 exception when insufficient_privilege then null;end;
 begin perform public.release_reviewed_payslips('2027-02',jsonb_build_array(r));raise exception 'unauthorized release';
 exception when insufficient_privilege then null;end;
end $exercise$;
select 'PASS payroll formulas, opening, year rollover, stale balances, atomic batch, duplicate and access controls' as verification;
rollback;
