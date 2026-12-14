const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../js/db.js'),'utf8');
const start=source.indexOf('    async fetchRecruitment(');
const end=source.indexOf('    // PERFORMANCE GOALS',start);
assert.ok(start>0 && end>start);
let calls=[],replies=[];
const client={
    from(table){calls.push(['table',table]);return this;},
    select(cols){calls.push(['select',cols]);return this;},
    eq(key,value){calls.push([key,value]);return this;},
    in(key,ids){calls.push([key,...ids]);return this;},
    order(){return this;},
    range(a,b){calls.push(['range',a,b]);return replies.shift();},
    single(){return replies.shift();},
    rpc(name,params){calls.push([name,params?.p_action,params?.p_data?.revision]);return replies.shift();}
};
const db=vm.runInNewContext('({'+source.slice(start,end)+'})',{supabaseClient:client});
(async()=>{
    assert.equal(await db.fetchRecruitment('company',null),null);
    assert.equal(await db.fetchRecruitment('employee','me'),null);
    assert.equal(calls.length,0);
    replies=[{data:'own'}];
    assert.equal(await db.fetchRecruitment('company','me'),null);
    assert.equal(calls.length,1);
    calls=[];
    replies=[{data:'own'},{data:[{id:'a'}],count:2},{data:[{id:'b'}],count:2},
        {data:[{id:'c',job_id:'a'}],count:1}];
    const result=await db.fetchRecruitment('own','me');
    assert.equal(result.jobs.length,2);
    assert.equal(result.candidates.length,1);
    assert.equal(calls.filter(c=>c[0]==='recruiter_id' && c[1]==='me').length,2);
    assert.deepEqual(calls.at(-2),['job_id','a','b']);
    assert.doesNotMatch(JSON.stringify(calls),/email|phone|assessment|review_note|resume_url|rejection_reason/);
    replies=[{data:'company'},{data:[{id:'a'}],count:1},{error:{code:'42501'}}];
    assert.equal(await db.fetchRecruitment('company','me'),null);
    replies=[{data:{email:'test@example.test'}}];
    const details=await db.fetchRecruitmentDetails('c','a',0);
    assert.equal(details.email,'test@example.test');
    assert.deepEqual(calls.slice(-3),[['id','c'],['job_id','a'],['revision',0]]);
    replies=[{error:{code:'23505'}},{error:{message:'Interview conflict'}},{error:{message:'Refresh this record'}},{data:'c'}];
    assert.equal((await db.saveRecruitmentAction('apply',{})).reason,'duplicate');
    assert.equal((await db.saveRecruitmentAction('schedule',{})).reason,'conflict');
    assert.equal((await db.saveRecruitmentAction('approve',{})).reason,'stale');
    assert.equal((await db.saveRecruitmentAction('hire',{revision:5})).success,true);
    assert.deepEqual(calls.at(-1),['recruitment_action','hire',5]);
    console.log('Recruitment scope, paging, applicant confidentiality and write responses passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
