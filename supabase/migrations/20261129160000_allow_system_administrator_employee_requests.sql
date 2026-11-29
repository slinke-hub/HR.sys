BEGIN;

-- Match the application's System Administrator role alias in the database
-- authorization predicates used by request INSERT and SELECT policies.
CREATE OR REPLACE FUNCTION public.is_system_admin(p_user_id uuid DEFAULT auth.uid())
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
      AND UPPER(COALESCE(profile.role, '')) IN (
        'ADMIN',
        'ROLE_SYSTEM_ADMIN',
        'SYSTEM_ADMIN',
        'SYSTEM ADMINISTRATOR'
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_employee_request_admin(p_user_id uuid DEFAULT auth.uid())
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
      AND profile.is_active IS DISTINCT FROM FALSE
      AND (
        UPPER(REPLACE(COALESCE(profile.role, ''), '_', ' ')) IN (
          'ADMIN',
          'OWNER',
          'ROLE SYSTEM ADMIN',
          'SYSTEM ADMIN',
          'SYSTEM ADMINISTRATOR'
        )
        OR UPPER(BTRIM(REGEXP_REPLACE(COALESCE(profile.job_title, ''), '[_-]+', ' ', 'g'))) IN (
          'GM',
          'GENERAL MANAGER',
          'CEO',
          'CHIEF EXECUTIVE',
          'CHIEF EXECUTIVE OFFICER',
          'MARKETING MANAGER'
        )
        OR UPPER(COALESCE(profile.employee_id, '')) IN ('MQ-04', 'MQ-05')
      )
  );
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
