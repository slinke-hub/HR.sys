const assert = require('node:assert/strict');
const {evaluate} = require('../scripts/security-audit.cjs');

const report = vulnerabilities => ({auditReportVersion: 2, vulnerabilities});

assert.match(evaluate(report({})), /PASS/);
assert.match(evaluate(report({example: {severity: 'moderate'}})), /PASS/);
for (const severity of ['high', 'critical']) {
  assert.throws(() => evaluate(report({example: {severity}})), /Unapproved high\/critical finding/);
}
assert.throws(() => evaluate(null), /Incomplete npm audit report/);
assert.throws(() => evaluate(report({example: {severity: 'unknown'}})), /Invalid audit finding/);

console.log('SECURITY_AUDIT_FAIL_CLOSED_TESTS=PASS');
