-- Additional payroll identities are not accounts. Keep all direct access private.
begin;
set local lock_timeout='5s';
create function payroll_private.name_key(v text) returns text
language sql immutable strict set search_path='' as $$
    select trim(regexp_replace(translate(lower(normalize(v)), 'إأآٱـًٌٍَُِّْٰ','اااا'), '[[:space:]]+', ' ', 'g'))
$$;
revoke all on function payroll_private.name_key(text) from public,anon,authenticated;
create table payroll_private.people (
    id uuid primary key default gen_random_uuid(),
    code text not null unique default ('PR-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
    full_name text not null,
    source_code text unique,
    created_by uuid not null,
    created_at timestamptz not null default now()
);
create unique index payroll_person_name on payroll_private.people(payroll_private.name_key(full_name));
alter table payroll_private.people enable row level security;
revoke all on payroll_private.people from public,anon,authenticated;

-- Existing employee policies require employee_id = auth.uid() for personal reads.
-- Payroll-only slips never get an employee_id. Only payroll managers can view them.
alter table public.released_payslips
    add column payroll_person_id uuid references payroll_private.people(id),
    add constraint payroll_one_identity check (payroll_person_id is null or (employee_id is null and released_by is not null));
create unique index payroll_only_person_month on public.released_payslips(payroll_person_id,month_year)
    where payroll_person_id is not null;

alter function public.payroll_review_inputs(text) set schema payroll_private;
revoke all on function payroll_private.payroll_review_inputs(text) from public,anon,authenticated;
create function public.payroll_review_inputs(p_month text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare regular jsonb;
begin
    if auth.uid() is null or not public.payroll_manager_allowed() then raise insufficient_privilege; end if;
    regular:=payroll_private.payroll_review_inputs(p_month);
    return regular || (select coalesce(jsonb_agg(jsonb_build_object(
        'employee_id',p.id,'employee_code',p.code,'employee_name',p.full_name,'payroll_only',true,
        'source_code',p.source_code,'base_salary',prev.base_salary,'previous_loan',prev.remaining_loan,
        'released',exists(select from public.released_payslips s where s.payroll_person_id=p.id and s.month_year=p_month),
        'future_release',exists(select from public.released_payslips s where s.payroll_person_id=p.id and s.month_year>p_month)
    ) order by p.code),'[]'::jsonb)
    from payroll_private.people p left join lateral (
        select s.base_salary,s.remaining_loan from public.released_payslips s
        where s.payroll_person_id=p.id and s.month_year<p_month order by s.month_year desc limit 1
    ) prev on true);
end $$;
revoke all on function public.payroll_review_inputs(text) from public,anon;
grant execute on function public.payroll_review_inputs(text) to authenticated;

-- Called only after the entire sheet validates and the manager confirms the displayed names.
create function public.payroll_add_people(p_people jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; label text; ref text; who payroll_private.people; added jsonb:='[]';
begin
    if auth.uid() is null or not public.payroll_manager_allowed() then raise insufficient_privilege; end if;
    if p_people is null or jsonb_typeof(p_people)<>'array' or jsonb_array_length(p_people) not between 1 and 1000
        or octet_length(p_people::text)>1048576 then raise check_violation; end if;
    perform pg_advisory_xact_lock(61928,0);
    for item in select value from jsonb_array_elements(p_people) loop
        label:=trim(regexp_replace(item->>'employee_name','[[:space:]]+',' ','g'));
        ref:=nullif(upper(trim(item->>'source_code')),'');
        if jsonb_typeof(item->'employee_name') is distinct from 'string' or length(label)>120
            or payroll_private.name_key(label)='' or label ~ '^[=+@-]' or label ~ U&'[\200B-\200F\202A-\202E\2060-\206F\FEFF]'
            or ref is not null and (ref !~ '^[A-Z0-9][A-Z0-9._-]{0,31}$' or ref like 'PR-%'
                or (ref like 'MQ%' and ref !~ '^MQ-([0-9]{2}|[1-9][0-9]{2,})$') or ref ~ '^[0-9]+$')
        then raise exception 'INVALID_PAYROLL_PERSON'; end if;
        if exists(select from public.profiles p where
             payroll_private.name_key(label) in (payroll_private.name_key(p.full_name),payroll_private.name_key(to_jsonb(p)->>'display_name_ar'))
             or (p.emp_index is not null and ref='MQ-'||case when p.emp_index<10 then '0' else '' end||p.emp_index::text))
        then raise exception 'PAYROLL_PERSON_EXISTS'; end if;
        insert into payroll_private.people(full_name,source_code,created_by) values(label,ref,auth.uid()) returning * into who;
        added:=added||jsonb_build_array(jsonb_build_object('employee_id',who.id,'employee_code',who.code,
            'employee_name',who.full_name,'source_code',who.source_code,'payroll_only',true,
            'released',false,'future_release',false,'previous_loan',null));
    end loop;
    return added;
end $$;
revoke all on function public.payroll_add_people(jsonb) from public,anon;
grant execute on function public.payroll_add_people(jsonb) to authenticated;

-- The manager, calculation, loan and duplicate checks apply to both kinds of row.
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
        select r.*,i.payroll_name_ar,i.payroll_only,round(r.base_salary*r.days/30,2) as actual,
            r.previous_loan+r.new_loan-r.loan_deduction as remaining
        from jsonb_to_recordset(p_rows) r(employee_id uuid,employee_code text,employee_name text,month_year text,
            days numeric,base_salary numeric,actual_salary numeric,previous_loan numeric,new_loan numeric,
            loan_deduction numeric,remaining_loan numeric,bonus numeric,deductions numeric,modad numeric,
            net_pay numeric,payment_method text,payroll_note text)
        join jsonb_to_recordset(inputs) i(employee_id uuid,employee_code text,employee_name text,payroll_name_ar text,payroll_only boolean,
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
    insert into public.released_payslips(employee_id,payroll_person_id,employee_code,employee_name,payroll_name_ar,month_year,
        days,base_salary,actual_salary,previous_loan,new_loan,loan_deduction,remaining_loan,
        bonus,deductions,modad,net_pay,payment_method,payroll_note,released_by)
    select case when payroll_only is not true then employee_id end,
        case when payroll_only then employee_id end,employee_code,employee_name,payroll_name_ar,p_month,
        days,base_salary,actual,previous_loan,new_loan,loan_deduction,remaining,
        bonus,deductions,modad,net,payment_method,payroll_note,auth.uid()
    from checked where actual_salary=actual and remaining_loan=remaining and net_pay=net;

    get diagnostics inserted=row_count;
    if inserted<>jsonb_array_length(p_rows) then raise exception 'Recheck payroll inputs'; end if;
    return inserted;
end $$;
notify pgrst,'reload schema';
commit;
