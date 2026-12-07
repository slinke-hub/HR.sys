BEGIN;

ALTER TABLE public.crm_clients
  ADD COLUMN IF NOT EXISTS lead_source TEXT;

ALTER TABLE public.crm_clients
  DROP CONSTRAINT IF EXISTS crm_clients_lead_source_check;

ALTER TABLE public.crm_clients
  ADD CONSTRAINT crm_clients_lead_source_check
  CHECK (
    lead_source IS NULL OR lead_source IN (
      'Social media',
      'WhatsApp',
      'Google',
      'Instagram',
      'TikTok',
      'Facebook',
      'LinkedIn',
      'Indeed',
      'Through old client',
      'Muqam website'
    )
  );

COMMENT ON COLUMN public.crm_clients.lead_source IS
  'Client acquisition source: Social media, WhatsApp, Google, Instagram, TikTok, Facebook, LinkedIn, Indeed, Through old client, or Muqam website.';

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
  ));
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

  RETURN public.crm_client_dto(v_client);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_crm_client_secure(p_client_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_client public.crm_clients%ROWTYPE;
  v_assigned_to uuid;
  v_status text;
  v_name text;
  v_lead_source text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_crm(auth.uid()) THEN
    RAISE EXCEPTION 'CRM access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_client FROM public.crm_clients WHERE id = p_client_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Client not found or access denied' USING ERRCODE = '42501';
  END IF;

  v_name := CASE WHEN p_patch ? 'name' THEN NULLIF(BTRIM(COALESCE(p_patch->>'name', '')), '') ELSE v_client.name END;
  IF v_name IS NULL OR char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'Client name is required and must be 200 characters or fewer' USING ERRCODE = '22023';
  END IF;
  v_status := CASE WHEN p_patch ? 'status' THEN UPPER(BTRIM(COALESCE(p_patch->>'status', ''))) ELSE v_client.status END;
  IF v_status IS NULL OR char_length(v_status) > 40 THEN
    RAISE EXCEPTION 'Client status is invalid' USING ERRCODE = '22023';
  END IF;
  v_assigned_to := CASE WHEN p_patch ? 'assigned_to' THEN NULLIF(p_patch->>'assigned_to', '')::uuid ELSE v_client.assigned_to END;
  v_lead_source := CASE WHEN p_patch ? 'lead_source' THEN NULLIF(BTRIM(COALESCE(p_patch->>'lead_source', '')), '') ELSE v_client.lead_source END;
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

  UPDATE public.crm_clients
  SET name = v_name,
      email = CASE WHEN p_patch ? 'email' THEN NULLIF(BTRIM(p_patch->>'email'), '') ELSE email END,
      phone = CASE WHEN p_patch ? 'phone' THEN NULLIF(BTRIM(p_patch->>'phone'), '') ELSE phone END,
      company = CASE WHEN p_patch ? 'company' THEN NULLIF(BTRIM(p_patch->>'company'), '') ELSE company END,
      status = v_status,
      assigned_to = v_assigned_to,
      lead_source = v_lead_source
  WHERE id = p_client_id
  RETURNING * INTO v_client;

  RETURN public.crm_client_dto(v_client);
END;
$$;

REVOKE ALL ON FUNCTION public.crm_client_dto(public.crm_clients) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_crm_client_secure(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_crm_client_secure(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_crm_client_secure(jsonb), public.update_crm_client_secure(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
