-- Requires the existing payroll, permission and attendance schemas.
-- Legacy payslips remain immutable. NULL means the breakdown wasn't recorded.
begin;
alter table public.released_payslips
    add column housing_allowance numeric,
    add column transportation_allowance numeric,
    add column other_allowances numeric,
    add column overtime_hours numeric,
    add column released_by uuid;

create unique index released_reviewed_employee_month
    on public.released_payslips(employee_id, month_year) where released_by is not null;

create function public.payroll_manager_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select from public.profiles p
        where p.id = auth.uid() and p.is_active is true and (
            regexp_replace(upper(trim(p.role::text)), '[ _-]+', ' ', 'g')
                in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR')
            or (
                regexp_replace(upper(trim(p.job_title)), '[ _-]+', ' ', 'g')
                    in ('FINANCE MANAGER','ACCOUNTANT MANAGER')
                and (exists (select from public.user_permissions u
                            where u.user_id = p.id and u.allowed_pages::jsonb ? 'payroll')
                    or exists (select from public.role_permissions r
                            where (upper(r.role) = upper(p.role::text) or r.role = 'DEPT_' || p.department_id::text)
                              and r.allowed_pages::jsonb ? 'payroll'))
            )
        )
    );
$$;

alter table public.released_payslips enable row level security;
revoke all on public.released_payslips from public, anon, authenticated;
grant select on public.released_payslips to authenticated;
-- Restrictive policies also constrain any earlier permissive manager policies.
create policy payroll_read on public.released_payslips for select to authenticated
    using (employee_id = auth.uid() or public.payroll_manager_allowed());
create policy payroll_scope on public.released_payslips as restrictive for select to authenticated
    using (public.payroll_manager_allowed() or (employee_id = auth.uid() and exists (
        select from public.profiles p where p.id = auth.uid() and p.is_active is true
    )));
create policy payroll_no_direct_insert on public.released_payslips as restrictive
    for insert to authenticated with check (false);
create policy payroll_no_direct_update on public.released_payslips as restrictive
    for update to authenticated using (false);
create policy payroll_no_direct_delete on public.released_payslips as restrictive
    for delete to authenticated using (false);

-- Employee loans have a separate request approval workflow.
do $$
declare t text;
begin
    foreach t in array array['payroll_settings','commission_tiers','monthly_sales','absences','payroll_adjustments']
    loop
        if to_regclass('public.' || t) is not null then
            execute format('alter table public.%I enable row level security', t);
            execute format('revoke all on public.%I from public, anon', t);
            execute format('create policy payroll_only on public.%I as restrictive for all to authenticated
                using (public.payroll_manager_allowed()) with check (public.payroll_manager_allowed())', t);
        end if;
    end loop;
end $$;

-- One JSON value avoids truncation at the API row limit. Missing or incomplete
-- attendance is unknown, never an implied zero or an approved monetary amount.
create function public.payroll_review_inputs(p_month text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare first_day date;
begin
    if not public.payroll_manager_allowed() then raise insufficient_privilege; end if;
    if p_month is null or p_month !~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' then raise exception 'Invalid period'; end if;
    first_day := (p_month || '-01')::date;
    return (
        with hours as (
            select a.employee_id, case when bool_and(a.clock_in_time is not null
                    and a.clock_out_time is not null and a.clock_out_time > a.clock_in_time
                    and a.clock_out_type is distinct from 'AUTO'
                    and a.overtime_hours is not null and a.overtime_hours >= 0)
                then round(sum(a.overtime_hours)::numeric, 2) end as overtime_hours
            from public.attendance a
            where a.date >= first_day and a.date < first_day + interval '1 month'
            group by a.employee_id
        )
        select coalesce(jsonb_agg(jsonb_build_object(
            'employee_id', p.id, 'employee_name', p.full_name, 'base_salary', to_jsonb(p)->'base_salary',
            'overtime_hours', h.overtime_hours,
            'overtime_enabled', (select is_overtime_enabled from public.payroll_settings where id = 1),
            'released', exists (select from public.released_payslips s
                where s.employee_id = p.id and s.month_year = p_month)
        ) order by p.full_name, p.id), '[]'::jsonb)
        from public.profiles p left join hours h on h.employee_id = p.id where p.is_active is true
    );
end $$;

create function public.release_reviewed_payslips(p_month text, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
    inputs jsonb;
    inserted integer;
begin
    if not public.payroll_manager_allowed() then raise insufficient_privilege; end if;
    if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 1000
        then raise exception 'Invalid batch'; end if;
    perform pg_advisory_xact_lock(61928, hashtext(p_month));
    inputs := public.payroll_review_inputs(p_month);
    with candidates as (
        select r.*, i.overtime_hours as recorded, i.overtime_enabled,
            r.base_salary + r.housing_allowance + r.transportation_allowance + r.other_allowances
                + r.commission + r.overtime_pay - r.deductions as calculated
        from jsonb_to_recordset(p_rows) r(
            employee_id uuid, employee_name text, month_year text, base_salary numeric,
            housing_allowance numeric, transportation_allowance numeric, other_allowances numeric,
            commission numeric, overtime_pay numeric, overtime_hours numeric, deductions numeric, net_pay numeric)
        join jsonb_to_recordset(inputs) i(
            employee_id uuid, employee_name text, overtime_hours numeric, overtime_enabled boolean, released boolean)
            using (employee_id, employee_name)
        where not i.released and r.month_year = p_month and trim(r.employee_name) <> ''
    )
    insert into public.released_payslips(employee_id, employee_name, month_year, base_salary,
        housing_allowance, transportation_allowance, other_allowances, commission, overtime_hours,
        overtime_pay, deductions, net_pay, released_by)
    select employee_id, employee_name, p_month, base_salary, housing_allowance, transportation_allowance,
        other_allowances, commission, recorded, overtime_pay, deductions, calculated, auth.uid()
    from candidates
    where calculated = net_pay and calculated >= 0 and calculated + deductions <= 999999999.99
      and overtime_hours is not distinct from recorded
      and (overtime_pay = 0 or (overtime_enabled and recorded > 0))
      and not exists (select from unnest(array[base_salary,housing_allowance,transportation_allowance,
            other_allowances,commission,overtime_pay,deductions]) amount
            where amount is null or amount < 0 or amount > 999999999.99 or amount <> round(amount,2));

    get diagnostics inserted = row_count;
    if inserted <> jsonb_array_length(p_rows) then raise exception 'Recheck payroll inputs'; end if;
    return inserted;
end $$;

revoke execute on function public.payroll_manager_allowed(), public.payroll_review_inputs(text),
    public.release_reviewed_payslips(text,jsonb) from public, anon;
grant execute on function public.payroll_manager_allowed(), public.payroll_review_inputs(text),
    public.release_reviewed_payslips(text,jsonb) to authenticated;
commit;
