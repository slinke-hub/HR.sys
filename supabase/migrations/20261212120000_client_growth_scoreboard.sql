BEGIN;

-- Keep creator IDs out of crm_clients: authenticated CRM users have a broad
-- SELECT grant on that table. Existing client rows intentionally receive no
-- attribution because their creator cannot be established from CRM data.
CREATE TABLE IF NOT EXISTS public.crm_client_attributions (
  client_id uuid PRIMARY KEY REFERENCES public.crm_clients(id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL
);

ALTER TABLE public.crm_client_attributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_client_attributions FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.crm_client_attribution_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  tracking_started_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);

ALTER TABLE public.crm_client_attribution_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_client_attribution_control FROM PUBLIC, anon, authenticated;
INSERT INTO public.crm_client_attribution_control(singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

CREATE INDEX IF NOT EXISTS crm_client_attributions_period_creator_idx
  ON public.crm_client_attributions(created_at, created_by);
CREATE INDEX IF NOT EXISTS crm_client_attributions_creator_period_idx
  ON public.crm_client_attributions(created_by, created_at);

COMMENT ON TABLE public.crm_client_attributions IS
  'Private server-captured client creator attribution; historical records without reliable creator data are intentionally absent.';

CREATE OR REPLACE FUNCTION public.create_crm_client_secure(p_client jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_client public.crm_clients%ROWTYPE;
  v_name text := NULLIF(BTRIM(COALESCE(p_client->>'name', '')), '');
  v_assigned_to uuid := NULLIF(p_client->>'assigned_to', '')::uuid;
  v_status text := UPPER(BTRIM(COALESCE(NULLIF(p_client->>'status', ''), 'ACTIVE')));
  v_lead_source text := NULLIF(BTRIM(COALESCE(p_client->>'lead_source', '')), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_crm(auth.uid()) THEN
    RAISE EXCEPTION 'CRM access denied' USING ERRCODE = '42501';
  END IF;
  IF v_name IS NULL OR char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'Client name is required and must be 200 characters or fewer' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_status) > 40 THEN
    RAISE EXCEPTION 'Client status is invalid' USING ERRCODE = '22023';
  END IF;
  IF v_lead_source IS NOT NULL AND v_lead_source NOT IN (
    'Social media', 'WhatsApp', 'Google', 'Instagram', 'TikTok',
    'Facebook', 'LinkedIn', 'Indeed', 'Through old client', 'Muqam website'
  ) THEN
    RAISE EXCEPTION 'Client lead source is invalid' USING ERRCODE = '22023';
  END IF;
  IF v_assigned_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id = v_assigned_to AND profile.is_active IS DISTINCT FROM false
  ) THEN
    RAISE EXCEPTION 'Client assignee is invalid' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.crm_clients(name, email, phone, company, status, assigned_to, lead_source)
  VALUES (
    v_name,
    NULLIF(BTRIM(p_client->>'email'), ''),
    NULLIF(BTRIM(p_client->>'phone'), ''),
    NULLIF(BTRIM(p_client->>'company'), ''),
    v_status,
    v_assigned_to,
    v_lead_source
  )
  RETURNING * INTO v_client;

  INSERT INTO public.crm_client_attributions(client_id, created_by, created_at)
  VALUES (v_client.id, auth.uid(), v_client.created_at);

  RETURN public.crm_client_dto(v_client);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_crm_client_growth_scoreboard(
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_department_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_previous_start timestamptz;
  v_tracking_started_at timestamptz;
  v_local_period_start timestamp without time zone;
  v_riyadh_current_month_start timestamptz;
  v_current_period_complete boolean;
  v_previous_period_complete boolean;
  v_selected_period_complete boolean;
  v_comparison_available boolean;
  v_period_seconds numeric;
  v_result jsonb;
  v_is_hr_authorized boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles profile
    WHERE profile.id = auth.uid()
      AND profile.is_active IS DISTINCT FROM false
      AND (
        UPPER(BTRIM(REGEXP_REPLACE(COALESCE(profile.role, ''), '[_-]+', ' ', 'g'))) IN
          ('ADMIN', 'OWNER', 'ROLE SYSTEM ADMIN', 'SYSTEM ADMIN', 'SYSTEM ADMINISTRATOR', 'HR MANAGER')
        OR UPPER(BTRIM(REGEXP_REPLACE(COALESCE(profile.job_title, ''), '[_-]+', ' ', 'g'))) = 'HR MANAGER'
      )
  ) INTO v_is_hr_authorized;

  IF NOT COALESCE(v_is_hr_authorized, false) THEN
    RAISE EXCEPTION 'Client growth scoreboard access denied' USING ERRCODE = '42501';
  END IF;
  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_end <= p_period_start THEN
    RAISE EXCEPTION 'A valid scoreboard period is required' USING ERRCODE = '22023';
  END IF;

  v_local_period_start := p_period_start AT TIME ZONE 'Asia/Riyadh';
  IF p_period_start <> (date_trunc('month', v_local_period_start) AT TIME ZONE 'Asia/Riyadh')
     OR p_period_end <> ((date_trunc('month', v_local_period_start) + interval '1 month') AT TIME ZONE 'Asia/Riyadh') THEN
    RAISE EXCEPTION 'Scoreboard periods must match a Riyadh calendar month' USING ERRCODE = '22023';
  END IF;

  v_period_seconds := EXTRACT(EPOCH FROM (p_period_end - p_period_start));
  IF v_period_seconds > 62 * 86400 THEN
    RAISE EXCEPTION 'Scoreboard periods cannot exceed 62 days' USING ERRCODE = '22023';
  END IF;
  -- The web filter selects calendar months, so compare with the full preceding
  -- calendar month even when the months contain different numbers of days.
  v_previous_start := (date_trunc('month', v_local_period_start) - interval '1 month') AT TIME ZONE 'Asia/Riyadh';
  SELECT control.tracking_started_at
  INTO v_tracking_started_at
  FROM public.crm_client_attribution_control control
  WHERE control.singleton IS TRUE;
  v_current_period_complete := p_period_start >= v_tracking_started_at;
  v_previous_period_complete := v_previous_start >= v_tracking_started_at;
  v_riyadh_current_month_start := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
  v_selected_period_complete := p_period_end <= v_riyadh_current_month_start;
  v_comparison_available := v_selected_period_complete
    AND v_current_period_complete
    AND v_previous_period_complete;

  WITH eligible_profiles AS (
    SELECT profile.id,
           profile.full_name,
           profile.display_name_ar,
           profile.department_id,
           department.name AS department_name,
           department.name_ar AS department_name_ar
    FROM public.profiles profile
    LEFT JOIN public.departments department ON department.id = profile.department_id
    WHERE (
      (profile.is_active IS DISTINCT FROM false AND public.can_access_crm(profile.id))
      OR EXISTS (
        SELECT 1
        FROM public.crm_client_attributions attribution
        WHERE attribution.created_by = profile.id
          AND attribution.created_at >= v_previous_start
          AND attribution.created_at < p_period_end
      )
    )
  ),
  team_rows AS (
    SELECT DISTINCT department.id, department.name, department.name_ar
    FROM eligible_profiles employee
    JOIN public.departments department ON department.id = employee.department_id
    WHERE department.is_active IS DISTINCT FROM false
  ),
  employee_counts AS (
    SELECT employee.id AS employee_id,
           employee.full_name,
           employee.display_name_ar,
           employee.department_id,
           employee.department_name,
           employee.department_name_ar,
           COUNT(client.id) FILTER (
             WHERE attribution.created_at >= p_period_start AND attribution.created_at < p_period_end
           )::integer AS new_clients,
           COUNT(client.id) FILTER (
             WHERE attribution.created_at >= v_previous_start AND attribution.created_at < p_period_start
           )::integer AS previous_new_clients
    FROM eligible_profiles employee
    LEFT JOIN public.crm_client_attributions attribution
      ON attribution.created_by = employee.id
     AND attribution.created_at >= v_previous_start
     AND attribution.created_at < p_period_end
    LEFT JOIN public.crm_clients client ON client.id = attribution.client_id
    WHERE p_department_id IS NULL OR employee.department_id = p_department_id
    GROUP BY employee.id, employee.full_name, employee.display_name_ar,
             employee.department_id, employee.department_name, employee.department_name_ar
  ),
  totals AS (
    SELECT COALESCE(SUM(new_clients), 0)::integer AS new_clients,
           COALESCE(SUM(previous_new_clients), 0)::integer AS previous_new_clients
    FROM employee_counts
  )
  SELECT jsonb_build_object(
    'period_start', p_period_start,
    'period_end', p_period_end,
    'previous_period_start', v_previous_start,
    'previous_period_end', p_period_start,
    'attribution_tracking_started_at', v_tracking_started_at,
    'current_period_attribution_complete', v_current_period_complete,
    'previous_period_attribution_complete', v_previous_period_complete,
    'selected_period_complete', v_selected_period_complete,
    'comparison_available', v_comparison_available,
    'new_clients', totals.new_clients,
    'previous_new_clients', CASE WHEN v_comparison_available THEN totals.previous_new_clients ELSE NULL END,
    'change', CASE WHEN v_comparison_available THEN totals.new_clients - totals.previous_new_clients ELSE NULL END,
    'verified_clients', NULL,
    'verified_metric_available', false,
    'teams', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', team.id,
        'name', team.name,
        'name_ar', team.name_ar
      ) ORDER BY team.name, team.id)
      FROM team_rows team
    ), '[]'::jsonb),
    'employees', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'employee_id', employee.employee_id,
        'full_name', employee.full_name,
        'display_name_ar', employee.display_name_ar,
        'department_id', employee.department_id,
        'department_name', employee.department_name,
        'department_name_ar', employee.department_name_ar,
        'new_clients', employee.new_clients,
        'previous_new_clients', CASE WHEN v_comparison_available THEN employee.previous_new_clients ELSE NULL END,
        'change', CASE WHEN v_comparison_available THEN employee.new_clients - employee.previous_new_clients ELSE NULL END,
        'verified_clients', NULL
      ) ORDER BY employee.new_clients DESC, lower(COALESCE(employee.full_name, '')), employee.employee_id)
      FROM employee_counts employee
    ), '[]'::jsonb)
  ) INTO v_result
  FROM totals;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_result->'teams') team WHERE team->>'id' = p_department_id::text
  ) THEN
    RAISE EXCEPTION 'Selected team is not available in the scoreboard scope' USING ERRCODE = '22023';
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_crm_client_growth_scoreboard(timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_client_growth_scoreboard(timestamptz, timestamptz, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
