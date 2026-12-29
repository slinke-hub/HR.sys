// Build both policies in isolation. Do not replace the deployment or native output.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {buildTaskWorkspace} from '../scripts/build-task-workspace.mjs';
import {buildWebRelease} from '../scripts/build-web-release.mjs';

const root = resolve(import.meta.dirname, '..');
const scratch = await mkdtemp(resolve(root,'node_modules','.hrsys-phase1-artifacts-retirement-'));
const sample = Buffer.from(JSON.stringify({ref:'jcfyyxsuspukcmybyhjj',role:'anon'})).toString('base64url');
async function prepare(mode) {
  const site = resolve(scratch,mode);
  const retired = mode === 'retired';
  execFileSync(process.execPath,['scripts/build-preview.mjs'],{
    cwd:root, windowsHide:true,
    env:{...process.env,HR_SYS_BUILD_OUTPUT:site,VERCEL_STAGING_ANON_KEY:'test.'+sample+'.test'}
  });
  if (retired) await buildTaskWorkspace(site,{retireV1:true});
  else await buildTaskWorkspace(site);
  await buildWebRelease(site);
  const read = file => readFile(resolve(site,file),'utf8');
  for (const file of ['js/app.js','tm2/workspace.js','tm2/embedded.mjs']) {
    const code = await read(file);
    assert.equal(code.includes('workspace=1'),!retired,file+' has the wrong fallback policy');
    execFileSync(process.execPath,['--check',resolve(site,file)],{windowsHide:true});
  }
  const release=JSON.parse(await read('release.json')).release;
  assert.ok((await read('sw.js')).includes(release));
  assert.ok((await read('index.html')).includes(release));
  return {site,release};
}
try {
  const before = await prepare('before');
  const candidate = await prepare('retired');
  const rollback = await prepare('rollback');
  assert.notEqual(before.release,candidate.release);
  assert.equal(before.release,rollback.release,'Rollback must restore the identical web release');
  console.log('PASS candidate changes the web release and rollback restores the original fingerprint');
  for (const {site} of [candidate,rollback]) {
    console.log('Checking '+(site===candidate.site?'retirement':'rollback'));
    for (const suite of ['task-workspace-parity','task-simple']) {
      execFileSync(process.execPath,['tests/'+suite+'.browser.cjs','--rehearsal',site],{
        cwd:root,windowsHide:true,stdio:'inherit'
      });
    }
  }
} finally {
  await rm(scratch,{recursive:true,force:true});
}
