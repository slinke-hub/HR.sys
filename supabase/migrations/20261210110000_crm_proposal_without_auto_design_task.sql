BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '120s';

-- Permit only the authenticated Quote & Proposal handoff to pass the
-- Discussion -> Negotiation trigger after validating the deal's own files.
-- The transaction-scoped context is private and never grants table access.
CREATE TABLE IF NOT EXISTS hrsys_private.crm_quote_proposal_file_handoff_context (
  backend_pid integer NOT NULL,
  transaction_id bigint NOT NULL,
  actor_id uuid NOT NULL,
  deal_id uuid NOT NULL,
  PRIMARY KEY (backend_pid, transaction_id)
);
ALTER TABLE hrsys_private.crm_quote_proposal_file_handoff_context OWNER TO postgres;
REVOKE ALL ON TABLE hrsys_private.crm_quote_proposal_file_handoff_context FROM PUBLIC, anon, authenticated, service_role;

DO $migration$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  IF to_regprocedure('public.start_crm_quote_proposal_and_advance(uuid)') IS NULL
     OR to_regprocedure('public.enforce_deal_workflow_transition()') IS NULL
     OR to_regprocedure('public.create_project_from_won_deal_v2(uuid,jsonb)') IS NULL
     OR (
       pg_get_functiondef('public.start_crm_quote_proposal_and_advance(uuid)'::regprocedure)
         NOT LIKE '%public.start_crm_quote_proposal(p_deal_id)%'
       AND pg_get_functiondef('public.start_crm_quote_proposal_and_advance(uuid)'::regprocedure)
         NOT LIKE '%no Design task was created%'
     )
     OR pg_get_functiondef('public.enforce_deal_workflow_transition()'::regprocedure)
          NOT LIKE '%Submit all required Quote & Proposal fields and files before Negotiation%'
     THEN
    RAISE EXCEPTION 'Active CRM Quote & Proposal workflow differs from the reviewed Production baseline';
  END IF;

  -- Keep the trigger's existing readiness guard. Extend its private helper only
  -- for a transaction/actor/deal-bound handoff context set after the RPC has
  -- authenticated the caller and verified the deal and both required files.
  EXECUTE $function$
    CREATE OR REPLACE FUNCTION hrsys_private.crm_quote_proposal_submission_ready(p_deal_id uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $body$
      SELECT EXISTS (
        SELECT 1
        FROM public.crm_generated_tasks mapping
        JOIN public.tasks task ON task.id = mapping.task_id
          AND task.crm_deal_id = mapping.deal_id
          AND task.crm_workflow_kind = 'QUOTE_PROPOSAL'
          AND task.archived_at IS NULL
        WHERE mapping.deal_id = p_deal_id
          AND mapping.kind = 'QUOTE_PROPOSAL'
          AND COALESCE(CARDINALITY(task.submission_links), 0) > 0
          AND EXISTS (
            SELECT 1 FROM public.crm_deal_attachments source_file
            WHERE source_file.deal_id = p_deal_id AND source_file.category = 'QUOTATION'
              AND source_file.is_archived = false AND NULLIF(BTRIM(source_file.file_url), '') IS NOT NULL
          )
          AND EXISTS (
            SELECT 1 FROM public.crm_deal_attachments source_file
            WHERE source_file.deal_id = p_deal_id AND source_file.category = 'PROPOSAL'
              AND source_file.is_archived = false AND NULLIF(BTRIM(source_file.file_url), '') IS NOT NULL
              AND NULLIF(BTRIM(source_file.description), '') IS NOT NULL AND source_file.file_type LIKE 'image/%'
          )
          AND NOT EXISTS (
            SELECT 1 FROM UNNEST(task.submission_links) submitted_link
            WHERE NOT EXISTS (
              SELECT 1 FROM public.task_attachments attachment
              WHERE attachment.task_id = task.id AND attachment.file_url = submitted_link
                AND attachment.is_archived = false
                AND (attachment.file_type = 'application/pdf' OR attachment.file_type LIKE 'image/%')
            )
          )
      ) OR EXISTS (
        SELECT 1
        FROM hrsys_private.crm_quote_proposal_file_handoff_context context
        WHERE context.backend_pid = pg_backend_pid()
          AND context.transaction_id = txid_current()
          AND context.actor_id = auth.uid()
          AND context.deal_id = p_deal_id
          AND EXISTS (
            SELECT 1 FROM public.crm_deal_attachments source_file
            WHERE source_file.deal_id = p_deal_id AND source_file.category = 'QUOTATION'
              AND source_file.is_archived = false AND NULLIF(BTRIM(source_file.file_url), '') IS NOT NULL
          )
          AND EXISTS (
            SELECT 1 FROM public.crm_deal_attachments source_file
            WHERE source_file.deal_id = p_deal_id AND source_file.category = 'PROPOSAL'
              AND source_file.is_archived = false AND NULLIF(BTRIM(source_file.file_url), '') IS NOT NULL
              AND NULLIF(BTRIM(source_file.description), '') IS NOT NULL AND source_file.file_type LIKE 'image/%'
          )
      );
    $body$;
  $function$;
  ALTER FUNCTION hrsys_private.crm_quote_proposal_submission_ready(uuid) OWNER TO postgres;
  REVOKE ALL ON FUNCTION hrsys_private.crm_quote_proposal_submission_ready(uuid) FROM PUBLIC, anon, authenticated, service_role;

  -- Keep Quote & Proposal file validation, deal assignment, approval metadata,
  -- notifications/activity, and transaction atomicity. Do not call the task
  -- generator from the upload handoff; existing task rows remain untouched.
  EXECUTE $function$
    CREATE OR REPLACE FUNCTION public.start_crm_quote_proposal_and_advance(p_deal_id uuid)
    RETURNS uuid
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $body$
    DECLARE
      deal_row public.crm_deals%ROWTYPE;
    BEGIN
      IF auth.uid() IS NULL
         OR NOT COALESCE(public.can_access_crm(auth.uid()), false)
         OR NOT EXISTS (
           SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND is_active IS DISTINCT FROM false
         ) THEN
        RAISE EXCEPTION 'CRM access denied' USING ERRCODE = '42501';
      END IF;

      SELECT * INTO deal_row FROM public.crm_deals WHERE id = p_deal_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'CRM deal not found' USING ERRCODE = 'P0002'; END IF;
      IF auth.uid() IS DISTINCT FROM deal_row.created_by
         AND auth.uid() IS DISTINCT FROM deal_row.assigned_to
         AND NOT auth.uid() = ANY(COALESCE(deal_row.assignee_ids, '{}'::uuid[])) THEN
        RAISE EXCEPTION 'Deal assignment required' USING ERRCODE = '42501';
      END IF;
      IF deal_row.stage <> 'DISCUSSION' THEN
        RAISE EXCEPTION 'Deal must be in Discussion before the Quote & Proposal handoff' USING ERRCODE = '23514';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id = p_deal_id AND category = 'QUOTATION' AND is_archived = false
           AND NULLIF(BTRIM(file_url), '') IS NOT NULL
      ) OR NOT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id = p_deal_id AND category = 'PROPOSAL' AND is_archived = false
           AND NULLIF(BTRIM(file_url), '') IS NOT NULL
           AND NULLIF(BTRIM(description), '') IS NOT NULL
           AND file_type LIKE 'image/%'
      ) THEN
        RAISE EXCEPTION 'Quote and described proposal image are required' USING ERRCODE = '23514';
      END IF;

      INSERT INTO hrsys_private.crm_quote_proposal_file_handoff_context(
        backend_pid, transaction_id, actor_id, deal_id
      ) VALUES (pg_backend_pid(), txid_current(), auth.uid(), p_deal_id)
      ON CONFLICT (backend_pid, transaction_id) DO UPDATE
        SET actor_id = EXCLUDED.actor_id, deal_id = EXCLUDED.deal_id;

      UPDATE public.crm_deals
         SET stage = 'NEGOTIATION',
             approval_type = 'QUOTE_PROPOSAL',
             workflow_status = 'DESIGN_IN_PROGRESS',
             proposal_sent_at = COALESCE(proposal_sent_at, now())
       WHERE id = p_deal_id AND stage = 'DISCUSSION';
      IF NOT FOUND THEN RAISE EXCEPTION 'Deal stage changed before Quote & Proposal handoff' USING ERRCODE = '40001'; END IF;

      DELETE FROM hrsys_private.crm_quote_proposal_file_handoff_context
       WHERE backend_pid = pg_backend_pid() AND transaction_id = txid_current();
      INSERT INTO public.crm_deal_activity(deal_id, action, from_status, to_status, note, actor_id)
      VALUES (p_deal_id, 'STAGE_CHANGED', 'DISCUSSION', 'NEGOTIATION',
              'Required Quote & Proposal files uploaded; no Design task was created.', auth.uid());
      RETURN NULL;
    END
    $body$;
  $function$;

  -- Keep quotation and proposal documentation mandatory; remove only the
  -- task-completion/deliverables prerequisite. All later RPC checks remain.
  v_definition := replace(replace(
    pg_get_functiondef('public.create_project_from_won_deal_v2(uuid,jsonb)'::regprocedure),
    E'\r\n', E'\n'), E'\r', E'\n');
  v_old := $old$
    IF NOT EXISTS (SELECT 1 FROM public.crm_deal_attachments WHERE deal_id = p_deal_id AND category = 'QUOTATION' AND is_archived = false) THEN
        RAISE EXCEPTION 'Upload a quote document first' USING ERRCODE = '23514';
    END IF;
    IF (v_deal.approval_type = 'QUOTE_PROPOSAL' OR v_deal.design_task_id IS NOT NULL) AND (
        NOT EXISTS (SELECT 1 FROM public.crm_deal_attachments WHERE deal_id = p_deal_id AND category = 'PROPOSAL' AND is_archived = false)
        OR NOT EXISTS (SELECT 1 FROM public.tasks WHERE id = v_deal.design_task_id AND LOWER(status) = 'completed'
            AND COALESCE(cardinality(submission_links), 0) > 0)
    ) THEN RAISE EXCEPTION 'Complete the proposal Design and its required deliverables first' USING ERRCODE = '23514'; END IF;
$old$;
  v_new := $new$
    IF NOT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id = p_deal_id AND category = 'QUOTATION' AND is_archived = false
           AND NULLIF(BTRIM(file_url), '') IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Upload a quote document first' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id = p_deal_id AND category = 'PROPOSAL' AND is_archived = false
           AND NULLIF(BTRIM(file_url), '') IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Upload a proposal document first' USING ERRCODE = '23514';
    END IF;
$new$;
  IF position(v_old IN v_definition) > 0 THEN
    v_definition := replace(v_definition, v_old, v_new);
    EXECUTE v_definition;
  ELSIF v_definition NOT LIKE '%Upload a proposal document first%'
     OR v_definition LIKE '%Complete the proposal Design and its required deliverables first%' THEN
    RAISE EXCEPTION 'Won-deal Design gate differs from reviewed baseline';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = 'public.start_crm_quote_proposal_and_advance(uuid)'::regprocedure
       AND p.proowner = 'postgres'::regrole AND p.prosecdef
       AND p.proconfig = ARRAY['search_path=public, pg_temp']::text[]
       AND has_function_privilege('anon', p.oid, 'EXECUTE') IS FALSE
       AND has_function_privilege('authenticated', p.oid, 'EXECUTE') IS TRUE
  ) THEN RAISE EXCEPTION 'Quote & Proposal handoff security properties changed'; END IF;
END
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
