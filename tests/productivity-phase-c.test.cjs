const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const migration = 'supabase/migrations/20260930106000_productivity_phase_c.sql';
const manifest = JSON.parse(read('supabase/production/productivity-abc-production-manifest.json'));
const release = read('supabase/production/apply-productivity-abc-production.ps1');
const diagnostics = read('supabase/production/productivity-abc-production-forensics.ps1');
const db = read('js/db.js');
const app = read('js/app.js');
const services = read('js/shared-services.js');
const domain = read('src/shared/domain-services.ts');
const contract = read('src/shared/productivity-phase-c-contract.ts');

const functions = ['list_project_command_center', 'list_attention_needed', 'list_upcoming_events',
  'get_project_health', 'get_project_operational_summary'];

function checkSql(sql) {
  for (const fn of functions) {
    assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\b`), `missing ${fn}`);
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon`));
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated`));
  }
  assert.match(sql, /project\.event_date/);
  assert.match(sql, /public\.task_dependency_blocked/);
  assert.match(sql, /Project command center access denied/);
  assert.match(sql, /reason_codes/);
  assert.match(sql, /CRITICAL/);
  assert.match(sql, /list_upcoming_events[\s\S]*ORDER BY \(item->>'event_date'\)::date ASC/);
  assert.equal(/budget_amount|actual_cost|project_amount|paid_amount/.test(sql), false, 'command center must not expose financial fields');
}

// A clean web checkout contains the reviewed migration and release scripts.
assert.ok(manifest.migrationFiles.includes(migration));
assert.ok(manifest.targetProjectRef && manifest.stagingProjectRef);
assert.notEqual(manifest.targetProjectRef, manifest.stagingProjectRef);
assert.ok(release.includes(migration));
assert.match(release, /\$linked -cne \$StagingRef -or \$linked -ceq \$ProductionRef/);
assert.match(release, /SUPABASE_TELEMETRY_DISABLED/);
assert.match(release, /if \(\$process\.ExitCode -ne 0\)/);
checkSql(read(migration));
for (const fn of functions) {
  assert.ok(diagnostics.includes(`phase_c.fn.${fn}`), `missing release check for ${fn}`);
  assert.ok(db.includes(`rpc('${fn}'`), `missing web client for ${fn}`);
}

// Staging tools are local to Development. Read them as text only. A partial
// bundle or explicitly supplied missing directory must fail the test.
const configuredDir = process.env.HR_SYS_PHASE_C_STAGING_DIR;
const staging = configuredDir || path.join(root, 'supabase/staging');
const files = ['productivity_phase_c.sql', 'apply-productivity-phase-c.ps1',
  'productivity-phase-c-readiness-test.ps1', 'cleanup-productivity-phase-c.ps1']
  .map(file => path.join(staging, file));
if (configuredDir || files.some(file => fs.existsSync(file))) {
  const [sql, deploy, verify, cleanup] = files.map(file => fs.readFileSync(file, 'utf8'));
  checkSql(sql);
  assert.match(deploy, /jcfyyxsuspukcmybyhjj/);
  assert.match(deploy, /bbbetcdioiaozdjkvwxu/);
  assert.match(deploy, /SUPABASE_TELEMETRY_DISABLED/);
  assert.match(deploy, /ExitCode/);
  assert.match(verify, /UseBasicParsing|db.*query/i);
  assert.match(verify, /jcfyyxsuspukcmybyhjj/);
  assert.match(verify, /bbbetcdioiaozdjkvwxu/);
  assert.match(verify, /create_project_secure/);
  assert.match(verify, /create_task_secure/);
  assert.match(verify, /get_project_operational_summary/);
  assert.match(verify, /TEST-MANAGER/);
  assert.match(verify, /cleanup_failed/);
  assert.match(verify, /remove_task_dependency/);
  assert.match(verify, /update_project_secure/);
  assert.match(verify, /event_countdown/);
  assert.match(verify, /synthetic_cleanup/);
  assert.doesNotMatch(verify, /Select-Object\s+-Reverse/);
  assert.match(cleanup, /jcfyyxsuspukcmybyhjj/);
  assert.match(cleanup, /bbbetcdioiaozdjkvwxu/);
  assert.match(cleanup, /UseBasicParsing/);
  assert.match(cleanup, /PREVIOUS PHASE C SYNTHETIC CLEANUP: PASS/);
  assert.doesNotMatch(cleanup, /auth\/v1|profiles|TEST-MANAGER|TEST-EMPLOYEE|TEST-OUTSIDER/);
  console.log('Phase C staging artifact checks passed.');
} else {
  console.log('No local Phase C staging bundle. Set HR_SYS_PHASE_C_STAGING_DIR to check it separately.');
}

assert.match(services, /projectCommandCenter/);
assert.match(domain, /projectCommandCenter/);
assert.match(contract, /ProjectHealthState/);
assert.match(app, /renderProjectCommandCenter/);
assert.match(app, /Attention needed/);
assert.match(app, /viewId === 'project-command-center'/);
console.log('PRODUCTIVITY PHASE C STATIC TESTS: PASS');
