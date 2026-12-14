import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = file => readFileSync(resolve(root, file),'utf8');
const run = (name, env={}) => execFileSync(process.execPath, ['scripts/' + name + '.mjs'], {
  cwd:root, env:{...process.env, ...env}, stdio:'inherit'
});
const sample = Buffer.from(JSON.stringify({ref:'jcfyyxsuspukcmybyhjj',role:'anon'})).toString('base64url');
for (const environment of ['preview','production']) {
  run('build-vercel',{VERCEL_ENV:environment,VERCEL_TARGET_ENV:environment,VERCEL_STAGING_ANON_KEY:'test.'+sample+'.test'});
  const html = read('www-vercel/index.html');
  const rev = html.match(/css\/crm-v2\.css\?v=([a-f0-9]{12})/)?.[1];
  assert.ok(rev);
  for (const script of ['app','crm-dashboard.bundle']) assert.ok(html.includes('js/'+script+'.js?v='+rev));
  assert.ok(html.indexOf('js/crm-dashboard.bundle.js')<html.indexOf('js/app.js'));
  assert.ok(read('www-vercel/sw.js').includes('crm-'+rev));
  assert.ok(read('www-vercel/js/crm-dashboard.bundle.js').includes('CRM V2'));
  assert.ok(read('www-vercel/css/crm-v2.css').includes('.v2-lane'));
  assert.ok(!read('www-vercel/runtime-config.js').includes(environment==='production' ? 'jcfyyxsuspukcmybyhjj' : 'bbbetcdioiaozdjkvwxu'));
}
run('build-mobile');
for (const file of ['index.html','sw.js','js/crm-dashboard.bundle.js','css/crm-tailwind.css']) {
  assert.equal(read('www/'+file),read(file),file);
}
assert.equal(existsSync(resolve(root,'www/css/crm-v2.css')),false);
assert.ok(!read('www/js/crm-dashboard.bundle.js').includes('CRM V2'));
console.log('PASS web-only V2 loading, cache revision, environment isolation, mobile CRM bundle unchanged');
