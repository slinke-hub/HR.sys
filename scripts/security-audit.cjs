const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

function evaluate(audit) {
  if (!audit || audit.auditReportVersion !== 2 || !audit.vulnerabilities || typeof audit.vulnerabilities !== 'object') throw Error('Incomplete npm audit report');
  const findings = audit.vulnerabilities;
  for (const [name, item] of Object.entries(findings)) {
    if (!item || !['info', 'low', 'moderate', 'high', 'critical'].includes(item.severity)) throw Error(`Invalid audit finding: ${name}`);
    if (['high', 'critical'].includes(item.severity)) throw Error(`Unapproved high/critical finding: ${name}`);
  }
  return 'PASS: no high or critical vulnerabilities';
}

function main() {
  const npm = process.env.npm_execpath;
  if (!npm || !fs.existsSync(npm)) throw Error('npm executable unavailable');
  const audit = spawnSync(process.execPath, [npm, 'audit', '--json'], {cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});
  if (audit.stdout) process.stdout.write(audit.stdout);
  if (audit.stderr) process.stderr.write(audit.stderr);
  if (audit.error || ![0, 1].includes(audit.status)) throw Error('npm audit could not complete');
  console.log(evaluate(JSON.parse(audit.stdout)));
}
module.exports = {evaluate, main};
if (require.main === module) { try { main(); } catch (error) { console.error(`SECURITY_AUDIT_BLOCKED: ${error.message}`); process.exitCode = 1; } }
