BEGIN;

DO $$
BEGIN
  IF to_regclass('public.crm_clients') IS NULL
     OR to_regprocedure('public.crm_client_dto(public.crm_clients)') IS NULL
     OR to_regprocedure('public.get_crm_client_growth_scoreboard(timestamptz,timestamptz,uuid)') IS NULL
     OR to_regprocedure('public.can_access_crm(uuid)') IS NULL THEN
    RAISE EXCEPTION 'CRM client verification prerequisites are missing';
  END IF;
END;
$$;

ALTER TABLE public.crm_clients
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verification_note text;

ALTER TABLE public.crm_clients
  DROP CONSTRAINT IF EXISTS crm_clients_verification_status_check;
ALTER TABLE public.crm_clients
  ADD CONSTRAINT crm_clients_verification_status_check
  CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'NEEDS_CORRECTION'));

COMMENT ON COLUMN public.crm_clients.verification_status IS
  'Manual identity/contact review status; independent from client creator, assignee, and deal status.';

CREATE TABLE IF NOT EXISTS public.crm_client_verification_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid,
  status text NOT NULL CHECK (status IN ('UNVERIFIED', 'VERIFIED', 'NEEDS_CORRECTION')),
  reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  name_confirmed boolean NOT NULL DEFAULT false,
  contact_confirmed boolean NOT NULL DEFAULT false,
  identity_confirmed boolean NOT NULL DEFAULT false,
  note text
);

CREATE INDEX IF NOT EXISTS crm_client_verification_events_status_time_idx
  ON public.crm_client_verification_events(status, reviewed_at);
CREATE INDEX IF NOT EXISTS crm_client_verification_events_client_time_idx
  ON public.crm_client_verification_events(client_id, reviewed_at DESC);

ALTER TABLE public.crm_client_verification_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_client_verification_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.crm_client_verification_reviewer(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles profile
    WHERE profile.id = p_user_id
      AND profile.is_active IS DISTINCT FROM false
      AND (
        UPPER(BTRIM(REGEXP_REPLACE(COALESCE(profile.role, ''), '[_-]+', ' ', 'g'))) IN
          ('ADMIN', 'OWNER', 'ROLE SYSTEM ADMIN', 'SYSTEM ADMIN', 'SYSTEM ADMINISTRATOR', 'HR MANAGER')
        OR UPPER(BTRIM(REGEXP_REPLACE(COALESCE(profile.job_title, ''), '[_-]+', ' ', 'g'))) = 'HR MANAGER'
      )
  );
$$;

-- The existing client DTO is the common payload for secure list/detail/create/update RPCs.
-- Keep creator and assignee data intact; expose reviewer names but never reviewer IDs or notes to all CRM users.
CREATE OR REPLACE FUNCTION public.crm_client_dto(p_client public.crm_clients)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id', p_client.id,
    'name', p_client.name,
    'email', p_client.email,
    'phone', p_client.phone,
    'company', p_client.company,
    'status', p_client.status,
    'created_at', p_client.created_at,
    'created_by_employee', (
      SELECT jsonb_strip_nulls(jsonb_build_object(
        'full_name', creator.full_name,
        'display_name_ar', creator.display_name_ar
      ))
      FROM public.profiles creator
      WHERE creator.id = p_client.created_by
    ),
    'assigned_to', p_client.assigned_to,
    'lead_source', p_client.lead_source,
    'assigned_employee', (
      SELECT jsonb_strip_nulls(jsonb_build_object(
        'id', assignee.id,
        'full_name', assignee.full_name,
        'display_name_ar', assignee.display_name_ar,
        'emp_index', assignee.emp_index
      ))
      FROM public.profiles assignee
      WHERE assignee.id = p_client.assigned_to
    ),
    'verification_status', p_client.verification_status,
    'verified_at', p_client.verified_at,
    'verified_by_name', (
      SELECT reviewer.full_name FROM public.profiles reviewer WHERE reviewer.id = p_client.verified_by
    ),
    'verified_by_name_ar', (
      SELECT reviewer.display_name_ar FROM public.profiles reviewer WHERE reviewer.id = p_client.verified_by
    ),
    'created_by', p_client.created_by
  ));
$$;

CREATE OR REPLACE FUNCTION public.crm_client_verification_invalidate_on_identity_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reviewer_id uuid;
BEGIN
  IF (NEW.name, NEW.email, NEW.phone, NEW.company)
     IS DISTINCT FROM (OLD.name, OLD.email, OLD.phone, OLD.company)
     AND OLD.verification_status <> 'UNVERIFIED' THEN
    NEW.verification_status := 'UNVERIFIED';
    NEW.verified_at := NULL;
    NEW.verified_by := NULL;
    NEW.verification_note := NULL;
    SELECT profile.id INTO v_reviewer_id FROM public.profiles profile WHERE profile.id = auth.uid();
    INSERT INTO public.crm_client_verification_events(
      client_id, status, reviewer_id, name_confirmed, contact_confirmed, identity_confirmed, note
    ) VALUES (
      OLD.id, 'UNVERIFIED', v_reviewer_id, false, false, false,
      'Identity details changed; a new review is required.'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_client_verification_invalidate_identity_change ON public.crm_clients;
CREATE TRIGGER crm_client_verification_invalidate_identity_change
  BEFORE UPDATE OF name, email, phone, company ON public.crm_clients
  FOR EACH ROW EXECUTE FUNCTION public.crm_client_verification_invalidate_on_identity_change();

CREATE OR REPLACE FUNCTION public.review_crm_client_verification(
  p_client_id uuid,
  p_status text,
  p_name_confirmed boolean DEFAULT false,
  p_contact_confirmed boolean DEFAULT false,
  p_identity_confirmed boolean DEFAULT false,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_client public.crm_clients%ROWTYPE;
  v_status text := UPPER(BTRIM(COALESCE(p_status, '')));
  v_note text := NULLIF(BTRIM(COALESCE(p_note, '')), '');
  v_reviewer_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.crm_client_verification_reviewer(auth.uid()) THEN
    RAISE EXCEPTION 'Client verification review access denied' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('VERIFIED', 'NEEDS_CORRECTION') THEN
    RAISE EXCEPTION 'Select Verified or Needs correction' USING ERRCODE = '22023';
  END IF;
  IF v_status = 'VERIFIED'
     AND (p_name_confirmed IS DISTINCT FROM true
       OR p_contact_confirmed IS DISTINCT FROM true
       OR p_identity_confirmed IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Confirm the client name, working contact, and identity before verification' USING ERRCODE = '23514';
  END IF;
  IF v_status = 'NEEDS_CORRECTION' AND v_note IS NULL THEN
    RAISE EXCEPTION 'Add a brief note describing the correction needed' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'Review notes must be 500 characters or fewer' USING ERRCODE = '22023';
  END IF;
  SELECT profile.id INTO v_reviewer_id FROM public.profiles profile WHERE profile.id = auth.uid();
  SELECT * INTO v_client FROM public.crm_clients WHERE id = p_client_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Client not found or access denied' USING ERRCODE = '42501';
  END IF;
  IF v_status = 'VERIFIED'
     AND NULLIF(BTRIM(COALESCE(v_client.phone, '')), '') IS NULL
     AND NULLIF(BTRIM(COALESCE(v_client.email, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Add a client phone number or email before verifying a working contact method' USING ERRCODE = '23514';
  END IF;

  UPDATE public.crm_clients
  SET verification_status = v_status,
      verified_at = CASE WHEN v_status = 'VERIFIED' THEN transaction_timestamp() ELSE NULL END,
      verified_by = CASE WHEN v_status = 'VERIFIED' THEN auth.uid() ELSE NULL END,
      verification_note = v_note
  WHERE id = p_client_id
  RETURNING * INTO v_client;

  INSERT INTO public.crm_client_verification_events(
    client_id, status, reviewer_id, name_confirmed, contact_confirmed, identity_confirmed, note
  ) VALUES (
    p_client_id, v_status, v_reviewer_id, COALESCE(p_name_confirmed, false),
    COALESCE(p_contact_confirmed, false), COALESCE(p_identity_confirmed, false), v_note
  );
  RETURN public.crm_client_dto(v_client);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_crm_client_verification_history(p_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.crm_client_verification_reviewer(auth.uid()) THEN
    RAISE EXCEPTION 'Client verification history access denied' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.crm_clients WHERE id = p_client_id) THEN
    RAISE EXCEPTION 'Client not found or access denied' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'status', event.status,
      'reviewed_at', event.reviewed_at,
      'name_confirmed', event.name_confirmed,
      'contact_confirmed', event.contact_confirmed,
      'identity_confirmed', event.identity_confirmed,
      'note', event.note,
      'reviewer_name', profile.full_name,
      'reviewer_name_ar', profile.display_name_ar
    ) ORDER BY event.reviewed_at DESC, event.id DESC)
    FROM public.crm_client_verification_events event
    LEFT JOIN public.profiles profile ON profile.id = event.reviewer_id
    WHERE event.client_id = p_client_id
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.crm_client_verification_reviewer(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_client_verification_invalidate_on_identity_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_crm_client_verification(uuid,text,boolean,boolean,boolean,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_crm_client_verification_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_crm_client_verification(uuid,text,boolean,boolean,boolean,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_crm_client_verification_history(uuid) TO authenticated;

-- Preserve the existing security checks and team scoping by wrapping the established RPC.
ALTER FUNCTION public.get_crm_client_growth_scoreboard(timestamptz,timestamptz,uuid)
  RENAME TO get_crm_client_growth_scoreboard_base;
REVOKE ALL ON FUNCTION public.get_crm_client_growth_scoreboard_base(timestamptz,timestamptz,uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_crm_client_growth_scoreboard(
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
  v_result jsonb;
  v_employees jsonb := '[]'::jsonb;
  v_employee jsonb;
  v_employee_id uuid;
  v_verified integer;
  v_total integer := 0;
  v_profile record;
BEGIN
  -- The base RPC remains the authority for role checks, Riyadh calendar boundaries,
  -- selected team scope, and comparison metadata.
  v_result := public.get_crm_client_growth_scoreboard_base(
    p_period_start, p_period_end, p_department_id
  );

  FOR v_employee IN SELECT value FROM jsonb_array_elements(COALESCE(v_result->'employees', '[]'::jsonb))
  LOOP
    v_employee_id := NULLIF(v_employee->>'employee_id', '')::uuid;
    SELECT COUNT(*)::integer INTO v_verified
    FROM public.crm_clients client
    WHERE client.created_by = v_employee_id
      AND client.verification_status = 'VERIFIED'
      AND client.verified_at >= p_period_start
      AND client.verified_at < p_period_end;
    v_total := v_total + COALESCE(v_verified, 0);
    v_employees := v_employees || jsonb_build_array(v_employee || jsonb_build_object('verified_clients', COALESCE(v_verified, 0)));
  END LOOP;

  FOR v_profile IN
    SELECT DISTINCT profile.id, profile.full_name, profile.display_name_ar,
           profile.department_id, department.name AS department_name,
           department.name_ar AS department_name_ar
    FROM public.crm_clients client
    JOIN public.profiles profile ON profile.id = client.created_by
    LEFT JOIN public.departments department ON department.id = profile.department_id
    WHERE client.verification_status = 'VERIFIED'
      AND client.verified_at >= p_period_start AND client.verified_at < p_period_end
      AND (p_department_id IS NULL OR profile.department_id = p_department_id)
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_employees) employee
        WHERE employee->>'employee_id' = profile.id::text
      )
  LOOP
    SELECT COUNT(*)::integer INTO v_verified
    FROM public.crm_clients client
    WHERE client.created_by = v_profile.id
      AND client.verification_status = 'VERIFIED'
      AND client.verified_at >= p_period_start AND client.verified_at < p_period_end;
    v_total := v_total + COALESCE(v_verified, 0);
    v_employees := v_employees || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'employee_id', v_profile.id,
      'full_name', v_profile.full_name,
      'display_name_ar', v_profile.display_name_ar,
      'department_id', v_profile.department_id,
      'department_name', v_profile.department_name,
      'department_name_ar', v_profile.department_name_ar,
      'new_clients', 0,
      'previous_new_clients', CASE WHEN (v_result->>'comparison_available')::boolean THEN 0 ELSE NULL END,
      'change', CASE WHEN (v_result->>'comparison_available')::boolean THEN 0 ELSE NULL END,
      'verified_clients', COALESCE(v_verified, 0)
    )));
  END LOOP;

  v_result := jsonb_set(v_result, '{employees}', v_employees, true);
  v_result := jsonb_set(v_result, '{verified_clients}', to_jsonb(v_total), true);
  v_result := jsonb_set(v_result, '{verified_metric_available}', 'true'::jsonb, true);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_crm_client_growth_scoreboard(timestamptz,timestamptz,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_client_growth_scoreboard(timestamptz,timestamptz,uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
