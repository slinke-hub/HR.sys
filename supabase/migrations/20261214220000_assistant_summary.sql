-- No employee selector or conversation input. Only the caller's own aggregates.
begin;
create function public.my_assistant_summary(p_topic text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
    actor uuid := auth.uid();
    today date := (now() at time zone 'Asia/Riyadh')::date;
    year_start date := date_trunc('year',today::timestamp)::date;
    year_end date := (year_start + interval '1 year')::date - 1;
    required_page text := case p_topic when 'annual' then 'leave' when 'sick' then 'leave'
        when 'attendance' then 'time' when 'requests' then 'requests' end;
    who text;
    dept uuid;
    allowance numeric;
    permitted boolean;
    blocked boolean;
    result jsonb;
begin
    if actor is null or required_page is null then raise insufficient_privilege; end if;
    select regexp_replace(upper(trim(p.role::text)),'[ _-]+',' ','g'),p.department_id,
        case when p_topic='annual' then p.annual_leave_allowance when p_topic='sick' then p.sick_leave_allowance end
        into who,dept,allowance from public.profiles p where p.id=actor and p.is_active is true;
    if who is null then raise insufficient_privilege; end if;
    if who not in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR') then
        with rules as (
            select allowed_pages::jsonb pages, disabled_features::jsonb features, disabled_pages::jsonb denied
            from public.user_permissions where user_id=actor
            union all
            select allowed_pages::jsonb, disabled_features::jsonb, disabled_pages::jsonb
            from public.role_permissions where regexp_replace(upper(trim(role::text)),'[ _-]+',' ','g')=who
                or role='DEPT_'||dept::text
        )
        select bool_or(pages ? required_page),
            bool_or(coalesce(features ?| array['hr_assistant','assistant_personal'],false) or coalesce(denied ? required_page,false))
            into permitted,blocked from rules;
        if permitted is not true or blocked is true then raise insufficient_privilege; end if;
    end if;

    if p_topic='attendance' then
        select jsonb_build_object('state',case
            when bool_or(clock_in_time is not null and clock_out_time is null) then 'in'
            when bool_or(clock_out_time is not null) then 'out' else 'none' end)
        into result from public.attendance where employee_id=actor and date=today;
    elsif p_topic='requests' then
        -- The existing status function is scoped by auth.uid() and includes workflow decisions.
        select jsonb_build_object('pending',count(*) filter (where upper(request_status) like 'PENDING%'
            and right(upper(request_status),9)<>'_ARCHIVED'), 'total',count(*))
        into result from public.get_my_request_statuses();
    else
        -- Match leavePlanner's inclusive calendar days, legacy undated records and pending holds.
        with source as (
            select start_date::date a,end_date::date b,leave_type::text kind,upper(status::text) state,
                null::numeric legacy,created_at from public.leave_requests where employee_id=actor
            union all
            select start_date::date,end_date::date,leave_type::text,upper(status::text),
                number_of_days::numeric,created_at from public.requests
                where employee_id=actor and request_type='Leave Request'
        ), usage as (
            select state,case when a is not null and b is not null then greatest(0,least(b,year_end)-greatest(a,year_start)+1)
                when a is null and b is null and legacy>0 and legacy=trunc(legacy)
                    and (created_at at time zone 'Asia/Riyadh')::date between year_start and year_end then legacy else 0 end days
            from source where case when p_topic='annual' then lower(trim(kind)) in ('annual leave','annual/vacation','annual vacation')
                else lower(trim(kind))='sick leave' end
        )
        select jsonb_build_object('allowance',case when allowance>0 then allowance end,
            'approved',coalesce(sum(days) filter (where state like 'APPROVED%'),0),
            'pending',coalesce(sum(days) filter (where state like 'PENDING%' and right(state,9)<>'_ARCHIVED'),0))
        into result from usage;
    end if;
    return result || jsonb_build_object('viewer',actor,'topic',p_topic,'day',today);
end $$;
revoke all on function public.my_assistant_summary(text) from public,anon,authenticated;
grant execute on function public.my_assistant_summary(text) to authenticated;
commit;
