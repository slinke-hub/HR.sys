// Synthetic regression suite. Network dependency audit and database restores run separately.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const checks = [
    'inbox-data', 'backend-rls-threat-matrix', 'backend-shared-logic-readiness',
    'backend-task-readiness', 'backend-project-readiness', 'assistant-data',
    'recruitment-data', 'header-notifications', 'notification-dropdown-viewport',
    'mobile-localization-notification-experience', 'crm-approval-notifications', 'project-todo-notification-access',
    'assigned-task-notification-preferences', 'crm-design-deliverable-approval', 'performance-data',
    'documents-data', 'employee-document-update-trigger', 'document-metadata-recognition',
    'payroll-data', 'admin-employee-request', 'employee-request-edit',
    'employee-request-withdrawal', 'request-approval-history', 'request-pending-priority',
    'detailed-email-request-controls', 'approval-review-ui', 'task-admin-approval',
    'leave-data', 'attendance-data', 'attendance-location-admin-edit',
    'attendance-midnight-auto-clockout', 'executive-admin-permissions', 'people-data',
    'employee-directory-ids', 'profile-company-employee-id', 'contract-form-fields',
    'stage-d1-navigation-drawer', 'stage-d1-navigation-drawer-rendered', 'header-directional-alignment',
    'login-light-mode-logo', 'admin-page-access-layout', 'mobile-back-navigation',
    'theme-foundation', 'web-no-mock-fallbacks', 'ui-input-theme-rendered',
    'runtime-config-isolation', 'crm-session-isolation', 'hr-suite-beta',
    'document-expiry-status', 'dashboard-clockout-radar-consistency', 'dashboard-clockout-radar-rendered',
    'dashboard-cyber-obsidian', 'dashboard-kpi-realtime', 'dashboard-layout-request',
    'dashboard-ui02-runtime-scope', 'employees-radar-access', 'file-backend-services',
    'auth-backend-services', 'notification-backend-services', 'crm-deal-approval-removal',
    'security-audit-policy', 'security-hardening', 'session-lifecycle',
    'navigation-search-rendered', 'assistant-interaction', 'attendance-interaction',
    'dashboard-interaction', 'documents-interaction', 'inbox-interaction',
    'leave-interaction', 'payroll-interaction', 'people-interaction',
    'performance-interaction', 'recruitment-interaction', 'release-rendering',
];
const failures = [];
for (const check of checks) {
    const ext = check === 'security-hardening' ? 'js' : 'cjs';
    const file = path.join(root, 'tests', check + '.test.' + ext);
    const run = spawnSync(process.execPath, [file], {
        cwd: root, stdio: 'inherit', timeout: 120000, windowsHide: true
    });
    if (run.status !== 0 || run.error) {
        console.error('FAIL', check, run.error?.message || run.signal || run.status);
        failures.push(check);
    }
}
console.log(checks.length - failures.length, 'of', checks.length, 'web release checks passed');
if (failures.length) {
    console.error('Failed checks', failures.join(', '));
    process.exitCode = 1;
}
