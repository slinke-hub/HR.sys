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
   insert into auth.users(id,email) values(who,'test-payroll-draft-'||label||'@hrsys-staging.invalid');
   insert into public.profiles(id,full_name,role,is_active,task_email_notifications,emp_index)
     values(who,'Synthetic '||label,case when label in ('manager','other') then 'ADMIN' else 'EMPLOYEE' end,true,false,n);
 end loop;
 if has_table_privilege('authenticated','payroll_private.monthly_drafts','select')
    or has_function_privilege('anon','public.payroll_draft(text,text,uuid,jsonb)','execute') then raise exception 'grants';end if;
end $seed$;
set local role authenticated;
do $exercise$
declare
 manager_id uuid:=current_setting('fixture.manager')::uuid;
 other_id uuid:=current_setting('fixture.other')::uuid;
 a uuid:=current_setting('fixture.first')::uuid;
 b uuid:=current_setting('fixture.second')::uuid;
 draft jsonb; roster jsonb; r jsonb; saved jsonb; rev uuid; changed uuid;
begin
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 roster:=public.payroll_review_inputs('2026-12');
 select value into strict r from jsonb_array_elements(roster) where value->>'employee_id'=a::text;
 r:=r||'{"month_year":"2026-12","days":15,"base_salary":6000,"actual_salary":3000,"previous_loan":1565,"new_loan":500,"loan_deduction":700,"remaining_loan":1365,"bonus":200,"deductions":100,"modad":400,"net_pay":2000,"payment_method":"Cash","payroll_note":"Synthetic"}'::jsonb;
 draft:=jsonb_build_array(jsonb_build_object('employee_id',a,'days','15','selected',true),
    jsonb_build_object('employee_id',b,'base_salary','','selected',false));
 saved:=public.payroll_draft('2026-12','save',null,draft);
 rev:=(saved->>'revision')::uuid;
 if rev is null or public.payroll_draft('2026-12','load',null,null)->'items' is distinct from draft
   or public.payroll_draft('2027-01','load',null,null)->>'items'<>'[]'
   or exists(select from public.released_payslips where employee_id=a) then raise exception 'save scope';end if;
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 if public.payroll_draft('2026-12','load',null,null)->>'items'<>'[]' then raise exception 'other manager';end if;
 begin perform public.payroll_draft('2026-12','save',rev,draft);raise exception 'foreign revision';
 exception when raise_exception then if sqlerrm<>'DRAFT_CHANGED' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin perform public.payroll_draft('2026-12','load',null,null);raise exception 'employee read';
 exception when insufficient_privilege then null;end;
 begin perform public.payroll_draft('2026-12','save',null,draft);raise exception 'employee save';
 exception when insufficient_privilege then null;end;
 begin perform public.payroll_draft('2026-12','release',null,jsonb_build_array(r));raise exception 'employee release';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 changed:=(public.payroll_draft('2026-12','save',rev,draft)->>'revision')::uuid;
 begin perform public.payroll_draft('2026-12','save',rev,draft);raise exception 'stale tab';
 exception when raise_exception then if sqlerrm<>'DRAFT_CHANGED' then raise;end if;end;
 begin perform public.payroll_draft('2026-12','release',rev,jsonb_build_array(r));raise exception 'stale release';
 exception when raise_exception then if sqlerrm<>'DRAFT_CHANGED' then raise;end if;end;
 begin perform public.payroll_draft('2026-12','release',changed,jsonb_build_array(r||'{"net_pay":9000}'));raise exception 'tampered net';
 exception when raise_exception then if sqlerrm<>'Recheck payroll inputs' then raise;end if;end;
 if public.payroll_draft('2026-12','load',null,null)->'items' is distinct from draft then raise exception 'lost draft';end if;
 if public.payroll_draft('2026-12','release',changed,jsonb_build_array(r))->>'released'<>'1' then raise exception 'release';end if;
 saved:=public.payroll_draft('2026-12','load',null,null);
 if saved->'items' is distinct from jsonb_build_array(draft->1) then raise exception 'retained rows';end if;
 begin perform public.payroll_draft('2026-12','save',(saved->>'revision')::uuid,draft);raise exception 'released edited';
 exception when raise_exception then if sqlerrm<>'CHECK_DRAFT' then raise;end if;end;
 if not exists(select from jsonb_array_elements(public.payroll_review_inputs('2027-01')) x
     where x->>'employee_id'=a::text and (x->>'previous_loan')::numeric=1365) then raise exception 'carry';end if;
end $exercise$;
select 'PASS draft isolation, concurrent changes, monthly scope, partial release, locked slips and loan carryover' as verification;
rollback;
