// Read-only reporting. A successful workflow conclusion alone can mean all probes were skipped.
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const repo = 'slinke-hub/HR.sys';
export const start = Date.parse('2026-12-29T11:15:00Z');
export const end = Date.parse('2027-01-05T11:15:00Z');
export const firstSlot = start;
export const cadence = 6 * 3600000;
export const live = 'Verify public release and task assets';
export const browser = 'Test the web build with synthetic tasks in an isolated browser';
const iso = ms => new Date(ms).toISOString().replace('.000Z','Z');
const riyadh = ms => iso(ms + 3 * 3600000).slice(5,16).replace('T',' ');

export function coverage(attempts, now) {
  const slots = [];
  for (let from = firstSlot; from < end; from += cadence) {
    slots.push({from, until:Math.min(end,from+cadence), passed:[], issues:[]});
  }
  const supplemental = [], excluded = [], failures = [];
  for (const {id, attempt, event, job} of attempts) {
    if (!['schedule','workflow_dispatch'].includes(event)) continue;
    const steps = job?.steps ?? [];
    const probe = steps.find(s=>s.name===live);
    const test = steps.find(s=>s.name===browser);
    const time = Date.parse(probe?.started_at);
    const item = {id, attempt, time};
    if (job?.conclusion === 'skipped') continue; // Closing report only.
    if (job?.status !== 'completed') {
      excluded.push({...item, reason:'Pending or unavailable'});
      continue;
    }
    if (job.conclusion !== 'success' || [probe,test].some(s=>s && !['skipped','success'].includes(s.conclusion))) {
      failures.push(item);
    }
    if (!Number.isFinite(time) || time < start || time >= end || time > now || probe.conclusion === 'skipped') {
      excluded.push({...item, reason:'No public check inside window'});
      continue;
    }
    const testStart = Date.parse(test?.started_at);
    const passed = job.conclusion === 'success' && probe.conclusion === 'success' &&
      test?.conclusion === 'success' && testStart >= time && testStart < end && testStart <= now;
    const slot = slots[Math.floor((time-firstSlot)/cadence)];
    if (event !== 'schedule' || !slot) supplemental.push({...item,passed});
    else if (passed && attempt===1) slot.passed.push(item);
    else if (passed) supplemental.push({...item,passed});
    else slot.issues.push(item);
  }
  for (const slot of slots) {
    slot.state = slot.passed.length ? 'Covered' : now < slot.from ? 'Upcoming' :
      now < slot.until ? 'Open' : slot.issues.length ? 'Unsuccessful' : 'Gap';
  }
  const covered = slots.filter(s=>s.passed.length).length;
  const gaps = slots.filter(s=>['Gap','Unsuccessful'].includes(s.state)).length;
  const final = now >= end;
  const clean = final && covered === slots.length && !failures.length && !excluded.length &&
    !slots.some(s=>s.issues.length) && supplemental.every(s=>s.passed);
  return {slots,supplemental,excluded,failures,covered,gaps,final,clean};
}

function link({id,attempt,time}) {
  const stamp = Number.isFinite(time) ? riyadh(time) : 'run';
  return `[${stamp} #${id}.${attempt}](https://github.com/${repo}/actions/runs/${id}/attempts/${attempt})`;
}
export function report(c) {
  const lines = [
    '## Task Manager V2 monitoring — '+(c.final?'closing review':'in progress'),
    '',`**${c.covered}/${c.slots.length} intervals covered** · ${c.gaps} closed without a pass · ${c.failures.length} failed or cancelled attempts`,
    '', 'Riyadh time. Each scheduled check counts only in the interval when its public probe began. Both the public and synthetic steps must pass and start before the cutoff. Manual runs and reruns cannot fill gaps. Duplicate checks cannot replace missed intervals.',
    '', '| From | Until | Result | Successful checks | Other checks |','|---|---|---|---|---|',
    ...c.slots.map(s=>`| ${riyadh(s.from)} | ${riyadh(s.until)} | ${s.state} | ${s.passed.map(link).join(', ')} | ${s.issues.map(link).join(', ')} |`),
    '', 'Manual or pre-slot observations (extra only): '+(c.supplemental.map(s=>link(s)+(s.passed?' passed':' incomplete')).join(', ')||'none'),
    '', 'Excluded: '+(c.excluded.map(s=>link(s)+' '+s.reason).join(', ')||'none'),
    '', 'Public assets and synthetic tasks only. Review gaps and employee feedback before deciding on V1. This report never changes task access or switches versions.'
  ];
  return lines.join('\n')+'\n';
}

function gh(...args) {
  return JSON.parse(execFileSync('gh', args, {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']}));
}

export function loadAttempts(read=gh) {
  const runs=read('run','list','--repo',repo,'--workflow','task-v2-monitor.yml','--branch','main',
    '--created',iso(start)+'..'+iso(end-1000),'--limit','200','--json','databaseId,attempt,event,headSha');
  if (runs.length>=200) throw Error('Monitoring history truncated');
  const attempts=[];
  const seen=new Set();
  for (const {databaseId:id,attempt:count,event,headSha} of runs) {
    if(!Number.isSafeInteger(id)||seen.has(id))throw Error('Invalid or duplicate run');
    seen.add(id);
    if (!['workflow_dispatch','schedule'].includes(event)) continue;
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(count) || count<1) throw Error('Invalid run metadata');
    for (let attempt=1;attempt<=count;attempt++) {
      const jobs=read('api',`repos/${repo}/actions/runs/${id}/attempts/${attempt}/jobs`).jobs;
      const matches=jobs.filter(j=>j.name==='monitor');
      if(matches.length!==1)throw Error('Missing or ambiguous monitoring job');
      const [job]=matches;
      attempts.push({id,attempt,event,job,headSha});
    }
  }
  return attempts;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const result=coverage(loadAttempts(),Date.now());
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,report(result));
    if (result.final && !result.clean) {
      console.error('::error::Monitoring coverage needs review. See the interval table for gaps or unsuccessful attempts.');
      process.exitCode=1;
    } else if (result.gaps || result.failures.length || result.excluded.length) {
      console.log('::warning::Review monitoring coverage in the interval table.');
    }
  } catch {
    console.error('::error::Could not verify monitor history. Coverage is unknown.');
    process.exitCode=1;
  }
}
