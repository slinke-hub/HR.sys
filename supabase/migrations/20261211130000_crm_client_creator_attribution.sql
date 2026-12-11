BEGIN;

ALTER TABLE public.crm_clients
  ADD COLUMN IF NOT EXISTS created_by uuid;

COMMENT ON COLUMN public.crm_clients.created_by IS
  'Authenticated user who created this CRM client. NULL is retained for historical clients without reliable attribution.';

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
        'full_name', profile.full_name,
        'display_name_ar', profile.display_name_ar
      ))
      FROM public.profiles profile
      WHERE profile.id = p_client.created_by
    ),
    'assigned_to', p_client.assigned_to,
    'lead_source', p_client.lead_source,
    'assigned_employee', (
      SELECT jsonb_strip_nulls(jsonb_build_object(
        'id', profile.id,
        'full_name', profile.full_name,
        'display_name_ar', profile.display_name_ar,
        'emp_index', profile.emp_index
      ))
      FROM public.profiles profile
      WHERE profile.id = p_client.assigned_to
    )
  )) || jsonb_build_object('created_by', p_client.created_by);
$$;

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

  INSERT INTO public.crm_clients(name, email, phone, company, status, assigned_to, lead_source, created_by)
  VALUES (
    v_name,
    NULLIF(BTRIM(p_client->>'email'), ''),
    NULLIF(BTRIM(p_client->>'phone'), ''),
    NULLIF(BTRIM(p_client->>'company'), ''),
    v_status,
    v_assigned_to,
    v_lead_source,
    auth.uid()
  )
  RETURNING * INTO v_client;

  RETURN public.crm_client_dto(v_client);
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_crm_client_creator_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'CRM client creator attribution is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_clients_created_by_immutable ON public.crm_clients;
CREATE TRIGGER crm_clients_created_by_immutable
  BEFORE UPDATE OF created_by ON public.crm_clients
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_crm_client_creator_change();

REVOKE ALL ON FUNCTION public.crm_client_dto(public.crm_clients) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_crm_client_secure(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.prevent_crm_client_creator_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_crm_client_secure(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
