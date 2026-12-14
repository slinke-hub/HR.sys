const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const data = fs.readFileSync(path.join(root, 'js/data.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261129110000_request_approval_actor_history.sql'), 'utf8');
const priorApprovalMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20260912102600_allow_manager_approvals.sql'), 'utf8');

const helperSource = app.slice(app.indexOf('function getProfileEmployeeId('), app.indexOf('async function renderEmployeeRequestsWithApprovalHistory()'));
const context = {
  window: {
    formatEmployeeId: value => `MQ-${String(value).padStart(2, '0')}`,
    formatEmployeeName: profile => profile?.full_name_en || profile?.full_name || 'Unknown'
  },
  currentLang: 'en',
  t: key => key === 'request_not_recorded' ? 'Not recorded' : key
};
vm.runInNewContext(helperSource, context);

const finalWorkflow = {
  status: 'APPROVED',
  steps: [
    { step_order: 1, status: 'APPROVED', decided_by: 'first', decided_at: '2026-01-01T08:00:00Z' },
    { step_order: 2, status: 'APPROVED', decided_by: 'final', decided_at: '2026-01-01T21:30:00Z' }
  ]
};
const profiles = {
  first: { full_name_en: 'Intermediate Approver', employee_id: 'MQ-02', job_title: 'Supervisor' },
  final: { full_name_en: 'Final Approver', emp_index: 8, job_title: 'Manager' }
};
const finalResult = context.getRequestFinalApproval(finalWorkflow, 'APPROVED', profiles);
assert.equal(finalResult.name, 'Final Approver');
assert.equal(finalResult.employeeId, 'MQ-08');
assert.equal(finalResult.time, '12:30 am');
assert.equal(finalResult.date, '2 Jan 2026');
assert.equal(context.getRequestFinalApproval({ ...finalWorkflow, status: 'PENDING' }, 'PENDING', profiles).name, '—');
assert.equal(context.getRequestFinalApproval({ status: 'APPROVED', steps: [{ step_order: 1, status: 'APPROVED', approver_id: 'final', decided_at: '2026-01-01T00:00:00Z' }] }, 'APPROVED', profiles).name, 'Not recorded');
context.currentLang = 'ar';
assert.match(context.formatApprovalDateTime('2026-01-01T21:30:00Z').date, /٢٠٢٦/);
assert.equal(context.formatRequestCalendarDate('2026-11-29'), '٢٩ نوفمبر ٢٠٢٦');

assert.match(app, /request_approved_by/);
assert.match(app, /request_approved_date/);
assert.match(app, /data-employee-id=/);
assert.match(app, /reqApprovalFrom/);
assert.match(app, /openRequestApprovalHistory/);
assert.match(app, /request_actual_approver/);
assert.match(app, /reqStatus/);
assert.match(app, /data-approval-date/);
assert.match(app, /reqApprovalSort/);
assert.match(app, /colspan="8"/);
assert.match(data, /request_approval_history: "View approval history"/);
assert.match(data, /request_approval_history: "عرض سجل الموافقات"/);
assert.match(fs.readFileSync(path.join(root, 'css/components.css'), 'utf8'), /request-approval-history-modal/);
assert.match(fs.readFileSync(path.join(root, 'css/components.css'), 'utf8'), /request-archive-directory-card \.data-table \{ min-width:0; \}/);
assert.match(migration, /decided_by=auth\.uid\(\)/);
assert.match(migration, /ADD COLUMN IF NOT EXISTS decided_by UUID REFERENCES public\.profiles\(id\)/);
assert.doesNotMatch(migration, /UPDATE public\.request_approval_steps\s+SET decided_by/i);
const extractDecisionFunction = source => source.match(/CREATE OR REPLACE FUNCTION public\.decide_request_approval[\s\S]*?\n\$\$;/)?.[0].replace(/\r\n/g, '\n');
assert.equal(
  extractDecisionFunction(migration).replace('decided_at=NOW(),decided_by=auth.uid()', 'decided_at=NOW()'),
  extractDecisionFunction(priorApprovalMigration),
  'The existing approval authorization and workflow function must remain unchanged apart from capturing auth.uid().'
);

console.log('Request approval history synthetic checks passed.');
