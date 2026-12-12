BEGIN;

DO $$
BEGIN
  IF to_regclass('public.crm_clients') IS NULL
     OR to_regclass('public.crm_client_verification_events') IS NULL
     OR to_regprocedure('public.crm_client_dto(public.crm_clients)') IS NULL
     OR to_regprocedure('public.get_crm_client_growth_scoreboard(timestamptz,timestamptz,uuid)') IS NULL THEN
    RAISE EXCEPTION 'CRM client auto-screening prerequisites are missing';
  END IF;
END;
$$;

ALTER TABLE public.crm_clients
  ADD COLUMN IF NOT EXISTS screening_flags text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS screened_at timestamptz;

ALTER TABLE public.crm_clients DROP CONSTRAINT IF EXISTS crm_clients_verification_status_check;
ALTER TABLE public.crm_clients ADD CONSTRAINT crm_clients_verification_status_check
  CHECK (verification_status IN ('UNVERIFIED','AUTO_CHECKED','NEEDS_REVIEW','REVIEWED','VERIFIED','NEEDS_CORRECTION'));
ALTER TABLE public.crm_client_verification_events DROP CONSTRAINT IF EXISTS crm_client_verification_events_status_check;
ALTER TABLE public.crm_client_verification_events ADD CONSTRAINT crm_client_verification_events_status_check
  CHECK (status IN ('UNVERIFIED','AUTO_CHECKED','NEEDS_REVIEW','REVIEWED','VERIFIED','NEEDS_CORRECTION'));

CREATE OR REPLACE FUNCTION public.crm_client_auto_screen_flags(
  p_client_id uuid, p_name text, p_email text, p_phone text
) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_flags text[] := ARRAY[]::text[];
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
BEGIN
  IF nullif(btrim(coalesce(p_name, '')), '') IS NULL THEN
    v_flags := array_append(v_flags, 'missing_name');
  END IF;
  IF v_email = '' AND v_phone = '' THEN
    v_flags := array_append(v_flags, 'missing_contact');
  END IF;
  IF v_email <> '' AND v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    v_flags := array_append(v_flags, 'invalid_email');
  END IF;
  IF v_phone <> '' AND (length(v_phone) < 7 OR length(v_phone) > 15) THEN
    v_flags := array_append(v_flags, 'invalid_phone');
  END IF;
  IF v_email <> '' AND v_email ~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
     AND EXISTS (SELECT 1 FROM public.crm_clients c WHERE c.id IS DISTINCT FROM p_client_id AND lower(btrim(coalesce(c.email,''))) = v_email) THEN
    v_flags := array_append(v_flags, 'duplicate_email');
  END IF;
  IF length(v_phone) BETWEEN 7 AND 15
     AND EXISTS (SELECT 1 FROM public.crm_clients c WHERE c.id IS DISTINCT FROM p_client_id AND regexp_replace(coalesce(c.phone,''), '[^0-9]', '', 'g') = v_phone) THEN
    v_flags := array_append(v_flags, 'duplicate_phone');
  END IF;
  RETURN v_flags;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_client_auto_screen_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_flags text[];
BEGIN
  v_flags := public.crm_client_auto_screen_flags(NEW.id, NEW.name, NEW.email, NEW.phone);
  NEW.screening_flags := v_flags;
  NEW.screened_at := transaction_timestamp();
  NEW.verification_status := CASE WHEN cardinality(v_flags) = 0 THEN 'AUTO_CHECKED' ELSE 'NEEDS_REVIEW' END;
  NEW.verified_at := NULL;
  NEW.verified_by := NULL;
  NEW.verification_note := NULL;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.crm_client_verification_events(client_id,status,reviewer_id,note)
    VALUES (NEW.id,NEW.verification_status,NULL,
      'Automatic data-quality screening. Flags: ' || coalesce(array_to_string(v_flags, ', '), 'none'));
  ELSIF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
    INSERT INTO public.crm_client_verification_events(client_id,status,reviewer_id,note)
    VALUES (NEW.id,NEW.verification_status,NULL,
      'Automatic data-quality screening. Flags: ' || coalesce(array_to_string(v_flags, ', '), 'none'));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_client_verification_invalidate_identity_change ON public.crm_clients;
DROP TRIGGER IF EXISTS crm_client_auto_screen_insert ON public.crm_clients;
DROP TRIGGER IF EXISTS crm_client_auto_screen_update ON public.crm_clients;
CREATE TRIGGER crm_client_auto_screen_insert BEFORE INSERT ON public.crm_clients
  FOR EACH ROW EXECUTE FUNCTION public.crm_client_auto_screen_trigger();
CREATE TRIGGER crm_client_auto_screen_update BEFORE UPDATE OF name, email, phone, company, lead_source ON public.crm_clients
  FOR EACH ROW WHEN ((NEW.name, NEW.email, NEW.phone, NEW.company, NEW.lead_source) IS DISTINCT FROM (OLD.name, OLD.email, OLD.phone, OLD.company, OLD.lead_source))
  EXECUTE FUNCTION public.crm_client_auto_screen_trigger();

-- Historical records are screened in place. Existing manually approved records remain clearly identified as HR reviewed.
UPDATE public.crm_clients c SET
  screening_flags = public.crm_client_auto_screen_flags(c.id,c.name,c.email,c.phone),
  screened_at = coalesce(c.screened_at, c.created_at, transaction_timestamp()),
  verification_status = CASE
    WHEN c.verification_status IN ('VERIFIED','REVIEWED') THEN 'REVIEWED'
    WHEN cardinality(public.crm_client_auto_screen_flags(c.id,c.name,c.email,c.phone)) = 0 THEN 'AUTO_CHECKED'
    ELSE 'NEEDS_REVIEW'
  END;

COMMENT ON COLUMN public.crm_clients.screening_flags IS 'Server-calculated data-quality flags; not proof of identity or working contact.';
COMMENT ON COLUMN public.crm_clients.screened_at IS 'Last time server-side automatic client data checks ran.';

CREATE OR REPLACE FUNCTION public.crm_client_dto(p_client public.crm_clients)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id',p_client.id,'name',p_client.name,'email',p_client.email,'phone',p_client.phone,
    'company',p_client.company,'status',p_client.status,'created_at',p_client.created_at,
    'created_by_employee',(SELECT jsonb_strip_nulls(jsonb_build_object('full_name',p.full_name,'display_name_ar',p.display_name_ar)) FROM public.profiles p WHERE p.id=p_client.created_by),
    'assigned_to',p_client.assigned_to,'lead_source',p_client.lead_source,
    'assigned_employee',(SELECT jsonb_strip_nulls(jsonb_build_object('id',p.id,'full_name',p.full_name,'display_name_ar',p.display_name_ar,'emp_index',p.emp_index)) FROM public.profiles p WHERE p.id=p_client.assigned_to),
    'verification_status',p_client.verification_status,'verified_at',p_client.verified_at,
    'verified_by_name',(SELECT p.full_name FROM public.profiles p WHERE p.id=p_client.verified_by),
    'verified_by_name_ar',(SELECT p.display_name_ar FROM public.profiles p WHERE p.id=p_client.verified_by),
    'screening_flags',to_jsonb(p_client.screening_flags),'screened_at',p_client.screened_at,'created_by',p_client.created_by
  ));
$$;

CREATE OR REPLACE FUNCTION public.review_crm_client_verification(
  p_client_id uuid, p_status text, p_name_confirmed boolean DEFAULT false,
  p_contact_confirmed boolean DEFAULT false, p_identity_confirmed boolean DEFAULT false,
  p_note text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_client public.crm_clients%ROWTYPE; v_status text := upper(btrim(coalesce(p_status,''))); v_note text := nullif(btrim(coalesce(p_note,'')), ''); v_reviewer uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.crm_client_verification_reviewer(auth.uid()) THEN
    RAISE EXCEPTION 'Client screening review access denied' USING ERRCODE='42501';
  END IF;
  IF v_status NOT IN ('REVIEWED','NEEDS_CORRECTION') THEN
    RAISE EXCEPTION 'Select Reviewed or Needs correction' USING ERRCODE='22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note)>500 THEN RAISE EXCEPTION 'Review notes must be 500 characters or fewer' USING ERRCODE='22023'; END IF;
  SELECT p.id INTO v_reviewer FROM public.profiles p WHERE p.id=auth.uid();
  SELECT * INTO v_client FROM public.crm_clients WHERE id=p_client_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client not found or access denied' USING ERRCODE='42501'; END IF;
  UPDATE public.crm_clients SET verification_status=v_status,
    verified_at=CASE WHEN v_status='REVIEWED' THEN transaction_timestamp() ELSE NULL END,
    verified_by=CASE WHEN v_status='REVIEWED' THEN auth.uid() ELSE NULL END,
    verification_note=v_note WHERE id=p_client_id RETURNING * INTO v_client;
  INSERT INTO public.crm_client_verification_events(client_id,status,reviewer_id,name_confirmed,contact_confirmed,identity_confirmed,note)
  VALUES(p_client_id,v_status,v_reviewer,false,false,false,v_note);
  RETURN public.crm_client_dto(v_client);
END;
$$;

-- A refreshed scoreboard metric means records passing automated checks at their current state, credited by original creation month.
CREATE OR REPLACE FUNCTION public.get_crm_client_growth_scoreboard(
  p_period_start timestamptz, p_period_end timestamptz, p_department_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_result jsonb; v_employees jsonb := '[]'::jsonb; v_employee jsonb; v_employee_id uuid;
  v_count integer; v_total integer := 0; v_profile record;
BEGIN
  v_result := public.get_crm_client_growth_scoreboard_base(p_period_start,p_period_end,p_department_id);
  FOR v_employee IN SELECT value FROM jsonb_array_elements(coalesce(v_result->'employees','[]'::jsonb)) LOOP
    v_employee_id := nullif(v_employee->>'employee_id','')::uuid;
    SELECT count(*)::integer INTO v_count FROM public.crm_clients c
      WHERE c.created_by=v_employee_id AND c.verification_status IN ('AUTO_CHECKED','REVIEWED')
        AND c.created_at>=p_period_start AND c.created_at<p_period_end;
    v_total := v_total + coalesce(v_count,0);
    v_employees := v_employees || jsonb_build_array(v_employee || jsonb_build_object('auto_checked_clients',coalesce(v_count,0)));
  END LOOP;
  FOR v_profile IN
    SELECT DISTINCT p.id,p.full_name,p.display_name_ar,p.department_id,d.name AS department_name,d.name_ar AS department_name_ar
    FROM public.crm_clients c JOIN public.profiles p ON p.id=c.created_by
    LEFT JOIN public.departments d ON d.id=p.department_id
    WHERE c.verification_status IN ('AUTO_CHECKED','REVIEWED') AND c.created_at>=p_period_start AND c.created_at<p_period_end
      AND (p_department_id IS NULL OR p.department_id=p_department_id)
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_employees) e WHERE e->>'employee_id'=p.id::text)
  LOOP
    SELECT count(*)::integer INTO v_count FROM public.crm_clients c
      WHERE c.created_by=v_profile.id AND c.verification_status IN ('AUTO_CHECKED','REVIEWED')
        AND c.created_at>=p_period_start AND c.created_at<p_period_end;
    v_total := v_total + coalesce(v_count,0);
    v_employees := v_employees || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'employee_id',v_profile.id,'full_name',v_profile.full_name,'display_name_ar',v_profile.display_name_ar,
      'department_id',v_profile.department_id,'department_name',v_profile.department_name,'department_name_ar',v_profile.department_name_ar,
      'new_clients',0,'previous_new_clients',CASE WHEN (v_result->>'comparison_available')::boolean THEN 0 ELSE NULL END,
      'change',CASE WHEN (v_result->>'comparison_available')::boolean THEN 0 ELSE NULL END,'auto_checked_clients',v_count)));
  END LOOP;
  v_result := jsonb_set(v_result,'{employees}',v_employees,true);
  v_result := jsonb_set(v_result,'{auto_checked_clients}',to_jsonb(v_total),true);
  v_result := jsonb_set(v_result,'{auto_checked_metric_available}','true'::jsonb,true);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_client_auto_screen_flags(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.crm_client_auto_screen_trigger() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.review_crm_client_verification(uuid,text,boolean,boolean,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_crm_client_verification(uuid,text,boolean,boolean,boolean,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_crm_client_growth_scoreboard(timestamptz,timestamptz,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
