// Read-only reporting. A successful workflow conclusion alone can mean all probes were skipped.
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const repo = 'slinke-hub/HR.sys';
export const trial = Date.parse('2026-12-31T06:00:00Z');
export const start = Date.parse('2027-01-01T00:00:00Z');
export const end = Date.parse('2027-01-08T00:00:00Z');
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
  for (const {id, jobId, attempt, event, job} of attempts) {
    if (!['schedule','workflow_dispatch','timer'].includes(event)) continue;
    const steps = job?.steps ?? [];
    const probe = steps.find(s=>s.name===live);
    const test = steps.find(s=>s.name===browser);
    const time = Date.parse(probe?.started_at);
    const item = {id, jobId, attempt, time};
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
    if (!['schedule','timer'].includes(event) || !slot) supplemental.push({...item,passed});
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

function link({id,jobId,attempt,time}) {
  const stamp = Number.isFinite(time) ? riyadh(time) : 'run';
  if(jobId)return `[${stamp} timer #${jobId}](https://github.com/${repo}/actions/runs/${id}/job/${jobId})`;
  return `[${stamp} #${id}.${attempt}](https://github.com/${repo}/actions/runs/${id}/attempts/${attempt})`;
}
export function report(c) {
  const lines = [
    '## Task Manager V2 monitoring — '+(c.final?'closing review':'in progress'),
    '',`**${c.covered}/${c.slots.length} intervals covered** · ${c.gaps} closed without a pass · ${c.failures.length} failed or cancelled attempts`,
    '', 'Riyadh time. Each scheduled or timed check counts only in the interval when its public probe began. Both the public and synthetic steps must pass and start before the cutoff. Manual runs and reruns cannot fill gaps. Duplicate checks cannot replace missed intervals.',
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

// Only the first, main-merge-triggered run of the dedicated read-only clock qualifies.
// A run may span the week. Attribute its jobs by observed probe times, never run creation.
export function timerAttempts(sha,read=gh) {
  if(!/^[a-f0-9]{40}$/.test(sha)) throw Error('Missing clock revision');
  const api=path=>read('api','repos/'+repo+'/actions/'+path);
  const history=api('workflows/task-v2-timers.yml/runs?event=push&branch=main&head_sha='+sha+'&per_page=2');
  if(history.total_count===0 && history.workflow_runs?.length===0)return [];
  const r=history.workflow_runs?.[0];
  const created=Date.parse(r?.created_at);
  if(history.total_count!==1 || history.workflow_runs.length!==1 || !Number.isSafeInteger(r?.id) ||
    r.head_branch!=='main'||r.event!=='push'||r.head_sha!==sha||r.run_attempt!==1 ||
    r.path!=='.github/workflows/task-v2-timers.yml'||!(created>=trial && created<start))throw Error('Unexpected clock run');
  const batch=api('runs/'+r.id+'/attempts/1/jobs?per_page=100');
  if(batch.jobs?.length!==batch.total_count || batch.total_count>49)throw Error('Incomplete clock history');
  const byName=new Map(batch.jobs.map(j=>[j.name,j]));
  if(byName.size!==batch.jobs.length || new Set(batch.jobs.map(j=>j.id)).size!==batch.jobs.length)throw Error('Duplicate timer');
  const attempts=[];
  for(const job of batch.jobs) {
    const n=Number(job.name.slice(4));
    if(!/^tick[0-9]{2}$/.test(job.name)||n<1||n>49||!Number.isSafeInteger(job.id)||
       job.run_id!==r.id||job.head_sha!==sha||(job.run_attempt!=null && job.run_attempt!==1))throw Error('Unexpected timer job');
    const probe=job.steps?.find(s=>s.name===live);
    if(!probe && job.status!=='completed')continue;
    const time=Date.parse(probe?.started_at);
    const previous=byName.get('tick'+String(n-1).padStart(2,'0'));
    const anchor=n===1?created:Date.parse(previous?.completed_at);
    const waitMinutes=n===1?1:n===2?11:230;
    // The final wake-up can fall outside the window. It has no probes.
    const opened=Date.parse(job.steps?.find(s=>s.name==='Check timer window')?.started_at);
    if(job.conclusion==='skipped' && !probe)continue;
    if(opened>=end && probe?.conclusion==='skipped' && job.conclusion==='success')continue;
    if(job.status!=='completed' && !Number.isFinite(time))continue;
    if(!(time>=anchor+waitMinutes*60000-5000) || job.steps?.find(s=>s.name==='Check timer window')?.conclusion!=='success')
      throw Error('Timer delay or observation missing');
    attempts.push({id:r.id,jobId:job.id,attempt:1,event:'timer',headSha:sha,job,created,time});
  }
  return attempts;
}

export function automaticTrial(sha,now,read=gh) {
  return trialEvidence(sha,now,read,timerAttempts(sha,read));
}

export function weekAttempts(sha,read=gh) {
  return [...loadAttempts(read), ...timerAttempts(sha,read).filter(a=>a.time>=start && a.time<end)];
}

// A completed monitor job is independent of the report job that follows it.
// Use the repaired main revision only. Manual runs and reruns never qualify.
export function trialEvidence(sha,now,read=gh,timed=[]) {
  if(!/^[a-f0-9]{40}$/.test(sha)) throw Error('Missing trial revision');
  const runs=read('run','list','--repo',repo,'--workflow','task-v2-monitor.yml','--branch','main',
    '--created',iso(trial)+'..'+iso(start-1000),'--limit','100','--json','databaseId,attempt,event,headSha,createdAt');
  if(runs.length>=100)throw Error('Trial history truncated');
  const passes=[], candidates=[], ids=new Set();
  for(const row of timed) {
    const {job,time,jobId,id}=row;
    const finished=Date.parse(job.completed_at);
    const [probe,test]=[live,browser].map(name=>job.steps?.find(s=>s.name===name));
    const testTime=Date.parse(test?.started_at);
    if(row.headSha===sha && row.event==='timer' && row.attempt===1 && job.status==='completed' &&
      job.conclusion==='success' && probe?.conclusion==='success' && test?.conclusion==='success' &&
      time===Date.parse(probe.started_at) && time>=trial && testTime>=time && finished>=testTime &&
      finished<start && finished<=now)candidates.push({id,jobId,attempt:1,time});
  }
  for(const r of runs.filter(r=>r.event==='schedule' && r.headSha===sha).sort((a,b)=>a.databaseId-b.databaseId)){
    const id=r.databaseId, created=Date.parse(r.createdAt);
    if(!Number.isSafeInteger(id)||ids.has(id))throw Error('Invalid trial run');
    ids.add(id);
    if(!(created>=trial && created<start))throw Error('Unexpected trial time');
    const jobs=read('api',`repos/${repo}/actions/runs/${id}/attempts/1/jobs`).jobs.filter(j=>j.name==='monitor');
    if(jobs.length!==1 || jobs[0].status!=='completed')continue;
    const job=jobs[0], finished=Date.parse(job.completed_at);
    const steps=[live,browser].map(name=>job.steps?.find(s=>s.name===name));
    if(job.conclusion!=='success'||steps.some(s=>s?.conclusion!=='success'))continue;
    const [time,test]=steps.map(s=>Date.parse(s.started_at));
    if(!(time>=created && test>=time && finished>=test && finished<start && finished<=now))continue;
    candidates.push({id,attempt:1,time});
    if(candidates.filter(a=>!a.jobId).some(a=>time-a.time>=600000))break;
  }
  for(const pass of candidates.sort((a,b)=>a.time-b.time)){
    const {time}=pass;
    // Two separate observations. A burst of delayed jobs is not proof of cadence.
    if(passes.length && time-passes[0].time<10*60000)continue;
    passes.push(pass);
    if(passes.length===2)break;
  }
  return passes;
}

export function trialReport(passes,now){
  const verdict=passes.length===2 ? (now<start?'Verified. The week starts on January 1 at 03:00 Riyadh time.':'Verified before the start.') :
    now<start?'Waiting for scheduled checks. The seven-day clock has not started.':'HOLD. The week did not start. Keep V1 available.';
  return '**Scheduled trial '+passes.length+'/2** · '+verdict+'\n\nTarget web release · `bc2da8e4b4cdc7600dc702fe` (Discussion quotation and shared task links)\n\n'+passes.map(link).join(' · ')+'\n';
}

export function loadAttempts(read=gh) {
  const runs=read('run','list','--repo',repo,'--workflow','task-v2-monitor.yml','--branch','main',
    '--created',iso(start)+'..'+iso(end-1000),'--limit','500','--json','databaseId,attempt,event,headSha');
  if (runs.length>=500) throw Error('Monitoring history truncated');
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
    const now=Date.now(), env=process.env;
    const timer=process.argv[2]==='timer';
    const gate=timer||process.argv[2]==='gate';
    const note=text=>appendFileSync(env.GITHUB_STEP_SUMMARY,text+'\n\n');
    if(gate){
      const trigger=env.TRIGGER;
      if(env.GITHUB_REF!=='refs/heads/main' || now<trial || now>=end ||
        !((timer && env.GITHUB_EVENT_NAME==='push' && env.GITHUB_RUN_ATTEMPT==='1' &&
          env.GITHUB_WORKFLOW_REF===repo+'/.github/workflows/task-v2-timers.yml@refs/heads/main') ||
          (!timer && env.GITHUB_EVENT_NAME==='workflow_dispatch') || (env.GITHUB_EVENT_NAME==='schedule' &&
          ['17 * 31 12 *','47 * 31 12 *','17 * 1-7 1 *','47 * 1-7 1 *'].includes(trigger))))throw Error('Outside trial or monitoring scope');
      note((now<start?'**Verification only**':'**Monitoring**')+' · gate checked '+iso(now)+' · '+trigger+' · attempt '+env.GITHUB_RUN_ATTEMPT);
      if(now<start)process.exit(0);
    }
    const passes=automaticTrial(env.GITHUB_SHA,now);
    note(trialReport(passes,now));
    if(now<start)process.exit(0);
    if(passes.length!==2)throw Error('Missing scheduled verification');
    if(gate)process.exit(0);
    const result=coverage(weekAttempts(env.GITHUB_SHA),Date.now());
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
