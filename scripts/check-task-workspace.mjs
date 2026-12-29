// Public assets only. Never sign in or send this probe's responses to the log.
import { createHash } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

async function get(path, label) {
  const response = await fetch('https://sys.muqam.net' + path, {
    redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw Error(label + ' HTTP ' + response.status);
  return response.text();
}

async function check() {
  const {release} = JSON.parse(await get('/release.json', 'Release marker'));
  if (!/^[a-f0-9]{24}$/.test(release)) throw Error('Invalid release marker');
  let script;
  for (const suffix of ['', '&workspace=2', '&workspace=1']) {
    const html = await get('/?view=tasks' + suffix, 'Tasks page');
    const src = html.match(/src="(js\/app\.js\?v=[a-f0-9]+&amp;asset=[a-f0-9]{16})"/)?.[1];
    if (!src || (script && src !== script) || !html.includes('name="hr-release" content="' + release + '"'))
      throw Error('Tasks entry points do not match the current web release');
    script = src;
  }
  const app = await get('/' + script.replace('&amp;', '&'), 'Application script');
  const embedded = app.match(/\/tm2\/embedded\.mjs\?asset=[a-f0-9]{16}/)?.[0];
  if (!embedded || !app.includes('hrTaskWorkspace') || app.includes('workspace=1'))
    throw Error('Task workspace missing or V1 fallback still active');
  const module = await get(embedded, 'Task workspace');
  for (const [url, source] of [[script, app], [embedded, module]]) {
    if (!url.endsWith(createHash('sha256').update(source).digest('hex').slice(0,16)))
      throw Error('Published JavaScript differs from its release fingerprint');
  }
  if (!module.includes('mountTaskWorkspace') || module.includes('workspace=1')) throw Error('Unexpected task module');
  return release;
}

for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    const release = await check();
    const message = 'Public task routes and both JavaScript fingerprints verified for release ' + release;
    console.log(message);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, message + '\n\n');
    break;
  } catch (error) {
    // Do not print response bodies, parsing errors, URLs or headers.
    console.error('Public check attempt', attempt, error.constructor === Error ? error.message : 'Network or response error');
    if (attempt === 3) process.exitCode = 1;
    else await delay(5000 * attempt);
  }
}
