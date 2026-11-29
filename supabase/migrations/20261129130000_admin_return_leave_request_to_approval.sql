BEGIN;

-- Keep each completed approval cycle intact before restarting the workflow.
CREATE TABLE IF NOT EXISTS public.employee_request_approval_cycles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_table TEXT NOT NULL CHECK (source_table IN ('requests', 'leave_requests')),
    source_id UUID NOT NULL,
    prior_status TEXT NOT NULL,
    prior_workflow JSONB NOT NULL,
    prior_steps JSONB NOT NULL DEFAULT '[]'::JSONB,
    reason TEXT,
    changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS employee_request_approval_cycles_source_idx
    ON public.employee_request_approval_cycles (source_table, source_id, changed_at DESC);

ALTER TABLE public.employee_request_approval_cycles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_request_approval_cycles FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_request_approval_cycles TO service_role;

CREATE OR REPLACE FUNCTION public.admin_return_employee_request_to_approval(
    p_source_table TEXT,
    p_source_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    workflow_row public.request_approval_workflows%ROWTYPE;
    first_step public.request_approval_steps%ROWTYPE;
    request_status TEXT;
    request_type_value TEXT;
    steps_snapshot JSONB;
    clean_reason TEXT := NULLIF(BTRIM(COALESCE(p_reason, '')), '');
    changed_at_value TIMESTAMPTZ := NOW();
BEGIN
    IF NOT public.is_employee_request_admin(auth.uid()) THEN
        RAISE EXCEPTION 'Only administrators can return requests to approval' USING ERRCODE = '42501';
    END IF;
    IF p_source_table NOT IN ('requests', 'leave_requests') THEN
        RAISE EXCEPTION 'Only leave requests can be returned to approval';
    END IF;

    IF p_source_table = 'requests' THEN
        SELECT status, request_type INTO request_status, request_type_value
        FROM public.requests WHERE id = p_source_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Employee request not found'; END IF;
        IF LOWER(COALESCE(request_type_value, '')) NOT LIKE '%leave%' THEN
            RAISE EXCEPTION 'This action is only available for leave requests';
        END IF;
    ELSE
        SELECT status INTO request_status
        FROM public.leave_requests WHERE id = p_source_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Leave request not found'; END IF;
    END IF;

    SELECT * INTO workflow_row
    FROM public.request_approval_workflows
    WHERE source_table = p_source_table AND source_id = p_source_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No approval workflow exists for this request; its manager approver cannot be determined';
    END IF;
    IF UPPER(COALESCE(workflow_row.status, '')) = 'PENDING'
       AND workflow_row.archived_at IS NULL THEN
        RAISE EXCEPTION 'This request is already awaiting approval';
    END IF;

    SELECT * INTO first_step
    FROM public.request_approval_steps
    WHERE workflow_id = workflow_row.id
    ORDER BY step_order
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND OR first_step.approver_id IS NULL THEN
        RAISE EXCEPTION 'The department manager approval stage is not configured';
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(step_row) ORDER BY step_row.step_order), '[]'::JSONB)
    INTO steps_snapshot
    FROM public.request_approval_steps AS step_row
    WHERE step_row.workflow_id = workflow_row.id;

    INSERT INTO public.employee_request_approval_cycles (
        source_table, source_id, prior_status, prior_workflow, prior_steps, reason, changed_by, changed_at
    ) VALUES (
        p_source_table,
        p_source_id,
        COALESCE(request_status, workflow_row.status, 'NOT RECORDED'),
        to_jsonb(workflow_row),
        steps_snapshot,
        clean_reason,
        auth.uid(),
        changed_at_value
    );

    UPDATE public.request_approval_steps
    SET status = 'PENDING', decision_note = NULL, decided_at = NULL, decided_by = NULL
    WHERE workflow_id = workflow_row.id;

    UPDATE public.request_approval_workflows
    SET status = 'PENDING', current_step = first_step.step_order,
        completed_at = NULL, archived_at = NULL, rejected_by = NULL, rejection_reason = NULL
    WHERE id = workflow_row.id;

    IF p_source_table = 'requests' THEN
        UPDATE public.requests
        SET status = 'PENDING', is_archived = FALSE, archived_at = NULL, rejection_reason = NULL
        WHERE id = p_source_id;
    ELSE
        UPDATE public.leave_requests
        SET status = 'PENDING', is_archived = FALSE, archived_at = NULL, rejection_reason = NULL
        WHERE id = p_source_id;
    END IF;

    RETURN jsonb_build_object(
        'status', 'PENDING',
        'current_step', first_step.step_order,
        'stage', first_step.stage_key,
        'approver_id', first_step.approver_id,
        'history_preserved', TRUE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_return_employee_request_to_approval(TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_return_employee_request_to_approval(TEXT, UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_employee_request_approval_cycles(
    p_source_table TEXT,
    p_source_id UUID
)
RETURNS SETOF JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_employee_request_admin(auth.uid()) THEN
        RAISE EXCEPTION 'Only administrators can view restarted approval cycles' USING ERRCODE = '42501';
    END IF;
    IF p_source_table NOT IN ('requests', 'leave_requests') THEN
        RAISE EXCEPTION 'Unsupported employee request type';
    END IF;
    RETURN QUERY
    SELECT jsonb_build_object(
        'prior_status', cycle.prior_status,
        'prior_workflow', cycle.prior_workflow,
        'prior_steps', cycle.prior_steps,
        'reason', cycle.reason,
        'changed_by', cycle.changed_by,
        'changed_at', cycle.changed_at
    )
    FROM public.employee_request_approval_cycles AS cycle
    WHERE cycle.source_table = p_source_table AND cycle.source_id = p_source_id
    ORDER BY cycle.changed_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_employee_request_approval_cycles(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_employee_request_approval_cycles(TEXT, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
