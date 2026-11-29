BEGIN;

ALTER TABLE public.requests
    ADD COLUMN IF NOT EXISTS loan_reason TEXT;

COMMENT ON COLUMN public.requests.loan_reason IS
    'Employee-provided reason for a loan request.';

COMMIT;
