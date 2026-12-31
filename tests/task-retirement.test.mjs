import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {coverage,firstSlot,cadence,live,browser} from '../scripts/task-monitor-coverage.mjs';
import {resolveCandidate,expectsFallback,authorized,approvedPR,completeHistory,stableBase,exactMerge,deploy,head,number} from '../scripts/task-retirement.mjs';

test('both monitored web releases retain the fallback until the exact retirement build',()=>{
  assert.equal(expectsFallback('fc5ff8a5fc2b50ba3cc51be5'),true);
  assert.equal(expectsFallback('c3fffc81a4aa5765e02871f9'),true);
  assert.equal(expectsFallback('bc2da8e4b4cdc7600dc702fe'),true);
  assert.equal(expectsFallback('bc9f5d985376659acf87e1b0'),false);
});
test('only retry unknown mergeability and never assume a merge is safe',async()=>{
  const unknown={mergeable:'UNKNOWN',mergeStateStatus:'UNKNOWN'};
  const conflict={mergeable:'CONFLICTING',mergeStateStatus:'DIRTY'};
  let reads=0;
  const hold=await resolveCandidate(()=>{reads++;return unknown},async()=>{});
  assert.equal(reads,4);
  assert.equal(approvedPR({...hold,number,state:'OPEN'}),false);
  reads=0;
  assert.equal(await resolveCandidate(()=>++reads===1?unknown:conflict,async()=>{}),conflict);
  assert.equal(reads,2);
});

const now=Date.parse('2027-01-08T01:00:00Z');
const event={GITHUB_EVENT_NAME:'schedule',GITHUB_RUN_ATTEMPT:'1',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'slinke-hub/HR.sys'};
const all=()=>Array.from({length:28},(_,i)=>({id:i+1,attempt:1,event:'schedule',job:{
  name:'monitor',status:'completed',conclusion:'success',
  steps:[live,browser].map((name,j)=>({name,started_at:new Date(firstSlot+i*cadence+j*1000).toISOString(),conclusion:'success'}))
}}));
const allow=(rows=all(),env=event,time=now)=>authorized(coverage(rows,time),env,time);
test('only January 8 scheduled first attempts on main are eligible',()=>{
  assert.equal(allow(),true);
  for(const change of [{GITHUB_EVENT_NAME:'workflow_dispatch'},{GITHUB_EVENT_NAME:'push'},
     {GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF:'refs/heads/preview'},{GITHUB_REPOSITORY:'test/example'}]){
    assert.equal(allow(all(),{...event,...change}),false);
  }
  for(const time of ['2027-01-07T00:49:00Z','2027-01-03T15:15:00Z','2027-01-08T00:29:59Z','2027-01-08T20:30:00Z','2028-01-05T15:15:00Z']){
    assert.equal(allow(all(),event,Date.parse(time)),false);
  }
});
test('every single gap blocks release, including three simultaneous gaps',()=>{
  for(let missing=0;missing<28;missing++){
    const rows=all();
    rows[missing].event='workflow_dispatch';
    assert.equal(allow(rows),false);
  }
  const gaps=all().filter((_,i)=>![1,3,5].includes(i));
  assert.equal(coverage(gaps,now).covered,25);
  assert.equal(allow([...gaps,...gaps]),false);
});
test('a duplicate cannot mask a failed, missing, cancelled or pending test',()=>{
  for(const state of ['failure','skipped','cancelled','in_progress']){
    const row=all()[3];
    row.job.steps[1].conclusion=state;
    assert.equal(allow([...all(),row]),false);
  }
  assert.equal(allow([...all(),{event:'schedule',id:55,attempt:1}]),false);
});
const base={sha:'a'.repeat(40)},merge='b'.repeat(40);
const previous='40538fc9b6b25c51d8729f2aa3d71d703ed310e6';
const paths=[
  "scripts/task-retirement.mjs",
  "tests/task-retirement.test.mjs",
  ".github/workflows/task-retirement.yml",
  ".github/workflows/task-v2-monitor.yml",
  "scripts/task-monitor-coverage.mjs",
  "tests/task-monitor-coverage.test.mjs",
  ".github/workflows/task-v2-timers.yml"
];
test('allow time for offline navigation, with the same control timeout',()=>{
  const parity=readFileSync(new URL('./task-workspace-parity.browser.cjs',import.meta.url),'utf8');
  assert.ok(parity.includes('page.setDefaultTimeout(4000);'));
  assert.ok(parity.includes('page.setDefaultNavigationTimeout(20000);'));
});

test('new app files or changes outside the approved monitor files stop the cutover',()=>{
  const baseline='440e22b4fbf3f77f07c62801657d7e6e1997ca7c';
  const diff={base_commit:{sha:baseline},commits:[base,{sha:merge}],merge_base_commit:{sha:baseline},files:paths.map(filename=>({filename,status:'modified'}))};
  const current={sha:merge,parents:[{sha:baseline},base],commit:{tree:{sha:merge}}};
  const update={...base,parents:[{sha:baseline}],commit:current.commit};
  assert.ok(stableBase(current,update,diff));
  assert.equal(stableBase(current,update,{...diff,files:diff.files.map(f=>f.filename.endsWith('timers.yml')?{...f,status:'added'}:f)}),false);
  assert.equal(stableBase(current,update,{...diff,files:diff.files.map(f=>({...f,status:'renamed'}))}),false);
  assert.equal(stableBase(current,{...update,parents:[{sha:baseline},base]},diff),false);
  assert.equal(stableBase(current,update,{...diff,base_commit:base}),false);
  assert.equal(stableBase(current,update,{...diff,commits:[base]}),false);
  assert.equal(stableBase(current,update,{...diff,files:diff.files.slice(1)}),false);
  for (const path of ['js/app.js','js/performance.js','src/task-workspace/workspace.js','tests/task-workspace-parity.browser.cjs']) {
    assert.equal(stableBase(current,update,{...diff,files:[...diff.files,{filename:path,status:'modified'}]}),false);
  }
  assert.equal(stableBase(current,{...update,parents:[base]},diff),false);
  assert.equal(stableBase(current,{...update,commit:{tree:base}},diff),false);
  assert.equal(stableBase({...current,parents:[base,base]},update,diff),false);
  assert.equal(stableBase(current,update,{...diff,merge_base_commit:base}),false);
  diff.files[0].filename='tests/task-workspace-parity.browser.cjs';
  assert.equal(stableBase(current,update,diff),false);
});
test('require the precise open candidate, passing checks and Vercel preview',()=>{
  const pr={number,isDraft:false,state:'OPEN',isCrossRepository:false,mergeable:'MERGEABLE',
    mergeStateStatus:'CLEAN',baseRefName:'main',baseRefOid:base.sha,headRefName:'codex/v2-jan3-candidate',
    headRefOid:head,statusCheckRollup:['security','Analyze (javascript-typescript)','Analyze (actions)','python','java','scan','preview','audit']
      .map(name=>({name,__typename:'CheckRun',status:'COMPLETED',conclusion:'SUCCESS'}))};
  pr.statusCheckRollup.push({context:'Vercel',__typename:'StatusContext',state:'SUCCESS'});
  const comparison={base_commit:base,merge_base_commit:{sha:previous},commits:[{sha:head}],
    files:Array.from({length:10},(_,i)=>({filename:'tests/web-'+i}))};
  assert.ok(approvedPR(pr,base.sha,comparison));
  assert.ok(approvedPR(pr,base.sha,{...comparison,files:[{filename:'tests/task-workspace-parity.browser.cjs'},...comparison.files.slice(1)]}));
  for(const filename of ['src/task-workspace/task-links.js','src/task-workspace/task-links.css','src/task-workspace/workspace.css',
  'tests/task-shared-links.browser.cjs','tests/task-shared-links.staging.sql','supabase/migrations/20261231160000_task_shared_links.sql',
  'tests/crm-discussion-quotation.staging.sql','supabase/migrations/20261231161000_crm_discussion_quotation.sql',
  'tests/crm-v2-host.test.mjs','tests/crm-presentation-upload-performance.test.cjs','tests/task-arrival.browser.cjs','tests/task-completion-links.browser.cjs','tests/task-completion-summary.staging.sql','supabase/migrations/20261231143000_task_completion_summary.sql',
  'js/app.js','js/db.js','tests/employees-radar-privacy.test.cjs','supabase/migrations/20261230170000_employees_radar_time_privacy.sql',
  'index.html','css/components.css','tests/crm-workflow-comments.browser.test.cjs','tests/crm-deal-viewer-comments.staging.sql','supabase/migrations/20261231090000_crm_deal_viewer_comments.sql']){
    assert.equal(approvedPR(pr,base.sha,{...comparison,files:[{filename},...comparison.files.slice(1)]}),false);
  }
  assert.ok(approvedPR({...pr,baseRefOid:previous},base.sha,comparison));
  assert.equal(approvedPR(pr,base.sha),false);
  for(const patch of [{base_commit:{sha:previous}},{merge_base_commit:base},{commits:[{sha:merge}]},
    {files:[]},{files:[{filename:paths[1]},...comparison.files.slice(1)]}]){
    assert.equal(approvedPR(pr,base.sha,{...comparison,...patch}),false);
  }
  for(const patch of [{state:'CLOSED'},{isDraft:true},{isCrossRepository:true},{headRefOid:merge},{baseRefName:'other'},
    {number:0},{mergeStateStatus:'BEHIND'},{reviewDecision:'CHANGES_REQUESTED'},{statusCheckRollup:[]}]){
    assert.equal(approvedPR({...pr,...patch},base.sha,comparison),false);
  }
  pr.statusCheckRollup[8].state='PENDING';
  assert.equal(approvedPR(pr,base.sha,comparison),false);
});
const merged={sha:merge,parents:[base,{sha:head}]};
test('successful verification leaves the candidate and failed verification restores once',async()=>{
  for(const state of ['success','timeout','error']){
    const history=[];
    const ops={current:()=>merged,merge:async()=>{history.push('merge');return merge},
      observe:async marker=>{assert.equal(marker,'bc9f5d985376659acf87e1b0');history.push('verify');if(state==='error')throw Error('offline');return state==='success'},
      restore:async(old,id)=>{assert.equal(old,base);assert.equal(id,merge);history.push('restore')}};
    if(state==='success')assert.equal(await deploy(base,ops),merge);
    else await assert.rejects(deploy(base,ops));
    assert.deepEqual(history,state==='success'?['merge','verify']:['merge','verify','restore']);
  }
});
test('never replace concurrent work',async()=>{
  assert.equal(exactMerge({...merged,parents:[base,base]},base.sha,merge),false);
  let restored=false;
  await assert.rejects(deploy(base,{current:()=>base,merge:async()=>merge,restore:()=>{restored=true}}),/Unexpected merge/);
  assert.equal(restored,false);
});
test('no write permission or credentials in test jobs and no candidate checkout in release',()=>{
  const yaml=readFileSync(new URL('../.github/workflows/task-retirement.yml',import.meta.url),'utf8');
  const [tests,release]=yaml.split('\n  release:');
  assert.doesNotMatch(tests,/: write|secrets\.|pull_request_target/);
  assert.ok(tests.includes('CANDIDATE: '+head));
  assert.ok(tests.includes('git merge-base HEAD "$CANDIDATE"'));
  assert.ok(tests.includes('merge --no-commit --no-ff "$CANDIDATE"'));
  assert.ok(tests.includes('node tests/admin-report.test.cjs'));
  const monitor=readFileSync(new URL('../.github/workflows/task-v2-monitor.yml',import.meta.url),'utf8');
  assert.ok(monitor.includes('bc2da8e4b4cdc7600dc702fe'));
  assert.ok(monitor.includes('node tests/task-lists.browser.cjs'));
  const [fallback,candidate]=tests.split('merge --no-commit --no-ff');
  for(const [section,marker] of [[fallback,'bc2da8e4b4cdc7600dc702fe'],[candidate,'bc9f5d985376659acf87e1b0']]){
    assert.ok(section.includes(marker));
    assert.ok(section.includes('node tests/admin-report.test.cjs'));
    assert.ok(section.includes('node tests/task-completion-links.browser.cjs'));
    assert.ok(section.includes('node tests/task-arrival.browser.cjs'));
    assert.ok(section.includes('node tests/task-shared-links.browser.cjs'));
    assert.ok(section.includes('CRM_BUILD_DIR="$PWD/www-vercel" node tests/crm-workflow-comments.browser.test.cjs'));
    assert.ok(section.includes('RADAR_BUILD_DIR="$PWD/www-vercel" node tests/employees-radar-privacy.test.cjs'));
    assert.ok(section.includes('node tests/task-lists.browser.cjs'));
  }
  assert.match(release,/github.event_name == 'schedule'/);
  assert.match(release,/needs.review.outputs.ready == 'true'/);
  assert.match(release,/needs.rehearse.result == 'success'/);
  assert.match(release,/contents: write/);
  assert.doesNotMatch(release,/npm |secrets\.|ref: /);
});

test('scheduled decisions are confined to the fresh window and the monitor-only change on the quotation and task links release',()=>{
  const yaml=readFileSync(new URL('../.github/workflows/task-retirement.yml',import.meta.url),'utf8');
  const entries=[...yaml.matchAll(/- cron: '([^']+)'/g)].map(m=>m[1]);
  assert.deepEqual(entries,['49 0 8 1 *','37 7 8 1 *','23 14 8 1 *']);
  for(const expr of entries){
    const [minute,hour]=expr.split(' ').map(Number);
    assert.ok(allow(all(),event,Date.UTC(2027,0,8,hour,minute)));
  }
  const history=all().map(a=>({...a,headSha:base.sha}));
  assert.ok(completeHistory(history,base.sha));
  assert.ok(completeHistory(history.map(a=>({...a,event:'timer'})),base.sha));
  assert.equal(completeHistory(history.map(a=>({...a,event:'workflow_dispatch'})),base.sha),false);
  assert.equal(allow(all(),{...event,GITHUB_EVENT_NAME:'push'}),false);
  const old='a26eeaa1bb70013d848c39abf1bf5638f9dd2819';
  history[0].headSha=old;
  assert.equal(completeHistory(history,base.sha),false);
  assert.equal(completeHistory(history.map(a=>({...a,headSha:old})),base.sha),false);
  history[12].headSha=previous;
  assert.equal(completeHistory(history,base.sha),false);
  assert.equal(completeHistory([],base.sha),false);
});
