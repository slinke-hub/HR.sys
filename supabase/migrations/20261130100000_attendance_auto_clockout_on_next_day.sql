-- Close a previous Riyadh attendance day when the employee next clocks in.
-- The generated OUT event is stored on the same attendance row as manual
-- clock-outs, with an explicit automatic source and no invented location.
BEGIN;

ALTER TABLE public.attendance
    DROP CONSTRAINT IF EXISTS attendance_clock_out_type_check;

ALTER TABLE public.attendance
    ADD CONSTRAINT attendance_clock_out_type_check
    CHECK (clock_out_type IS NULL OR clock_out_type IN ('OFFICE', 'ORDER', 'AUTO'));

CREATE OR REPLACE FUNCTION public.enforce_attendance_coordinates()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    manager_is_saving_map_link BOOLEAN := public.can_manage_attendance_records(auth.uid());
    is_system_auto_clockout BOOLEAN := NEW.clock_out_type = 'AUTO'
        AND NEW.clock_out_location = 'Automatic system clock-out (location not captured)';
BEGIN
    IF (TG_OP = 'INSERT' OR NEW.clock_in_time IS DISTINCT FROM OLD.clock_in_time OR NEW.clock_in_location IS DISTINCT FROM OLD.clock_in_location)
       AND NEW.clock_in_time IS NOT NULL
       AND NOT public.is_valid_attendance_coordinates(NEW.clock_in_location)
       AND NOT (manager_is_saving_map_link AND public.is_valid_google_maps_location(NEW.clock_in_location)) THEN
        RAISE EXCEPTION 'Clock-in requires captured coordinates or an administrator Google Maps link' USING ERRCODE = '23514';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW.clock_out_time IS DISTINCT FROM OLD.clock_out_time OR NEW.clock_out_location IS DISTINCT FROM OLD.clock_out_location)
       AND NEW.clock_out_time IS NOT NULL
       AND NOT public.is_valid_attendance_coordinates(NEW.clock_out_location)
       AND NOT (manager_is_saving_map_link AND public.is_valid_google_maps_location(NEW.clock_out_location))
       AND NOT is_system_auto_clockout THEN
        RAISE EXCEPTION 'Clock-out requires captured coordinates, an administrator Google Maps link, or a system auto-clock-out marker' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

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
    v_today_start TIMESTAMPTZ;
    v_attendance public.attendance;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_employee_id THEN
        RAISE EXCEPTION 'Employees may only clock in for their own account.' USING ERRCODE = '42501';
    END IF;
    IF NOT public.is_valid_attendance_coordinates(p_location) THEN
        RAISE EXCEPTION 'Clock-in requires captured latitude and longitude coordinates.' USING ERRCODE = '23514';
    END IF;

    -- Serialize concurrent clock-in requests for the same employee.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_employee_id::TEXT, 0));

    v_now := clock_timestamp();
    v_today := (v_now AT TIME ZONE 'Asia/Riyadh')::DATE;
    v_today_start := v_today::TIMESTAMP AT TIME ZONE 'Asia/Riyadh';

    IF EXISTS (
        SELECT 1
        FROM public.attendance existing
        WHERE existing.employee_id = p_employee_id
          AND existing.clock_out_time IS NULL
          AND existing.clock_in_time >= v_today_start
    ) THEN
        RAISE EXCEPTION 'You are already clocked in today.' USING ERRCODE = '23505';
    END IF;

    -- On the next attendance day, close any unfinished earlier shift at the
    -- time the employee returns. The marker makes clear no exit location was
    -- captured and the OUT event was system-generated.
    UPDATE public.attendance previous
       SET clock_out_time = v_now,
           clock_out_location = 'Automatic system clock-out (location not captured)',
           clock_out_type = 'AUTO',
           overtime_hours = 0
     WHERE previous.employee_id = p_employee_id
       AND previous.clock_out_time IS NULL
       AND previous.clock_in_time < v_today_start;

    INSERT INTO public.attendance (employee_id, date, clock_in_time, clock_in_location)
    VALUES (p_employee_id, v_today, v_now, p_location)
    RETURNING * INTO v_attendance;

    RETURN v_attendance;
END;
$$;

REVOKE ALL ON FUNCTION public.clock_in_with_previous_day_auto_clockout(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clock_in_with_previous_day_auto_clockout(UUID, TEXT) TO authenticated;

COMMENT ON FUNCTION public.clock_in_with_previous_day_auto_clockout(UUID, TEXT)
    IS 'Closes an employee prior-day unfinished attendance with an explicit AUTO clock-out when they next clock in, then creates today’s Riyadh attendance record.';

NOTIFY pgrst, 'reload schema';

COMMIT;
