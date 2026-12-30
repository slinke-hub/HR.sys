-- Radar access alone must not grant direct access to today's raw attendance.
-- Independent Attendance and reporting policies remain in effect.
begin;
set local lock_timeout = '5s';

create or replace function public.can_view_radar_times()
returns boolean language sql stable security definer set search_path = '' as $$
    select public.can_view_employees_radar(auth.uid()) and exists (
        select 1 from public.profiles v
        where v.id = auth.uid() and v.is_active is true
          and v.emp_index in (1,2,3,6)
          and coalesce(nullif(upper(btrim(v.employee_id)),''),'MQ-0'||v.emp_index) = 'MQ-0'||v.emp_index
    );
$$;
revoke all on function public.can_view_radar_times() from public, anon;
grant execute on function public.can_view_radar_times() to authenticated;

alter policy employees_radar_company_attendance_select on public.attendance
    using (public.can_view_radar_times() and date = (now() at time zone 'Asia/Riyadh')::date);

-- The additional status column keeps both groups accurate with null timestamps.
drop function public.get_employees_radar(date);
create function public.get_employees_radar(p_date date default current_date)
returns table (attendance_id uuid, employee_id uuid, full_name text,
    clock_in_time timestamptz, clock_out_time timestamptz, clocked_out boolean)
language sql stable security definer set search_path = '' as $$
    with latest as (
        select distinct on (a.employee_id) a.id, a.employee_id, coalesce(p.full_name,'Employee') as name,
               a.clock_in_time, a.clock_out_time
        from public.attendance a join public.profiles p on p.id = a.employee_id
        where (select public.can_view_employees_radar(auth.uid()))
          and a.date = p_date and a.clock_in_time is not null and p.is_active is distinct from false
        order by a.employee_id, a.clock_in_time desc, a.created_at desc, a.id
    ), masked as (
        select l.id, l.employee_id, l.name,
               case when (select public.can_view_radar_times()) then l.clock_in_time end as entered,
               case when (select public.can_view_radar_times()) then l.clock_out_time end as exited,
               l.clock_out_time is not null as departed
        from latest l
    )
    select * from masked m
    order by m.departed, coalesce(m.exited,m.entered) desc, m.name, m.employee_id;
$$;
revoke all on function public.get_employees_radar(date) from public, anon;
grant execute on function public.get_employees_radar(date) to authenticated;

-- Respect existing attendance RLS and audit triggers. Return only an outcome.
create or replace function public.radar_clock_out(p_attendance_id uuid, p_location text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
    punched_at timestamptz := statement_timestamp();
begin
    if not (public.can_manage_attendance_records(auth.uid()) is true
        and public.can_view_employees_radar(auth.uid()) is true
        and exists (select 1 from public.profiles v where v.id = auth.uid() and v.is_active is true)) then
        raise exception 'Radar admin required' using errcode = '42501';
    end if;
    if public.is_valid_google_maps_location(p_location) is not true then
        raise exception 'Invalid location' using errcode = '22023';
    end if;
    update public.attendance a set clock_out_time = punched_at, clock_out_type = 'OFFICE',
        clock_out_location = btrim(p_location),
        overtime_hours = round(greatest(0, extract(epoch from (punched_at - a.clock_in_time)) / 3600 - 8), 2)
    where a.id = p_attendance_id and a.clock_in_time <= punched_at and a.clock_out_time is null
        and a.date = (punched_at at time zone 'Asia/Riyadh')::date
        and exists (select 1 from public.get_employees_radar(a.date) r
                    where r.attendance_id = a.id and not r.clocked_out);
    return found;
end;
$$;
revoke all on function public.radar_clock_out(uuid,text) from public, anon;
grant execute on function public.radar_clock_out(uuid,text) to authenticated;
notify pgrst, 'reload schema';
commit;
