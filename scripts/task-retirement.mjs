// Only the scheduled default-branch run can release. Manual and push runs are rehearsals.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {coverage,weekAttempts,report,automaticTrial,trialReport,start} from './task-monitor-coverage.mjs';

const repo='slinke-hub/HR.sys';
const original='40538fc9b6b25c51d8729f2aa3d71d703ed310e6';
export const head='c5cea2a149b902f7868e35fdf5821596338484df';
export const number=155;
const originalRelease='c3fffc81a4aa5765e02871f9';
const priorLive='fc5ff8a5fc2b50ba3cc51be5';
const before='bc2da8e4b4cdc7600dc702fe', after='bc9f5d985376659acf87e1b0';
const branch='codex/v2-jan3-candidate';
const earliest=Date.parse('2027-01-08T00:30:00Z');
const cutoff=Date.parse('2027-01-08T20:30:00Z'); // leave 30 minutes for recovery before midnight in Riyadh
const previous='440e22b4fbf3f77f07c62801657d7e6e1997ca7c';
const guardFiles=[
  "scripts/task-retirement.mjs",
  "tests/task-retirement.test.mjs",
  ".github/workflows/task-retirement.yml",
  ".github/workflows/task-v2-monitor.yml",
  "scripts/task-monitor-coverage.mjs",
  "tests/task-monitor-coverage.test.mjs",
  ".github/workflows/task-v2-timers.yml"
];
const files=[...guardFiles,
  'src/task-workspace/task-links.js','src/task-workspace/task-links.css','src/task-workspace/workspace.css',
  'tests/task-shared-links.browser.cjs','tests/task-shared-links.staging.sql','supabase/migrations/20261231160000_task_shared_links.sql',
  'tests/crm-discussion-quotation.staging.sql','supabase/migrations/20261231161000_crm_discussion_quotation.sql',
  'tests/crm-v2-host.test.mjs','tests/crm-presentation-upload-performance.test.cjs','tests/task-arrival.browser.cjs','tests/task-completion-links.browser.cjs','tests/task-completion-summary.staging.sql','supabase/migrations/20261231143000_task_completion_summary.sql',
  'package.json','package-lock.json','css/performance.css','js/performance.js','src/admin-report.mjs','tests/admin-report.test.cjs',
  'js/app.js','js/db.js','tests/employees-radar-privacy.test.cjs','supabase/migrations/20261230170000_employees_radar_time_privacy.sql',
  'index.html','css/components.css','tests/crm-workflow-comments.browser.test.cjs','tests/crm-deal-viewer-comments.staging.sql','supabase/migrations/20261231090000_crm_deal_viewer_comments.sql'];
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
// Require a single monitor-only commit based directly on the CRM monitoring merge.
export function stableBase(base,update,compare){
  return base.parents?.length===2 && base.parents[0].sha===previous &&
    base.parents[1].sha===update.sha && update.parents?.length===1 && update.parents[0].sha===previous &&
    !!update.commit?.tree?.sha && base.commit?.tree?.sha===update.commit.tree.sha &&
    compare.base_commit?.sha===previous && compare.merge_base_commit?.sha===previous &&
    compare.commits?.at(-1)?.sha===base.sha && compare.files?.length===guardFiles.length &&
    guardFiles.every(name=>compare.files.some(f=>f.filename===name && f.status==='modified'));
}

export function completeHistory(attempts,base){
  return base!==previous && attempts.length>=28 &&
    attempts.some(a=>a.headSha===base && ['schedule','timer'].includes(a.event) && a.attempt===1) &&
    attempts.every(a=>a.headSha===base && a.job?.conclusion==='success' &&
      a.job.status==='completed');
}
export async function resolveCandidate(read,pause=wait){
  for(let i=0;i<4;i++){
    const pr=read();
    if(i===3 || (pr.mergeable!=='UNKNOWN' && pr.mergeStateStatus!=='UNKNOWN'))return pr;
    await pause(5000);
  }
}

async function inspect(base){
  const pr=await resolveCandidate(()=>gh('pr','view',String(number),'--repo',repo,'--json',
    'number,isDraft,state,isCrossRepository,mergeable,mergeStateStatus,baseRefName,baseRefOid,headRefName,headRefOid,reviewDecision,statusCheckRollup'));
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
  if(!moduleURL || !app.includes('hrTaskWorkspace') || !app.includes('canShowRadarTimes') || !app.includes('clockOutFromRadar') || !app.includes('dealCommentJump'))return false;
  const embedded=await asset(moduleURL);
  return embedded.includes('mountTaskWorkspace') && embedded.includes('requestCompletion') && embedded.includes('task-copy-link') &&
    app.includes('enterDiscussion') && embedded.includes('addCompletionLinkControl') && embedded.includes('taskResources') &&
    embedded.includes('stageArrival') && embedded.includes('orderedThrough') &&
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
  if(scheduled && mode==='review' && new Date().toISOString().slice(0,10)!=='2027-01-08'){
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
  const passes=preparing?[]:automaticTrial(base.sha,Date.now());
  summary(trialReport(passes,Date.now()));
  let eligible=false, result;
  if(passes.length===2 && Date.now()>=start){
    const attempts=weekAttempts(base.sha);
    result=coverage(attempts,Date.now());
    summary(report(result));
    eligible=authorized(result,env,Date.now()) && completeHistory(attempts,base.sha);
  }
  if(!eligible){
    summary('**HOLD — keep V1 available.** Retirement requires all 28 scheduled intervals, two verified scheduled trial checks, no failed or unverified probes and an authorized January 8 run. Manual runs cannot release.');
    if(mode==='release')throw Error('Release conditions not met. No merge authorized.');
  }
  if(!preparing){
    requireThat(base.parents?.length===2 && base.parents[0].sha===previous,'Unexpected main history');
    const update=api('commits/'+base.parents[1].sha);
    requireThat(stableBase(base,update,api('compare/'+previous+'...'+base.sha)),
      'Main changed beyond the approved monitor update');
  }
  requireThat(!scheduled || base.sha===env.GITHUB_SHA,'Workflow no longer matches main');
  requireThat(await live(before),'Could not verify the previous web release and V1 fallback');
  await inspect(base.sha);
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
