const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const db = fs.readFileSync(path.join(root, 'js/db.js'), 'utf8');
const payroll = fs.readFileSync(path.join(root, 'js/payroll.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const inbox = fs.readFileSync(path.join(root, 'js/whatsapp-inbox.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const contract = fs.readFileSync(path.join(root, 'js/contract.js'), 'utf8');

assert.doesNotMatch(db, /mock-user-id-1234|mock-contract-id|Mock create(User|Contract)/);
assert.match(db, /Supabase is not initialized\. The user account was not created/);
assert.match(db, /Supabase is not initialized\. The contract was not created/);
assert.doesNotMatch(db, /base_salary: 3000|annual_leave_allowance: 30|sick_leave_allowance: 10|is_overtime_enabled: true/);
assert.match(db, /profileUnavailable: true/);
assert.doesNotMatch(db, /fallback mock data/);

assert.doesNotMatch(contract, /Demo Company|شركة تجريبية/);
assert.match(contract, /Employer details are unavailable/);
const leave = fs.readFileSync(path.join(root, 'js/leave.js'), 'utf8');
const planner = require('node:vm').runInNewContext(leave + '\nleavePlanner');
const allowance = planner.allowance(null);
const remaining = planner.remaining(allowance, {approved: 2, pending: 1});
assert.equal(allowance, null);
assert.equal(remaining, null);
assert.equal(planner.number(allowance), '—');
assert.equal(planner.number(remaining), '—');
assert.doesNotMatch(app, /annual_leave_allowance\) > 0 \? Number\(profile\.annual_leave_allowance\) : 30/);

assert.doesNotMatch(html, /whatsapp-mock-data\.js/);
assert.equal(fs.existsSync(path.join(root, 'js/whatsapp-mock-data.js')), false);
assert.match(inbox, /live WhatsApp provider|live integration/i);
assert.doesNotMatch(inbox, /waSendMessage|waAddInternalNote|WhatsAppMockData/);

const generate = payroll.slice(payroll.indexOf('window.generateAllPayslips'), payroll.indexOf('window.printPayslip'));
assert.doesNotMatch(generate, /targetSales\s*=\s*10000|otHours\s*=\s*0|saveReleasedPayslips/);
assert.match(generate, /sales targets and verified overtime calculations are not configured/);
assert.match(payroll, /fetchReleasedPayslips\(null, currentUser\.id\)/);
assert.match(payroll, /Unable to load your payslips/);
assert.match(payroll, /No active employees were returned\. No sample payroll rows were added/);

const template = app.slice(app.indexOf('async function renderTemplates'), app.indexOf('let currentBulkUploadType'));
assert.doesNotMatch(template, /John Doe|jane@acme\.com|example\.com|MQ-0001|Website Redesign/);
assert.match(template, /aoa_to_sheet\(\[cols\]\)/);
assert.match(template, /importSupported: false/);
assert.match(template, /Bulk import unavailable/);

console.log('Web mock/demo fallback checks passed.');
