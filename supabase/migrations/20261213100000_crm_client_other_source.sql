-- Allow employees to record a client referral source not covered by the
-- predefined list. The secure client RPCs remain the only write path.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.crm_clients') IS NULL
     OR to_regprocedure('public.create_crm_client_secure(jsonb)') IS NULL
     OR to_regprocedure('public.update_crm_client_secure(uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'CRM client source migration prerequisites are missing';
  END IF;
END;
$$;

ALTER TABLE public.crm_clients
  DROP CONSTRAINT IF EXISTS crm_clients_lead_source_check;

ALTER TABLE public.crm_clients
  ADD CONSTRAINT crm_clients_lead_source_check
  CHECK (
    lead_source IS NULL
    OR lead_source IN (
      'Social media', 'WhatsApp', 'TikTok', 'Instagram', 'Facebook',
      'LinkedIn', 'Indeed', 'Tweeter', 'Google', 'Old client', 'YouTube',
      'Through old client', 'Muqam website'
    )
    OR (
      left(lead_source, 7) = 'Other: '
      AND char_length(lead_source) <= 120
      AND char_length(btrim(substr(lead_source, 8))) > 0
    )
  );

-- Amend only the source validation clause in both existing secure RPCs. Their
-- authorization, creator attribution, field checks, and grants remain intact.
DO $$
DECLARE
  v_pattern text := $pattern$IF\s+v_lead_source\s+IS\s+NOT\s+NULL\s+AND\s+v_lead_source\s+NOT\s+IN\s*\(([^)]*)\)\s+THEN$pattern$;
  v_replacement text := $replacement$IF v_lead_source IS NOT NULL AND v_lead_source NOT IN (\1)
    AND NOT (
      left(v_lead_source, 7) = 'Other: '
      AND char_length(v_lead_source) <= 120
      AND char_length(btrim(substr(v_lead_source, 8))) > 0
    ) THEN$replacement$;
  v_definition text;
  v_updated text;
  v_function regprocedure;
BEGIN
  FOREACH v_function IN ARRAY ARRAY[
    'public.create_crm_client_secure(jsonb)'::regprocedure,
    'public.update_crm_client_secure(uuid,jsonb)'::regprocedure
  ] LOOP
    v_definition := pg_get_functiondef(v_function);
    v_updated := regexp_replace(v_definition, v_pattern, v_replacement, 'g');
    IF v_updated = v_definition THEN
      RAISE EXCEPTION 'Unexpected source validation in %, refusing RPC update', v_function;
    END IF;
    EXECUTE v_updated;
  END LOOP;
END;
$$;

COMMENT ON COLUMN public.crm_clients.lead_source IS
  'Client acquisition source. Other values use the bounded form "Other: <description>".';

NOTIFY pgrst, 'reload schema';
COMMIT;
