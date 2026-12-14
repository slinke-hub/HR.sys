import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = file => readFileSync(resolve(root, file),'utf8');
const run = (name, env={}) => execFileSync(process.execPath, ['scripts/' + name + '.mjs'], {
  cwd:root, env:{...process.env, ...env}, stdio:'inherit'
});
const sample = Buffer.from(JSON.stringify({ref:'jcfyyxsuspukcmybyhjj',role:'anon'})).toString('base64url');
function inventory(folder) {
  const base = resolve(root,folder);
  if (!existsSync(base)) return [];
  return readdirSync(base,{recursive:true}).sort().flatMap(name=>{
    const path = resolve(base,name);
    const stat = statSync(path);
    return stat.isFile() ? [[name,stat.mtimeMs,createHash('sha256').update(readFileSync(path)).digest('hex')]] : [];
  });
}
const mobile = inventory('www');
const production = inventory('www-production');
let revision;
for (const environment of ['preview','production']) {
  run('build-vercel',{VERCEL_ENV:environment,VERCEL_TARGET_ENV:environment,VERCEL_STAGING_ANON_KEY:'test.'+sample+'.test'});
  const html = read('www-vercel/index.html');
  const rev = html.match(/css\/crm-v2\.css\?v=([a-f0-9]{12})/)?.[1];
  assert.ok(rev);
  revision ??= rev;
  assert.equal(rev,revision,'The same web sources must produce the same revision across environments');
  for (const script of ['app','crm-dashboard.bundle']) assert.ok(html.includes('js/'+script+'.js?v='+rev));
  assert.ok(html.indexOf('js/crm-dashboard.bundle.js')<html.indexOf('js/app.js'));
  assert.ok(read('www-vercel/sw.js').includes('crm-'+rev));
  assert.ok(read('www-vercel/js/crm-dashboard.bundle.js').includes('CRM V2'));
  for (const label of ['Sales insights','Follow-ups','تحليل المبيعات']) {
    const bundle=read('www-vercel/js/crm-dashboard.bundle.js');
    const escaped=label.replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
    assert.ok(bundle.includes(label)||bundle.toLowerCase().includes(escaped.toLowerCase()),'Missing web view '+label);
  }
  for (const path of ['index.html','js/db.js','runtime-config.js']) {
    assert.ok(!read('www-vercel/'+path).includes(environment==='production' ? 'jcfyyxsuspukcmybyhjj' : 'bbbetcdioiaozdjkvwxu'),path);
  }
  assert.ok(read('www-vercel/css/crm-v2.css').includes('.v2-lane'));
  assert.deepEqual(inventory('www'),mobile,'Web build modified the Capacitor directory');
  assert.deepEqual(inventory('www-production'),production,'Web build modified the standalone production directory');
}
const scratch = mkdtempSync(resolve(root,'node_modules','.hrsys-phase1-artifacts-mobile-'));
try {
  const target = resolve(scratch,'site');
  run('build-mobile',{HR_SYS_BUILD_OUTPUT:target});
  for (const file of ['index.html','sw.js','js/app.js','js/db.js','js/crm-dashboard.bundle.js','css/crm-tailwind.css']) {
    assert.equal(read(resolve(target,file)),read(file),file);
  }
  assert.equal(existsSync(resolve(target,'css/crm-v2.css')),false);
  assert.ok(!read(resolve(target,'js/crm-dashboard.bundle.js')).includes('CRM V2'));
} finally {
  rmSync(scratch, {recursive:true,force:true});
}
console.log('PASS web-only V2 loading, cache revision',revision,'environment isolation, mobile output untouched',mobile.length,'files');
