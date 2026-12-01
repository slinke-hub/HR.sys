-- Close unfinished attendance at the end of its Riyadh calendar day.
-- Supabase pg_cron runs in UTC; 21:00 UTC is 00:00 Asia/Riyadh.
BEGIN;

CREATE OR REPLACE FUNCTION public.process_attendance_midnight_auto_clockouts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today_riyadh date := (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date;
    v_closed_count integer;
BEGIN
    UPDATE public.attendance AS attendance_row
       SET clock_out_time = (attendance_row.date + 1)::timestamp AT TIME ZONE 'Asia/Riyadh',
           clock_out_location = 'Automatic system clock-out (location not captured)',
           clock_out_type = 'AUTO',
           overtime_hours = 0
     WHERE attendance_row.clock_out_time IS NULL
       AND attendance_row.date < v_today_riyadh;

    GET DIAGNOSTICS v_closed_count = ROW_COUNT;
    RETURN v_closed_count;
END;
$$;

REVOKE ALL ON FUNCTION public.process_attendance_midnight_auto_clockouts() FROM PUBLIC, anon, authenticated, service_role;

-- Replace close-on-next-login. If the scheduled run was delayed, only the
-- caller's own overdue rows are closed, using their midnight boundary.
CREATE OR REPLACE FUNCTION public.clock_in_with_previous_day_auto_clockout(
    p_employee_id UUID,
    p_location TEXT
)
RETURNS public.attendance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ;
    v_today DATE;
    v_attendance public.attendance;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_employee_id THEN
        RAISE EXCEPTION 'Employees may only clock in for their own account.' USING ERRCODE = '42501';
    END IF;
    IF NOT public.is_valid_attendance_coordinates(p_location) THEN
        RAISE EXCEPTION 'Clock-in requires captured latitude and longitude coordinates.' USING ERRCODE = '23514';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_employee_id::TEXT, 0));

    v_now := clock_timestamp();
    v_today := (v_now AT TIME ZONE 'Asia/Riyadh')::DATE;

    IF EXISTS (
        SELECT 1
          FROM public.attendance existing
         WHERE existing.employee_id = p_employee_id
           AND existing.clock_out_time IS NULL
           AND existing.date = v_today
    ) THEN
        RAISE EXCEPTION 'You are already clocked in today.' USING ERRCODE = '23505';
    END IF;

    UPDATE public.attendance previous
       SET clock_out_time = (previous.date + 1)::timestamp AT TIME ZONE 'Asia/Riyadh',
           clock_out_location = 'Automatic system clock-out (location not captured)',
           clock_out_type = 'AUTO',
           overtime_hours = 0
     WHERE previous.employee_id = p_employee_id
       AND previous.clock_out_time IS NULL
       AND previous.date < v_today;

    INSERT INTO public.attendance (employee_id, date, clock_in_time, clock_in_location)
    VALUES (p_employee_id, v_today, v_now, p_location)
    RETURNING * INTO v_attendance;

    RETURN v_attendance;
END;
$$;

REVOKE ALL ON FUNCTION public.clock_in_with_previous_day_auto_clockout(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clock_in_with_previous_day_auto_clockout(UUID, TEXT) TO authenticated;

COMMENT ON FUNCTION public.process_attendance_midnight_auto_clockouts()
    IS 'Closes unfinished attendance rows at midnight Asia/Riyadh on their recorded attendance date.';
COMMENT ON FUNCTION public.clock_in_with_previous_day_auto_clockout(UUID, TEXT)
    IS 'Creates today’s Riyadh attendance row and closes only the caller’s overdue attendance at its recorded Riyadh midnight.';

CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
DECLARE
    existing_job RECORD;
BEGIN
    FOR existing_job IN
        SELECT jobid
          FROM cron.job
         WHERE jobname = 'attendance-midnight-auto-clockout'
    LOOP
        PERFORM cron.unschedule(existing_job.jobid);
    END LOOP;

    PERFORM cron.schedule(
        'attendance-midnight-auto-clockout',
        '0 21 * * *',
        'SELECT public.process_attendance_midnight_auto_clockouts();'
    );
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
