-- Historical releases retain their original breakdown. Only the reviewed
-- release function writes new payroll records. Existing grants and RLS remain.
begin;
set local lock_timeout='5s';
alter table public.released_payslips
    add column employee_code text,
    add column payroll_name_ar text,
    add column days numeric,
    add column actual_salary numeric,
    add column previous_loan numeric,
    add column new_loan numeric,
    add column loan_deduction numeric,
    add column remaining_loan numeric,
    add column bonus numeric,
    add column modad numeric,
    add column payment_method text,
    add column payroll_note text;

-- Preserve the existing roster and attendance checks. Payroll balances are
-- per employee UUID. A month without a release has no loan movement.
alter function public.payroll_review_inputs(text) rename to payroll_roster_before_loans;
revoke all on function public.payroll_roster_before_loans(text) from public,anon,authenticated;
create function public.payroll_review_inputs(p_month text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare roster jsonb;
begin
    if not public.payroll_manager_allowed() then raise insufficient_privilege; end if;
    roster:=public.payroll_roster_before_loans(p_month);
    return (
      select coalesce(jsonb_agg(r.item||jsonb_build_object(
        'employee_code',case when p.emp_index is not null then 'MQ-'||case when p.emp_index<10 then '0' else '' end||p.emp_index::text end,
        'payroll_name_ar',nullif(trim(to_jsonb(p)->>'display_name_ar'),''),
        'previous_loan',(
            select s.remaining_loan from public.released_payslips s
            where s.employee_id=p.id and s.month_year<p_month and s.remaining_loan is not null
            order by s.month_year desc limit 1),
        'future_release',exists(select from public.released_payslips s
            where s.employee_id=p.id and s.month_year>p_month and s.remaining_loan is not null)
      ) order by p.emp_index,p.id),'[]'::jsonb)
      from jsonb_array_elements(roster) r(item)
      join public.profiles p on p.id=(r.item->>'employee_id')::uuid
    );
end $$;
revoke all on function public.payroll_review_inputs(text) from public,anon;
grant execute on function public.payroll_review_inputs(text) to authenticated;

create or replace function public.release_reviewed_payslips(p_month text,p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare inputs jsonb; inserted integer;
begin
    if not public.payroll_manager_allowed() then raise insufficient_privilege; end if;
    if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 1000
        then raise exception 'Invalid batch'; end if;
    -- Serialize adjacent months too. Read fresh balances after taking the lock.
    perform pg_advisory_xact_lock(61928,0);
    inputs:=public.payroll_review_inputs(p_month);
    with candidates as (
        select r.*,i.payroll_name_ar,round(r.base_salary*r.days/30,2) as actual,
            r.previous_loan+r.new_loan-r.loan_deduction as remaining
        from jsonb_to_recordset(p_rows) r(employee_id uuid,employee_code text,employee_name text,month_year text,
            days numeric,base_salary numeric,actual_salary numeric,previous_loan numeric,new_loan numeric,
            loan_deduction numeric,remaining_loan numeric,bonus numeric,deductions numeric,modad numeric,
            net_pay numeric,payment_method text,payroll_note text)
        join jsonb_to_recordset(inputs) i(employee_id uuid,employee_code text,employee_name text,payroll_name_ar text,
            released boolean,future_release boolean,previous_loan numeric)
            using (employee_id,employee_code,employee_name)
        where not i.released and not i.future_release and r.month_year=p_month and trim(r.employee_name)<>''
          and (i.previous_loan is null or i.previous_loan=r.previous_loan)
          and r.days<=31 and r.payment_method in ('-','Modad','Cash','Transfer')
          and length(coalesce(r.payroll_note,''))<=500
          and not exists(select from unnest(array[r.days,r.base_salary,r.actual_salary,r.previous_loan,
              r.new_loan,r.loan_deduction,r.remaining_loan,r.bonus,r.deductions,r.modad,r.net_pay]) amount
              where amount is null or amount<0 or amount>999999999.99 or amount<>round(amount,2))
    ), checked as (
        select c.*,actual-loan_deduction+bonus-deductions-modad as net from candidates c
    )
    insert into public.released_payslips(employee_id,employee_code,employee_name,payroll_name_ar,month_year,
        days,base_salary,actual_salary,previous_loan,new_loan,loan_deduction,remaining_loan,
        bonus,deductions,modad,net_pay,payment_method,payroll_note,released_by)
    select employee_id,employee_code,employee_name,payroll_name_ar,p_month,
        days,base_salary,actual,previous_loan,new_loan,loan_deduction,remaining,
        bonus,deductions,modad,net,payment_method,payroll_note,auth.uid()
    from checked where actual_salary=actual and remaining_loan=remaining and net_pay=net;

    get diagnostics inserted=row_count;
    if inserted<>jsonb_array_length(p_rows) then raise exception 'Recheck payroll inputs'; end if;
    return inserted;
end $$;
notify pgrst,'reload schema';
commit;
