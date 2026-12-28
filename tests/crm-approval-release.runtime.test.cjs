'use strict';
// PostgreSQL 17.6 runtime regression. Schema inputs must be reviewed,
// data-free catalog exports; this test never connects to hosted databases.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),assert=require('node:assert/strict');
const rt=require('./helpers/postgres-docker-runtime.cjs');
const root=path.resolve(__dirname,'..'), fixtures=path.join(__dirname,'fixtures','crm-approval-release');
const source=fs.readFileSync(path.join(__dirname,'crm-production-release-four-migrations.runtime.test.cjs'),'utf8');
const match=source.match(/const bootstrap = String\.raw`([\s\S]*?)`;\r?\n/);assert(match,'Bootstrap missing');
const envs=[['production',process.env.HRSYS_PRODUCTION_SCHEMA_FILE,null],['staging',process.env.HRSYS_STAGING_PUBLIC_SCHEMA_FILE,process.env.HRSYS_STAGING_PRIVATE_SCHEMA_FILE]];
function validate(file){assert(file&&fs.existsSync(file),'Reviewed schema fixture is required');const text=fs.readFileSync(file,'utf8');assert.doesNotMatch(text,/^\s*COPY\s+.+\s+FROM\s+stdin;/m,'Fixture contains table rows');assert.doesNotMatch(text,/^-- Data for /m,'Fixture contains data sections');}
// Default to replaying M6 and M7. The later, separately reviewed snapshot
// already includes both non-repeatable migrations. Verify it before use.
function stagingState() {
  const state = process.env.HRSYS_STAGING_SCHEMA_STATE ?? 'pre-m6';
  assert.ok(['pre-m6', 'post-m7'].includes(state), 'Unknown staging schema state');
  if (state === 'post-m7') {
    const [, publicFile, privateFile] = envs[1];
    validate(publicFile);
    validate(privateFile);
  }
  return state;
}

function verifiedSnapshot(file, expected, tmp, files) {
  const sql = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const hash = require('node:crypto').createHash('sha256').update(sql).digest('hex');
  assert.equal(hash, expected, 'Unrecognized post-M7 schema fixture');
  const out = path.join(tmp, expected + '.sql');
  files.push(out);
  fs.writeFileSync(out, sql, {mode: 0o600});
  return out;
}

const baseline = [
  '20261111100000_crm_workflow_kind_constraint_compatibility.sql',
  '20261112100000_crm_production_release_foundation.sql',
  '20261112110000_mq20_production_release_execution.sql',
  '20261112120000_crm_production_security_compatibility.sql',
  '20261113100000_crm_production_authorized_read_policy_hardening.sql'
];
const approvals = [
  '20261115120000_qualification_transition_compatibility.sql',
  '20261115130000_crm_approval_security_compatibility.sql'
];

async function main() {
  const state = stagingState();
  for (const [env, file, privateFile] of envs) {
    if (!file || (env === 'staging' && !privateFile)) {
      console.log(`SKIP ${env}: reviewed data-free schema fixture not supplied`);
      continue;
    }
    validate(file);
    if (privateFile) validate(privateFile);
    const upgraded = env === 'staging' && state === 'post-m7';
    for (const scenario of ['terminal', 'nonterminal', 'task-manager', 'core']) {
      let n;
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hrsys-migration-'));
      const files = [];
      try {
        n = (await rt.start('hrsys-approval-release')).name;
        const run = (...args) => rt.run('psql', ['-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1',...args], n);
        const fixture = name => run('-f', path.join(fixtures, name));
        function migrate(name) {
          const out = path.join(tmp, name);
          const blob = cp.execFileSync('git', ['show', ':supabase/migrations/' + name], {cwd: root});
          // Use the exact staged blob unless explicitly checking CRLF portability.
          const bytes = process.env.HRSYS_TEST_CRLF === '1' ? blob.toString('utf8').replace(/\r?\n/g, '\r\n') : blob;
          fs.writeFileSync(out, bytes);
          files.push(out);
          run('-f', out);
        }
        run('-c', match[1]);
        if (upgraded) {
          run('-f', verifiedSnapshot(file, '7cd545eb6d947f3b4be6f0d70eca2d04ed9d458dff468e64a2e35c2b1fb14491', tmp, files));
          run('-f', verifiedSnapshot(privateFile, '98f88cb064f532ee1afb48744e1fb22c959be22804ea418fb67f3fe2896e6979', tmp, files));
        } else {
          run('-f', file);
          if (privateFile) run('-f', privateFile);
        }
        if (env === 'production') baseline.forEach(migrate);
        fixture('storage-policy.sql');
        if (upgraded) fixture('staging-post-m7.sql');
        else approvals.forEach(migrate);
        if (env === 'production' && scenario === 'terminal') {
          await require('./helpers/crm-migration-ledger.cjs')(rt, n, [...baseline, ...approvals].map(name => name.split('_')[0]));
        }
        if (scenario === 'task-manager') fixture('task-manager-authenticated.sql');
        else if (scenario === 'core') {
          fixture('crm-mq20-core.sql');
          await require('./helpers/crm-approval-concurrency.cjs')(rt, n);
        } else {
          fixture('design-workflow.sql');
          fixture('design-' + scenario + '.sql');
        }
        console.log(`${env} ${upgraded ? 'post-M7 snapshot' : 'migration replay'} ${scenario}=PASS`);
      } finally {
        rt.stop(n);
        for (const file of files) fs.rmSync(file, {force: true});
        fs.rmdirSync(tmp);
      }
    }
  }
}

main().catch(error => {
  const message = String(error.message).match(/ERROR:[^\r\n]*|Unknown staging schema state|Unrecognized post-M7 schema fixture|Reviewed schema fixture is required/);
  console.error('CRM_APPROVAL_RUNTIME=FAIL ' + (message?.[0] || 'local fixture or container error'));
  process.exitCode = 1;
});
