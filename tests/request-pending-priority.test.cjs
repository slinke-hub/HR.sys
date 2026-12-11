const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
const normalizeSource = app.match(/function normalizeEmployeeRequestStatus\(value\) \{[\s\S]*?\n\}/)?.[0];
const prioritySource = app.match(/function compareEmployeeRequestStatusPriority\(leftStatus, rightStatus\) \{[\s\S]*?\n\}/)?.[0];

test('pending requests sort ahead of every responded status', () => {
    assert.ok(normalizeSource, 'request status normalization helper exists');
    assert.ok(prioritySource, 'request priority comparator exists');

    const context = {};
    vm.runInNewContext(`${normalizeSource}\n${prioritySource}\nglobalThis.compare = compareEmployeeRequestStatusPriority;`, context);

    assert.equal(context.compare('PENDING', 'APPROVED'), -1);
    assert.equal(context.compare('PENDING', 'REJECTED'), -1);
    assert.equal(context.compare('APPROVED', 'PENDING'), 1);
    assert.equal(context.compare('PENDING', 'PENDING'), 0);
    assert.equal(context.compare('REJECTED', 'APPROVED'), 0);
});

test('initial request list applies pending priority before approval-date ordering', () => {
    const sortStart = app.indexOf('allRequests.sort((a, b) => {');
    const priorityIndex = app.indexOf('compareEmployeeRequestStatusPriority(a.status, b.status);', sortStart);
    const approvalDateIndex = app.indexOf('getRequestFinalApproval(a.workflow, a.status, profileRecords).sortDate;', sortStart);

    assert.notEqual(sortStart, -1);
    assert.ok(priorityIndex > sortStart);
    assert.ok(approvalDateIndex > priorityIndex);
});

test('request filters retain pending-first ordering before approval-date sorting', () => {
    const filterStart = app.indexOf('window.filterRequests = function () {');
    const priorityIndex = app.indexOf('compareEmployeeRequestStatusPriority(a.dataset.status, b.dataset.status);', filterStart);
    const approvalDateIndex = app.indexOf("const left = a.dataset.approvalDate || '';", filterStart);

    assert.notEqual(filterStart, -1);
    assert.ok(priorityIndex > filterStart);
    assert.ok(approvalDateIndex > priorityIndex);
});
