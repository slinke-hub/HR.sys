'use strict';
const assert = require('node:assert/strict');

// Both synthetic catalogs must include the reviewed grants before the ACL repair.
module.exports = function employeeAccessFixture(employeeAccessMigration) {
  const extractFunction = name => {
    const start = employeeAccessMigration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    assert.notEqual(start, -1, `Authentic Staging source is missing ${name}`);
    const end = employeeAccessMigration.indexOf('$$;', start);
    assert.notEqual(end, -1, `Could not extract authentic ${name} definition`);
    // PostgreSQL preserves function-body line endings in pg_get_functiondef.
    // The tracked migration is CRLF in this checkout while the reviewed
    // Staging export is LF; normalize the authentic DDL so the disposable
    // catalog reproduces the verified Staging definition fingerprints.
    return employeeAccessMigration.slice(start, end + 3).replace(/\r\n/g, '\n');
  };
  const employeeAccessTable = employeeAccessMigration.match(/CREATE TABLE IF NOT EXISTS public\.task_employee_access_grants\s*\([\s\S]*?\n\);/i)?.[0];
  assert.ok(employeeAccessTable, 'Could not extract the authentic employee-access registry definition');
  return `
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS department_id uuid,
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS display_name_ar text;
ALTER TABLE public.departments ADD COLUMN IF NOT EXISTS id uuid, ADD COLUMN IF NOT EXISTS name_ar text;
${employeeAccessTable}
ALTER TABLE public.task_employee_access_grants ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.task_employee_access_grants TO authenticated;
${['is_marketing_task_manager', 'is_sales_marketing_employee', 'is_ines_modani_profile', 'get_task_employee_access_grants', 'set_task_employee_access_grant'].map(extractFunction).join('\n')}
REVOKE ALL ON FUNCTION public.get_task_employee_access_grants() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_task_employee_access_grant(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_task_employee_access_grants() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_task_employee_access_grant(uuid, uuid, boolean) TO authenticated, service_role;
-- Reproduce the exact effective and explicit Staging ACL drift from the Nov 11 export.
GRANT EXECUTE ON FUNCTION public.get_task_employee_access_grants() TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_task_employee_access_grant(uuid, uuid, boolean) TO PUBLIC, anon;
`;
};
