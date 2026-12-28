'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const src = fs.readFileSync(require('node:path').join(__dirname, '../js/app.js'), 'utf8');

function section(start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'Missing ' + start);
  return src.slice(a, b);
}

const reviewer = 'synthetic-reviewer';
let steps = [
  { id: 'own', approver_id: reviewer, deal_id: 'one', deal: { title: 'Synthetic own' } },
  { id: 'other', approver_id: 'someone-else', deal_id: 'two', deal: { title: 'Synthetic unrelated' } },
];
const dialogs = [];
const warnings = [];
let queries = 0;
const sandbox = {
  currentUserProfile: { job_title: '' }, currentUserRole: 'EMPLOYEE', currentUser: { id: reviewer },
  isTaskAdmin: () => false, escapeHTML: String, taskDetailText: en => en, window: {},
  showToast: (message, type) => warnings.push(type),
  db: {
    fetchPendingCrmApprovals: async () => { queries++; return steps; },
    fetchMyCrmApprovalDocuments: async () => ({ success: true, data: [] }),
  },
  document: {
    body: { appendChild: modal => dialogs.push(modal.innerHTML) },
    createElement: () => ({ setAttribute() {}, querySelector: () => ({ addEventListener() {} }) }),
  },
};
vm.runInNewContext(section('async function renderApprovals() {', '\nwindow.setApprovalsTab') +
  section('window.openAssignedCrmApprovalReview = async function', 'window.openDealWorkflowModal = async function'), sandbox);

(async () => {
  // A deal assignment does not grant access to general employee or task approvals.
  assert.match(await sandbox.renderApprovals(), /unauthorized_access/);
  assert.equal(queries, 0);
  const review = sandbox.window.openAssignedCrmApprovalReview;
  await review('own');
  assert.equal(queries, 1);
  assert.equal(dialogs.length, 1);
  assert.match(dialogs[0], /Synthetic own/);
  assert.doesNotMatch(dialogs[0], /Synthetic unrelated/);
  await review('other');
  steps = [];
  await review('own');
  assert.equal(queries, 3, 'Each open must recheck the current assignments');
  assert.equal(dialogs.length, 1, 'Foreign and revoked assignments must not open');
  assert.deepEqual(warnings, ['warning', 'warning']);
  assert.match(await sandbox.renderApprovals(), /unauthorized_access/);
  console.log('ASSIGNED_APPROVER_ENTRY=PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
