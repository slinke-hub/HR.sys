// Build the real web shell under a private, temporary root. Never serve a
// previous production output or write into the mobile build directory.
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildCrmWeb } from './build-crm-web.mjs';

const root = resolve(import.meta.dirname, '..');
const key = process.env.HR_SYS_STAGING_ANON_KEY || process.env.MUQAM_SUPABASE_ANON_KEY;
if (!key) throw new Error('The staging public client configuration is missing.');
const port = Number(process.env.HR_SYS_PORT || 4398);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid preview port');
const scratch = resolve(root, 'node_modules');
await mkdir(scratch, {recursive:true});
const tmp = await mkdtemp(resolve(scratch, '.hrsys-phase1-artifacts-crm-'));
const target = resolve(tmp,'site');
const cleanup = () => rm(tmp,{recursive:true,force:true});
Object.assign(process.env, {
  HR_SYS_PORT: String(port), HR_SYS_RUNTIME:'staging', HR_SYS_CRM_PREVIEW:'1',
  HR_SYS_BUILD_OUTPUT: target, VERCEL_STAGING_ANON_KEY:key, HR_SYS_STAGING_ANON_KEY:key
});
try {
  await import('./build-preview.mjs');
  await buildCrmWeb(target);
  for (const file of ['index.html','runtime-config.js','js/db.js']) {
    const text = await readFile(resolve(target,file),'utf8');
    if (text.includes('bbbetcdioiaozdjkvwxu') || !text.includes('jcfyyxsuspukcmybyhjj')) {
      throw new Error('Unexpected CRM preview environment');
    }
  }
  const {server} = await import('./serve-local.mjs');
  const stop = () => { server.close(); server.closeAllConnections(); };
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  const timer = setTimeout(stop, 30*60*1000);
  timer.unref();
  await new Promise((done,fail)=>{server.once('close',done);server.once('error',fail);});
} finally {
  await cleanup();
}
