-- Expand CRM referral sources and allow legacy XLS workbooks for quote/proposal files.
-- Production-only forward migration; does not backfill or rewrite client/deal records.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.crm_clients') IS NULL
     OR to_regprocedure('public.create_crm_client_secure(jsonb)') IS NULL
     OR to_regprocedure('public.update_crm_client_secure(uuid,jsonb)') IS NULL
     OR to_regprocedure('public.storage_object_metadata_allowed(text,text,jsonb)') IS NULL
     OR to_regprocedure('public.validate_shared_attachment_metadata()') IS NULL
     OR to_regprocedure('public.start_crm_quote_proposal(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'crm-deal-files') THEN
    RAISE EXCEPTION 'CRM presentation migration prerequisites are missing';
  END IF;
END;
$$;

ALTER TABLE public.crm_clients
  DROP CONSTRAINT IF EXISTS crm_clients_lead_source_check;

ALTER TABLE public.crm_clients
  ADD CONSTRAINT crm_clients_lead_source_check
  CHECK (
    lead_source IS NULL OR lead_source IN (
      'Social media', 'WhatsApp', 'TikTok', 'Instagram', 'Facebook',
      'LinkedIn', 'Indeed', 'Tweeter', 'Google', 'Old client', 'YouTube',
      'Through old client', 'Muqam website'
    )
  );

COMMENT ON COLUMN public.crm_clients.lead_source IS
  'Client acquisition source. Includes current choices and legacy values retained for existing records.';

-- Keep all existing file metadata rules and add XLS only for CRM deal files.
CREATE OR REPLACE FUNCTION public.storage_object_metadata_allowed(
  p_bucket text,
  p_object_name text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_mime text := lower(btrim(coalesce(p_metadata->>'mimetype', p_metadata->>'mimeType', '')));
  v_size_text text := coalesce(p_metadata->>'size', '');
  v_size bigint;
  v_name text := lower(coalesce(p_object_name, ''));
BEGIN
  IF p_bucket NOT IN ('task-attachments', 'contract-documents', 'crm-deal-files', 'hr-documents')
     OR v_name = '' OR v_name LIKE '%..%' OR position(chr(92) in v_name) > 0 THEN
    RETURN false;
  END IF;

  IF v_size_text <> '' THEN
    IF v_size_text !~ '^[0-9]+$' THEN RETURN false; END IF;
    v_size := v_size_text::bigint;
    IF v_size < 0 OR v_size > 26214400 THEN RETURN false; END IF;
  END IF;

  IF v_mime <> '' AND v_mime NOT IN (
    'application/pdf','image/jpeg','image/png','image/webp','text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) AND NOT (p_bucket = 'crm-deal-files' AND v_mime = 'application/vnd.ms-excel') THEN
    RETURN false;
  END IF;

  IF v_name ~ '\.(exe|com|bat|cmd|scr|js|vbs|ps1|sh|dll)(\.|$)' THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$$;

-- Extend the shared row validator only for CRM deal attachments, keeping XLS
-- blocked on unrelated task attachments.
DO $$
DECLARE
  v_definition text := pg_get_functiondef('public.validate_shared_attachment_metadata()'::regprocedure);
  v_pattern text := $pattern$IF v_type <> '' AND v_type NOT IN \(([^)]*)\) THEN$pattern$;
  v_replacement text := $replacement$IF v_type <> '' AND v_type NOT IN (\1) AND NOT (TG_TABLE_NAME = 'crm_deal_attachments' AND v_type = 'application/vnd.ms-excel') THEN$replacement$;
  v_updated text;
BEGIN
  v_updated := regexp_replace(v_definition, v_pattern, v_replacement, 'g');
  IF v_updated = v_definition THEN
    RAISE EXCEPTION 'Unexpected shared attachment validator; refusing XLS allowlist update';
  END IF;
  EXECUTE v_updated;
END;
$$;

-- Preserve the database's existing client DTO, validation, attribution, and grants,
-- changing only the secure RPC source allowlists.
DO $$
DECLARE
  v_pattern text := $pattern$'Social media'\s*,\s*'WhatsApp'\s*,\s*'Google'\s*,\s*'Instagram'\s*,\s*'TikTok'\s*,\s*'Facebook'\s*,\s*'LinkedIn'\s*,\s*'Indeed'\s*,\s*'Through old client'\s*,\s*'Muqam website'$pattern$;
  v_sources text := $sources$'Social media', 'WhatsApp', 'Google', 'Instagram', 'TikTok',
    'Facebook', 'LinkedIn', 'Indeed', 'Tweeter', 'YouTube', 'Old client',
    'Through old client', 'Muqam website'$sources$;
  v_definition text;
  v_updated text;
  v_function regprocedure;
BEGIN
  FOREACH v_function IN ARRAY ARRAY[
    'public.create_crm_client_secure(jsonb)'::regprocedure,
    'public.update_crm_client_secure(uuid,jsonb)'::regprocedure
  ] LOOP
    v_definition := pg_get_functiondef(v_function);
    v_updated := regexp_replace(v_definition, v_pattern, v_sources, 'g');
    IF v_updated = v_definition THEN
      RAISE EXCEPTION 'Unexpected definition for %, refusing source allowlist update', v_function;
    END IF;
    EXECUTE v_updated;
  END LOOP;
END;
$$;

-- Quote/Proposal must accept described PDFs, spreadsheets, and JPEG files;
-- the previous RPC restricted the proposal attachment to image MIME types.
DO $$
DECLARE
  v_definition text := pg_get_functiondef('public.start_crm_quote_proposal(uuid)'::regprocedure);
  v_updated text;
BEGIN
  IF strpos(v_definition, 'AND file_type LIKE ''image/%''') = 0 THEN
    RAISE EXCEPTION 'Unexpected Quote/Proposal workflow RPC; refusing proposal type update';
  END IF;
  v_updated := replace(v_definition, 'AND file_type LIKE ''image/%''', '');
  EXECUTE v_updated;
END;
$$;

-- Keep a restricted MIME list intact while adding the legacy XLS type. A NULL
-- list remains NULL so this migration does not tighten an unrestricted bucket.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY(
  SELECT DISTINCT mime
  FROM unnest(allowed_mime_types || ARRAY['application/vnd.ms-excel']) AS mime
  ORDER BY mime
)
WHERE id = 'crm-deal-files' AND allowed_mime_types IS NOT NULL
  AND NOT ('application/vnd.ms-excel' = ANY(allowed_mime_types));

NOTIFY pgrst, 'reload schema';
COMMIT;
