import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {live,browser,start,end,firstSlot,cadence,coverage,report,loadAttempts,trial,trialEvidence,trialReport} from '../scripts/task-monitor-coverage.mjs';

function check(id,ms,event='schedule') {
  const step=(name,t)=>({name,started_at:new Date(t).toISOString(),conclusion:'success'});
  return {id,attempt:1,event,job:{name:'monitor',status:'completed',conclusion:'success',
    steps:[step(live,ms),step(browser,ms+1000)]}};
}
const all=()=>Array.from({length:28},(_,i)=>check(i+1,firstSlot+i*cadence));

test('each new interval needs a distinct scheduled observation',()=>{
  const checks=all();
  assert.equal(coverage(checks,end).clean,true);
  checks[1]=check(29,firstSlot+1800000);
  const result=coverage(checks,end);
  assert.equal(result.covered,27);
  assert.equal(result.gaps,1);
  assert.equal(result.clean,false);
  assert.equal(result.slots[1].state,'Gap');
});

test('delayed scheduled runs count when observed and manual checks stay separate',()=>{
  const result=coverage([
    check(1,start+50000),
    check(2,start+cadence*2+3600000),
    check(3,firstSlot+cadence,'workflow_dispatch'),
    check(4,start,'workflow_dispatch'),
    check(5,firstSlot+cadence,'push')
  ], start+cadence*3-2000);
  assert.equal(result.covered,2);
  assert.equal(result.gaps,1);
  assert.equal(result.supplemental.length,2);
  assert.deepEqual(result.slots.slice(0,4).map(s=>s.state),['Covered','Gap','Covered','Upcoming']);
  assert.match(report(result),/01-01 09:00 \| 01-01 15:00 \| Gap/);
});

test('an open interval is not a failure and a backup can cover it only once',()=>{
  const result=coverage([],firstSlot);
  assert.equal(result.gaps,0);
  assert.equal(result.slots[0].state,'Open');
  assert.equal(coverage([check(1,firstSlot),check(2,firstSlot+300000)],firstSlot+cadence).covered,1);
  assert.equal(coverage(all(),end-1).clean,false);
});

test('skipped, missing, unfinished and late steps cannot count as successes',()=>{
  const rows=all();
  rows[0].job.steps[0].conclusion='skipped';
  rows[1].job.steps.pop();
  rows[2].job.status='in_progress';
  rows[3].job=undefined;
  rows[4].job.steps[1].conclusion='skipped';
  rows[5].job.conclusion='cancelled';
  rows[26]=check(27,end-500);
  rows[27]=check(28,end);
  const result=coverage(rows,end+60000);
  assert.equal(result.covered,20);
  assert.equal(result.gaps,8);
  assert.equal(result.failures.length,1);
  assert.equal(result.clean,false);
  assert.equal(coverage([...all(),{...check(29,end),job:{conclusion:'skipped'}}],end).clean,true);
});

test('read each attempt and preserve a failed first attempt even after recovery',()=>{
  const calls=[];
  const attempts=loadAttempts((...args)=>{
    calls.push(args);
    if(args[0]==='run')return [{databaseId:42,attempt:2,event:'schedule'}];
    const {job}=check(42,firstSlot+10000);
    if(args[1].endsWith('/1/jobs'))job.conclusion='failure';
    return {jobs:[{name:'review'},job]};
  });
  assert.equal(calls.length,3);
  assert.equal(attempts.length,2);
  const result=coverage([...attempts,...all().slice(1)],end);
  assert.equal(result.covered,27);
  assert.equal(result.failures.length,1);
  assert.equal(result.clean,false);
  assert.match(report(result),/42\.1/);
  assert.match(report(result),/42\.2/);
  assert.throws(()=>loadAttempts(()=>Array(500)),/truncated/);
  assert.ok(calls[0].includes('2027-01-01T00:00:00Z..2027-01-07T23:59:59Z'));
  const one={databaseId:7,attempt:1,event:'schedule'};
  assert.throws(()=>loadAttempts(cmd=>cmd==='run'?[one]:{jobs:[]}),/ambiguous/);
  assert.throws(()=>loadAttempts(cmd=>cmd==='run'?[one,one]:{jobs:[check(1,start).job]}),/duplicate/);
});

test('the same schedule verifies first and offers twelve starts per interval through year rollover',()=>{
  const yml=readFileSync(new URL('../.github/workflows/task-v2-monitor.yml',import.meta.url),'utf8');
  for(const name of [live,browser])assert.ok(yml.includes('- name: '+name));
  assert.ok(yml.indexOf('node scripts/task-monitor-coverage.mjs gate')>0);
  assert.ok(yml.indexOf('node scripts/task-monitor-coverage.mjs gate')<yml.indexOf('- name: '+live));
  const times=[];
  for(const [,expr] of yml.matchAll(/- cron: '([^']+)'/g)){
    const [minutes,hours,days,month,dow]=expr.split(' ');
    assert.ok(['17','47'].includes(minutes));
    assert.equal(hours,'*');
    assert.equal(dow,'*');
    const [first,last=first]=days.split('-').map(Number);
    for(let day=first;day<=last;day++)for(let hour=0;hour<24;hour++)for(const minute of minutes.split(',')){
      times.push(Date.UTC(month==='12'?2026:2027,Number(month)-1,day,hour,Number(minute)));
    }
  }
  assert.equal(firstSlot,start);
  assert.equal(end-start,28*cadence);
  assert.equal(cadence,6*3600000);
  assert.ok(yml.includes('2026-12-31 06:00:00') && yml.includes('2027-01-08 00:00:00'));
  assert.equal(new Set(times).size,times.length);
  assert.equal(times.filter(t=>t>=trial && t<start).length,36);
  const slots=coverage([],start).slots;
  for(const [index,{from,until}] of slots.entries()){
    const scheduled=times.filter(ms=>ms>=from&&ms<until).sort((a,b)=>a-b);
    assert.equal(scheduled.length,12);
    const remaining=scheduled.slice(4).map((ms,i)=>check(i+1,ms+120*60000));
    assert.equal(coverage(remaining,end).slots[index].state,'Covered');
    assert.ok(scheduled.every(ms=>new Date(ms).getUTCMinutes()>=10));
  }
  assert.ok(times.length<450);
  assert.equal(times.filter(ms=>ms>=end).length,0);
  assert.match(yml,/node tests\/task-workspace-parity\.browser\.cjs/);
  assert.ok(yml.includes('node tests/task-simple.browser.cjs'));
  assert.doesNotMatch(yml,/--expect-retired|retireV1|permissions: write|: write\b/);
  assert.match(readFileSync(new URL('../scripts/check-task-workspace.mjs',import.meta.url),'utf8'),/workspace=1/);
});

test('older runs, reruns and manual checks cannot fill any new interval',()=>{
  const rows=all().slice(1);
  for(const item of [check(81,start-1),{...check(82,start),attempt:2},check(83,start,'workflow_dispatch')]){
    const c=coverage([...rows,item],end);
    assert.equal(c.slots[0].state,'Gap');
    assert.equal(c.clean,false);
  }
});

test('only two separate successful scheduled first attempts on repaired main can open the clock',()=>{
  const sha='c'.repeat(40);
  const run=(id,ms)=>({databaseId:id,headSha:sha,createdAt:new Date(ms).toISOString(),attempt:1,event:'schedule'});
  const first=trial+600000;
  const rows=[run(2,first+1800000),run(1,first)];
  const read=(list=rows,adjust=()=>{})=>(cmd,path)=>{
    if(cmd==='run')return list;
    assert.match(path,/\/attempts\/1\/jobs$/);
    const id=Number(path.split('/runs/')[1].split('/')[0]);
    const time=Date.parse(list.find(r=>r.databaseId===id).createdAt);
    const {job}=check(id,time);
    job.completed_at=new Date(time+150000).toISOString();
    if(id===2)adjust(job);
    return {jobs:[job]};
  };
  const verified=trialEvidence(sha,start,read());
  assert.deepEqual(verified.map(r=>r.id),[1,2]);
  assert.equal(trialEvidence(sha,first+1800001,read()).length,1);
  for(const change of [{event:'workflow_dispatch'},{headSha:'a'.repeat(40)},{createdAt:new Date(first+590000).toISOString()},
    {createdAt:new Date(start-50000).toISOString()}]){
    assert.equal(trialEvidence(sha,end,read([{...rows[0],...change},rows[1]])).length,1);
  }
  for(const change of [j=>j.status='in_progress',j=>j.conclusion='failure',j=>j.steps.pop(),
    j=>j.steps[0].conclusion='skipped',j=>j.steps[1].conclusion='cancelled',j=>delete j.completed_at]){
    assert.equal(trialEvidence(sha,end,read(rows,change)).length,1);
  }
  assert.match(trialReport([],start),/bc2da8e4b4cdc7600dc702fe/);
  assert.match(trialReport([],start),/did not start/);
  assert.match(trialReport(verified,start-1),/2\/2/);
  assert.throws(()=>trialEvidence(sha,end,read([rows[0],rows[0]])),/Invalid/);
  assert.throws(()=>trialEvidence(sha,end,read(Array(100))),/truncated/);
  assert.equal(coverage([],start).covered,0);
});
import {timerAttempts,automaticTrial,weekAttempts} from '../scripts/task-monitor-coverage.mjs';
const mainSha='d'.repeat(40);
function fixture(time=Date.parse('2026-12-31T06:15:00Z')) {
  const stamp=t=>new Date(t).toISOString();
  const run={id:517,head_sha:mainSha,created_at:stamp(time),event:'push',head_branch:'main',
    path:'.github/workflows/task-v2-timers.yml',run_attempt:1};
  const jobs=[];
  for(let n=1;n<=49;n++) {
    time+=(n===1?1:n===2?11:230)*60000;
    const {job}=check(n,time+15000);
    job.steps.unshift({name:'Check timer window',started_at:stamp(time),conclusion:'success'});
    Object.assign(job,{run_id:517,id:700+n,name:'tick'+String(n).padStart(2,'0'),
      head_sha:mainSha,completed_at:stamp(time+90000),run_attempt:1});
    if(time>=end)job.steps.slice(1).forEach(s=>s.conclusion='skipped');
    jobs.push(job);
    time+=90000;
    if(time>=end)break;
  }
  const read=(cmd,path)=>{
    if(cmd==='run')return [];
    assert.equal(cmd,'api');
    if(path.includes('workflows/task-v2-timers.yml/runs?'))return {total_count:1,workflow_runs:[run]};
    assert.match(path,/runs\/517\/attempts\/1\/jobs\?per_page=100$/);
    return {total_count:jobs.length,jobs};
  };
  return {run,jobs,read};
}

test('a main clock can cover both trials and every slot even with no cron delivery',()=>{
  const {read}=fixture();
  const before=Date.parse('2026-12-31T06:23:00Z');
  assert.equal(automaticTrial(mainSha,before,read).length,1);
  assert.deepEqual(automaticTrial(mainSha,start,read).map(r=>r.jobId),[701,702]);
  const attempts=weekAttempts(mainSha,read);
  const result=coverage(attempts,end);
  assert.equal(result.covered,28);
  assert.ok(result.clean);
  assert.match(report(result),/runs\/517\/job\/70/);
  const missing=attempts.filter(a=>a.time<start+cadence*8 || a.time>=start+cadence*9);
  assert.equal(coverage(missing,end).clean,false);
  attempts[1].job.steps.at(-1).conclusion='failure';
  assert.equal(coverage([...attempts,...all()],end).clean,false);
});

test('a late restart holds V1 unless both checks finish before the first interval',()=>{
  const {read}=fixture(start-10*60000);
  const passes=automaticTrial(mainSha,end,read);
  assert.equal(passes.length,1);
  assert.match(trialReport(passes,start),/HOLD/);
  const previous='e044940d847083386baee1588b152001b1c23900';
  const old={databaseId:88,headSha:previous,createdAt:new Date(start-3600000).toISOString(),attempt:1,event:'schedule'};
  assert.deepEqual(automaticTrial(mainSha,end,(cmd,...args)=>cmd==='run'?[old]:read(cmd,...args)),passes);
});

test('reject early timers, manual dispatches, replays, other builds, jobs and duplicated evidence',()=>{
  for(const patch of [{event:'workflow_dispatch'},{event:'schedule'},{head_sha:'x'},{run_attempt:2},
    {created_at:new Date(trial-1000).toISOString()},{head_sha:'e044940d847083386baee1588b152001b1c23900'},
    {head_branch:'feature'},{path:'other'},{created_at:new Date(start).toISOString()}]){
    const {run,read}=fixture();
    Object.assign(run,patch);
    assert.throws(()=>timerAttempts(mainSha,read),/clock/);
  }
  for(const edit of [j=>j[1].steps[1].started_at=j[0].completed_at,j=>j[0].run_attempt=2,
      j=>j[0].head_sha='other',j=>j[1].name='tick01',j=>j[0].name='manual',j=>j[1].run_id=10,
      j=>j[1].steps[0].conclusion='skipped',j=>j[1].id=j[0].id]){
    const {jobs,read}=fixture();
    edit(jobs);
    assert.throws(()=>timerAttempts(mainSha,read));
  }
  const {jobs,read}=fixture();
  jobs.splice(2);
  jobs[1].steps[2].conclusion='skipped';
  assert.equal(automaticTrial(mainSha,start,read).length,1);
  jobs[1].status='waiting';
  jobs[1].steps=[];
  assert.equal(automaticTrial(mainSha,start,read).length,1);
});

test('bounded clock has read-only probes, actual wait rules and no dispatch or deployment',()=>{
  const file=readFileSync(new URL('../.github/workflows/task-v2-timers.yml',import.meta.url),'utf8');
  const regular=readFileSync(new URL('../.github/workflows/task-v2-monitor.yml',import.meta.url),'utf8');
  assert.doesNotMatch(file,/workflow_dispatch|: write|secrets\.|sleep |pull_request_target/);
  assert.ok(file.includes('branches: [main]') && file.includes('github.event.before =='));
  assert.deepEqual([...file.matchAll(/name: tm2-clock-(\d+)m, deployment: false/g)].map(m=>+m[1]),[1,11,...Array(47).fill(230)]);
  const jobs=file.split(/^  tick\d+:$/m).slice(1);
  assert.equal(jobs.length,49);
  for(let i=1;i<jobs.length;i++){
    assert.ok(jobs[i].includes('needs: tick'+String(i).padStart(2,'0')));
    assert.ok(jobs[i].includes("outputs.active == 'true'") && jobs[i].includes('steps: *probes'));
  }
  const probes=y=>y.slice(y.indexOf('      - name: '+live),y.indexOf('      - name: Record observed coverage'));
  assert.ok(probes(file).length>700);
  assert.ok(file.includes("github.event.before == '440e22b4fbf3f77f07c62801657d7e6e1997ca7c'"));
  assert.ok(probes(file).includes('bc2da8e4b4cdc7600dc702fe'));
  assert.ok(probes(file).includes('node tests/task-completion-links.browser.cjs'));
  assert.ok(probes(file).includes('node tests/task-arrival.browser.cjs'));
  assert.ok(probes(file).includes('node tests/task-shared-links.browser.cjs'));
  assert.ok(probes(file).includes('CRM_BUILD_DIR="$PWD/www-vercel" node tests/crm-workflow-comments.browser.test.cjs'));
  assert.ok(probes(file).includes('RADAR_BUILD_DIR="$PWD/www-vercel" node tests/employees-radar-privacy.test.cjs'));
  assert.equal(probes(file),probes(regular));
});
