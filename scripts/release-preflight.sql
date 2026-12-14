-- Read-only dependency check. No employee or authentication rows are read.
with required(rel,cols) as (values
('profiles','id role job_title full_name is_active manager_id department_id annual_leave_allowance sick_leave_allowance'),
('departments','id'),
('user_permissions','user_id allowed_pages disabled_features disabled_pages'),
('role_permissions','role allowed_pages disabled_features disabled_pages'),
('attendance','employee_id date clock_in_time clock_out_time clock_out_type overtime_hours'),
('payroll_settings','id is_overtime_enabled'),
('released_payslips','employee_id employee_name month_year base_salary commission overtime_pay deductions net_pay'),
('employee_documents','id employee_id doc_name doc_base64 doc_type owner_name owner_email owner_phone responsible_name responsible_email expiration_date last_notification_status last_notification_error last_notified_at'),
('reminders','user_id status'),
('leave_requests','employee_id start_date end_date leave_type status created_at'),
('requests','employee_id start_date end_date leave_type status created_at number_of_days request_type')
), missing as (
select rel||'.'||c as item from required cross join lateral unnest(string_to_array(cols,' ')) f(c)
where not exists(select from information_schema.columns where table_schema='public' and table_name=rel and column_name=c)
union all select 'get_my_request_statuses()' where to_regprocedure('public.get_my_request_statuses()') is null)
select coalesce(string_agg(item,', ' order by item),'ready') as missing_dependencies,
to_regprocedure('public.my_assistant_summary(text)') is not null as assistant_already_present,
to_regprocedure('public.recruitment_scope()') is not null as recruiting_already_present,
to_regprocedure('public.payroll_manager_allowed()') is not null as payroll_already_present,
to_regprocedure('public.document_access_scope()') is not null as documents_already_present,
to_regprocedure('public.performance_access(uuid,text)') is not null as performance_already_present
from missing;
