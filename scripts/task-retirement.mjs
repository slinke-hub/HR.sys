// Only the scheduled default-branch run can release. Manual and push runs are rehearsals.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {coverage,loadAttempts,report,trialEvidence,trialReport,start} from './task-monitor-coverage.mjs';

const repo='slinke-hub/HR.sys';
const original='40538fc9b6b25c51d8729f2aa3d71d703ed310e6';
export const head='c5cea2a149b902f7868e35fdf5821596338484df';
export const number=155;
const originalRelease='c3fffc81a4aa5765e02871f9';
const priorLive='fc5ff8a5fc2b50ba3cc51be5';
const before='d6762861d234617d14bd091e', after='8b103cc300669f8ee2646296';
const branch='codex/v2-jan3-candidate';
const earliest=Date.parse('2027-01-07T00:30:00Z');
const cutoff=Date.parse('2027-01-07T20:30:00Z'); // leave 30 minutes for recovery before midnight in Riyadh
const previous='87a7c57e43817d0436111ece70b60f104c82ba7a';
const reportFiles={
  "css/performance.css": "49a8764d7c0a7836a1a0b63b231990ce911b29bc",
  "js/performance.js": "82e53aae6d37bf6b64ea1e14b6b86812f1b7bcfc",
  "src/admin-report.mjs": "4881c6d900d3a496ad7d4a64bc2ce58f7a9301e8",
  "tests/admin-report.test.cjs": "5d906d1244ca1b859bce29aa83c9eeade8ebfb02"
};
const guardFiles=[...Object.keys(reportFiles),'.github/workflows/task-v2-monitor.yml','.github/workflows/task-retirement.yml','scripts/task-retirement.mjs','tests/task-retirement.test.mjs'];
const files=[...guardFiles,'package.json','package-lock.json','scripts/task-monitor-coverage.mjs','tests/task-monitor-coverage.test.mjs'];
function requireThat(ok,message){ if(!ok) throw new Error(message); }
const summary=text=>appendFileSync(process.env.GITHUB_STEP_SUMMARY,text+'\n\n');

export function authorized(c,env,now){
  return now>=earliest && now<cutoff && env.GITHUB_EVENT_NAME==='schedule' &&
    env.GITHUB_RUN_ATTEMPT==='1' && env.GITHUB_REF==='refs/heads/main' && env.GITHUB_REPOSITORY===repo &&
    c.final && c.clean && c.covered===28 && c.slots.length===28 && c.gaps===0 &&
    c.slots.every(s=>s.state==='Covered' && s.passed.length>0 && !s.issues.length) &&
    !c.excluded.length && !c.failures.length && c.supplemental.every(s=>s.passed);
}

// GitHub can cache both baseRefOid and the test merge at PR creation.
// Compare immutable commits directly. stableBase separately checks the main side.
export function approvedPR(pr,base,comparison){
  if(pr.number!==number || pr.isDraft || pr.state!=='OPEN' || pr.isCrossRepository ||
     pr.mergeable!=='MERGEABLE' || pr.mergeStateStatus!=='CLEAN' || pr.baseRefName!=='main' ||
     pr.headRefName!==branch || pr.headRefOid!==head ||
     ['CHANGES_REQUESTED','REVIEW_REQUIRED'].includes(pr.reviewDecision)) return false;
  if(!comparison || comparison.base_commit?.sha!==base || comparison.merge_base_commit?.sha!==original ||
     comparison.commits?.at(-1)?.sha!==head || comparison.files?.length!==10 ||
     comparison.files.some(f=>files.includes(f.filename)||files.includes(f.previous_filename)))return false;
  const checks=pr.statusCheckRollup||[];
  const names=checks.map(c=>c.name||c.context||'');
  return checks.length>=9 && checks.length<100 &&
    names.some(n=>n==='security') && names.some(n=>n==='Vercel') &&
    names.some(n=>n.includes('javascript-typescript')) && names.some(n=>n.includes('actions')) &&
    checks.every(c=>c.__typename==='CheckRun'?c.status==='COMPLETED'&&c.conclusion==='SUCCESS':
      c.__typename==='StatusContext'&&c.state==='SUCCESS');
}

function gh(...args){
  const data=execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:25000,maxBuffer:8*1024*1024});
  return JSON.parse(data);
}
function api(path,method='GET',body){
  const args=['api','repos/'+repo+'/'+path,'--method',method];
  if(!body)return gh(...args);
  return JSON.parse(execFileSync('gh',[...args,'--input','-'],{
    input:JSON.stringify(body),encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000}));
}
const current=()=>api('commits/main');
// Require the pinned report commit followed only by its contrast fix, with exact report blobs.
export function stableBase(base,update,compare){
  return base.parents?.length===2 && base.parents[0].sha===previous &&
    base.parents[1].sha===update.sha && update.parents?.length===1 && update.parents[0].sha==='521707a7536062007e45a4f81acabb496c9d07c3' &&
    !!update.commit?.tree?.sha && base.commit?.tree?.sha===update.commit.tree.sha &&
    compare.base_commit?.sha===previous && compare.merge_base_commit?.sha===previous &&
    compare.commits?.at(-1)?.sha===base.sha && compare.files?.length===guardFiles.length &&
    guardFiles.every(name=>compare.files.some(f=>f.filename===name && f.status==='modified' &&
      (!Object.hasOwn(reportFiles,name) || f.sha===reportFiles[name])));
}

export function completeHistory(attempts,base){
  return base!==previous && attempts.length>=28 &&
    attempts.some(a=>a.headSha===base && a.event==='schedule' && a.attempt===1) &&
    attempts.every(a=>a.headSha===base && a.job?.conclusion==='success' &&
      a.job.status==='completed');
}
function inspect(base){
  const pr=gh('pr','view',String(number),'--repo',repo,'--json',
    'number,isDraft,state,isCrossRepository,mergeable,mergeStateStatus,baseRefName,baseRefOid,headRefName,headRefOid,reviewDecision,statusCheckRollup');
  console.log('Reviewed checks:',JSON.stringify(pr.statusCheckRollup.map(c=>[c.name||c.context,c.conclusion||c.state])));
  console.log('Candidate state:',pr.state,pr.mergeable,pr.mergeStateStatus,'reported base:',pr.baseRefOid,'main:',base);
  const comparison=api('compare/'+base+'...'+head);
  requireThat(approvedPR(pr,base,comparison),'Check the pinned web PR, its current comparison with main and required checks.');
}

async function asset(path){
  const response=await fetch('https://sys.muqam.net/'+path,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(8000)});
  requireThat(response.ok,'Live asset unavailable');
  return response.text();
}
export function expectsFallback(expected){
  return expected===originalRelease || expected===priorLive || expected===before;
}
async function live(expected){
  if(!expectsFallback(expected) && expected!==after)return false;
  const marker=JSON.parse(await asset('release.json')).release;
  if(marker!==expected)return false;
  const worker=await asset('sw.js');
  if(!worker.includes("WEB_RELEASE = '"+expected+"'"))return false;
  const urls=await Promise.all(['','&workspace=1','&workspace=2'].map(async suffix=>{
    const html=await asset('?view=tasks'+suffix);
    requireThat(html.includes('name="hr-release" content="'+expected+'"'),'Stale page');
    return html.match(/src="(js\/app\.js\?v=[a-f0-9]+&amp;asset=[a-f0-9]{16})"/)?.[1];
  }));
  if(!urls[0] || new Set(urls).size!==1)return false;
  const appURL=urls[0].replace('&amp;','&');
  const app=await asset(appURL);
  const moduleURL=app.match(/tm2\/embedded\.mjs\?asset=[a-f0-9]{16}/)?.[0];
  if(!moduleURL || !app.includes('hrTaskWorkspace'))return false;
  const embedded=await asset(moduleURL);
  return embedded.includes('mountTaskWorkspace') &&
    [[appURL,app],[moduleURL,embedded]].every(([url,body])=>
      url.endsWith(createHash('sha256').update(body).digest('hex').slice(0,16)) &&
      body.includes('workspace=1')===expectsFallback(expected)) &&
    JSON.parse(await asset('release.json')).release===expected;
}

export function exactMerge(commit,base,sha){
  return /^[0-9a-f]{40}$/.test(sha) && commit.sha===sha && commit.parents.length===2 &&
    commit.parents[0].sha===base && commit.parents[1].sha===head;
}

async function observe(expected){
  const until=Date.now()+6*60000;
  let passes=0;
  do {
    try {
      passes=await live(expected)?passes+1:0;
      if(passes>=2)return true;
    }catch{passes=0;}
    await wait(15000);
  }while(Date.now()<until);
  return false;
}

// No force pushes. Only restore the exact previous tree above our own merge.
async function restore(base,merge){
  requireThat(exactMerge(current(),base.sha,merge),'Main moved. Stop without overwriting any later work.');
  const rollback=api('git/commits','POST',{
    message:'Restore the pre-retirement web release after verification failed',
    tree:base.commit.tree.sha, parents:[merge]
  });
  requireThat(rollback.tree.sha===base.commit.tree.sha && rollback.parents[0].sha===merge,'Unexpected recovery tree');
  api('git/refs/heads/main','PATCH',{sha:rollback.sha,force:false});
  requireThat(current().sha===rollback.sha && await observe(before),'Recovery requires immediate operator review');
  summary('Restored the previous source tree and verified the original V1 fallback. Review the failed release.');
}

export async function deploy(base,ops){
  const merge=await ops.merge();
  requireThat(exactMerge(ops.current(),base.sha,merge),'Unexpected merge parents or main moved. Inspect the deployment.');
  let verified=false;
  try{
    verified=await ops.observe(after);
  }finally{
    if(!verified)await ops.restore(base,merge);
  }
  requireThat(verified,'Retirement failed verification. See recovery status.');
  requireThat(ops.current().sha===merge,'Main changed during verification. Inspect the current deployment.');
  return merge;
}

function merge(){
  try{
    const result=api('pulls/'+number+'/merge','PUT',{sha:head,merge_method:'merge'});
    if(result.merged && result.sha)return result.sha;
  } catch { /* Reconcile an ambiguous response without repeating the write. */ }
  const pr=api('pulls/'+number);
  requireThat(pr.merged && pr.head.sha===head && pr.base.ref==='main','Merge was not confirmed');
  return pr.merge_commit_sha;
}

async function run(mode){
  const env=process.env, scheduled=env.GITHUB_EVENT_NAME==='schedule';
  requireThat(['release','review'].includes(mode),'Unknown mode');
  requireThat(env.GITHUB_REPOSITORY===repo,'Unexpected repository');
  if(scheduled && mode==='review' && new Date().toISOString().slice(0,10)!=='2027-01-07'){
    summary('Expired schedule. No release.');
    return;
  }
  const base=current();
  if(scheduled && mode==='review' && base.parents?.[1]?.sha===head){
    const pr=api('pulls/'+number);
    requireThat(pr.merged && pr.merge_commit_sha===base.sha && await live(after),'Check the prior release');
    summary('The approved candidate is already deployed and verified. No further action.');
    return;
  }
  const preparing=base.sha===previous && !scheduled && mode==='review' && env.GITHUB_EVENT_NAME==='push';
  const passes=preparing?[]:trialEvidence(base.sha,Date.now());
  summary(trialReport(passes,Date.now()));
  let eligible=false, result;
  if(passes.length===2 && Date.now()>=start){
    const attempts=loadAttempts();
    result=coverage(attempts,Date.now());
    summary(report(result));
    eligible=authorized(result,env,Date.now()) && completeHistory(attempts,base.sha);
  }
  if(!eligible){
    summary('**HOLD — keep V1 available.** Retirement requires all 28 scheduled intervals, two verified scheduled trial checks, no failed or unverified probes and an authorized January 7 run. Manual runs cannot release.');
    if(mode==='release')throw Error('Release conditions not met. No merge authorized.');
  }
  if(!preparing){
    requireThat(base.parents?.length===2 && base.parents[0].sha===previous,'Unexpected main history');
    const update=api('commits/'+base.parents[1].sha);
    requireThat(stableBase(base,update,api('compare/'+previous+'...'+base.sha)),
      'Main changed beyond the reviewed employee report release');
  }
  requireThat(!scheduled || base.sha===env.GITHUB_SHA,'Workflow no longer matches main');
  requireThat(await live(preparing?priorLive:before),'Could not verify the previous web release and V1 fallback');
  inspect(base.sha);
  summary('Verified the public baseline and pinned PR #155. Base `'+base.sha+'`. Candidate `'+head+'`.');
  if(mode==='review'){
    appendFileSync(env.GITHUB_OUTPUT,'ready='+eligible+'\n');
    if(scheduled && !eligible)throw Error('Incomplete coverage. Retain V1.');
    return;
  }
  requireThat(eligible && authorized(result,env,Date.now()) && current().sha===base.sha,'Release guard changed');
  const sha=await deploy(base,{merge,current,observe,restore});
  summary('**Retired the general V1 web route.** Verified live assets and worker on `'+sha+'`.');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  run(process.argv[2]).catch(e=>{
    // Never echo subprocess responses, headers, or credentials.
    const reason=e.cmd || e.status!==undefined?'GitHub or build verification failed. Inspect the run.':e.message;
    console.error('::error::'+reason);
    process.exitCode=1;
  });
}
