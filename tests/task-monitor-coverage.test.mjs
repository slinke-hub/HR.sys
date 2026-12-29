import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {live,browser,start,end,firstSlot,cadence,coverage,report,loadAttempts} from '../scripts/task-monitor-coverage.mjs';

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
  assert.match(report(result),/12-29 20:15 \| 12-30 02:15 \| Gap/);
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
  assert.throws(()=>loadAttempts(()=>Array(200)),/truncated/);
  assert.ok(calls[0].includes('2026-12-29T11:15:00Z..2027-01-05T11:14:59Z'));
  const one={databaseId:7,attempt:1,event:'schedule'};
  assert.throws(()=>loadAttempts(cmd=>cmd==='run'?[one]:{jobs:[]}),/ambiguous/);
  assert.throws(()=>loadAttempts(cmd=>cmd==='run'?[one,one]:{jobs:[check(1,start).job]}),/duplicate/);
});

test('workflow gives each of 28 full intervals four attempts, backups, two closing triggers and V1 checks',()=>{
  const yml=readFileSync(new URL('../.github/workflows/task-v2-monitor.yml',import.meta.url),'utf8');
  for(const name of [live,browser])assert.ok(yml.includes('- name: '+name));
  const times=[];
  for(const [,expr] of yml.matchAll(/- cron: '([^']+)'/g)){
    const [minute,hours,days,month]=expr.split(' ');
    const [first,last=first]=days.split('-').map(Number);
    for(let day=first;day<=last;day++)for(const hour of hours.split(',')){
      times.push(Date.UTC(month==='12'?2026:2027,Number(month)-1,day,Number(hour),Number(minute)));
    }
  }
  assert.equal(firstSlot,start);
  assert.equal(end-start,28*cadence);
  assert.equal(cadence,6*3600000);
  assert.equal(times.length,114);
  assert.ok(yml.includes('2026-12-29 11:15:00') && yml.includes('2027-01-05 11:15:00'));
  assert.equal(new Set(times).size,times.length);
  const slots=coverage([],start).slots;
  for(const [index,{from,until}] of slots.entries()){
    const scheduled=times.filter(ms=>ms>=from&&ms<until).sort((a,b)=>a-b);
    assert.equal(scheduled.length,4);
    const minute=60000;
    // Even losing the first two triggers leaves an attempt with time for delay.
    const remaining=scheduled.slice(2).map((ms,i)=>check(i+1,ms+90*minute));
    assert.equal(coverage(remaining,end).slots[index].state,'Covered');
    assert.ok(scheduled.every(ms=>new Date(ms).getUTCMinutes()>=10));
  }
  assert.ok(times.length<180,'leave room for manual runs below the 200-run history limit');
  assert.equal(times.filter(ms=>ms>=end).length,2);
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
