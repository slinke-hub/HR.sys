/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('js/app.js');
const css = read('css/components.css');
const html = read('index.html');
const worker = read('sw.js');
const db = read('js/db.js');
const dashboard = read('src/crm-dashboard.jsx');

assert.match(app, /const isMq08Profile = .*emp_index\) === 8/s);
assert.match(app, /function canMq08ChangeCrmDesignDealStatus\(task\)/);
const gate = app.match(/function canMq08ChangeCrmDesignDealStatus\(task\) \{[^}]+\}/)[0];
function mayUpdate(task, mq08) {
  return require('node:vm').runInNewContext(gate + '\ncanMq08ChangeCrmDesignDealStatus(task)', {
    task, currentUser: { id: 'assignee' }, isMq08Profile: () => mq08
  });
}
const design = { crm_workflow_kind: 'QUOTE_PROPOSAL_DESIGN', crm_deal_id: 'deal', assignee_id: 'assignee' };
assert.equal(mayUpdate(design, true), true);
assert.equal(mayUpdate(design, false), false);
assert.equal(mayUpdate({ ...design, assignee_id: 'someone-else' }, true), false);
assert.equal(mayUpdate({ ...design, crm_deal_id: null }, true), false);
assert.equal(mayUpdate({ ...design, crm_workflow_kind: 'OTHER' }, true), false);
assert.equal(mayUpdate({ ...design, crm_workflow_kind: 'QUOTE_PROPOSAL', assignee_id: null, assignee_ids: ['assignee'] }, false), true);
assert.match(app, /id="crmDesignDealStatusSelect"/);
assert.match(app, /IN_PROGRESS[\s\S]*LATE[\s\S]*COMPLETED/);
assert.match(app, /window\.handleCrmDesignDealStatusChange = async function/);
assert.match(app, /IN_PROGRESS: 'in_progress'[\s\S]*LATE: 'late'[\s\S]*COMPLETED: 'completed'/);
assert.match(app, /window\.taskV2ChangeStage\(taskId, requestedTaskStatus\)/);
assert.match(app, /window\.refreshCrmDashboardInBackground/);
assert.match(html, /id="dealWorkflowDesignTaskStatus"/);
assert.match(app, /function renderDealWorkflowDesignTaskStatus\(workflow, isMq08Viewer\)/);
assert.match(app, /id="dealWorkflowDesignTaskStatusSelect"/);
assert.match(app, /window\.handleDealWorkflowDesignTaskStatusChange = async function/);
assert.match(app, /window\.taskV2ChangeStage\(task\.id, taskStatus\)/);
assert.match(app, /Complete · Waiting for approval/);
assert.match(db, /completion_requested_at, crm_workflow_kind, crm_deal_id, assignee_id, assignee_ids/);
assert.match(dashboard, /designInProgress: 'In progress'/);
assert.match(dashboard, /designCompleted: 'Complete'/);
assert.match(dashboard, /designCompleted: 'مكتملة'/);
assert.match(dashboard, /designInProgress, classes: 'tw-bg-amber-50 tw-text-amber-700/);
assert.match(dashboard, /designCompleted, classes: 'tw-bg-emerald-50 tw-text-emerald-700/);
assert.match(css, /\.task-crm-design-status-control/);
assert.match(css, /\.task-crm-design-status-select/);
assert.match(css, /\.deal-workflow-design-status-actions/);
assert.match(html, /css\/components\.css\?v=\d+/);
assert.match(html, /js\/db\.js\?v=\d+/);
assert.ok(Number(html.match(/js\/crm-dashboard\.bundle\.js\?v=(\d+)/)?.[1]) >= 2026100408);
assert.match(html, /js\/app\.js\?v=\d+/);
assert.ok(Number(worker.match(/muqam-hr-mobile-v(\d+)/)?.[1]) >= 255);

console.log('MQ-08 CRM Design task deal-status selector tests passed.');
