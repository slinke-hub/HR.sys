const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

test('System Administrator role aliases are recognized by app authorization helpers', () => {
    assert.match(app, /'SYSTEM ADMINISTRATOR'\]\s*\.includes\(normalizeAccessValue\(role\)\)/);
});

test('the request management page exposes a self-request action for administrators only', () => {
    assert.match(app, /\$\{isAdmin \? `[^`]*data-testid="admin-new-employee-request"[^`]*showNewRequestModal\(true\)[^`]*` : ''\}/s);
});

test('admin self-request mode does not fetch or select another employee', () => {
    assert.match(app, /window\.showNewRequestModal = async \(ownRequestOnly = false\) =>/);
    assert.match(app, /const signedInProfile = currentUserProfile\?\.id === currentUser\.id \? currentUserProfile : currentUser/);
    assert.match(app, /const users = selfOnly \? \[signedInProfile\] : await db\.fetchEmployeeDirectory\(currentUser\.id, 'company'\)/);
    assert.match(app, /if \(selfOnly\) \{\s*empSelect\.value = currentUser\.id;\s*empSelect\.disabled = true;/);
});

test('leave and generic submissions use the signed-in identity in self-request mode', () => {
    assert.match(app, /const empId = window\.requestModalSelfOnly === true\s*\? currentUser\.id\s*: document\.getElementById\('requestEmployeeId'\)\.value/);
    assert.match(app, /db\.submitLeaveRequest\(empId,/);
    assert.match(app, /db\.createRequest\(empId,/);
});

test('the self-request mode resets after a successful submission', () => {
    assert.match(app, /window\.closeRequestModal = function[\s\S]*?modal\.classList\.remove\('active'\);[\s\S]*?window\.requestModalSelfOnly = false;/);
    assert.match(app, /toast_request_submitted_successfully'\), 'success'\);\s*closeRequestModal\(\);/);
});
