const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../js/db.js'),'utf8');
const start=source.indexOf('    async fetchDocumentRegister(');
const end=source.indexOf('    async uploadEmployeeDocument(',start);
assert.ok(start>0 && end>start);
let calls=[], replies=[];
const client={
    from(table){ calls.push(['table',table]); return this; },
    select(cols){ calls.push(['select',cols]);return this; },
    order(){return this;},
    in(key,ids){calls.push([key,...ids]);return this;},
    eq(key,value){calls.push([key,value]);return this;},
    is(key,value){calls.push([key,value]);return this;},
    or(value){calls.push(['or',value]);return this;},
    not(key,op){calls.push([key,op]);return this;},
    range(first,last){calls.push(['range',first,last]);return replies.shift();},
    single(){return replies.shift();},
    rpc(method,args){calls.push([method,args.p_document,args.p_version,args.p_decision]);return replies.shift();}
};
const db=vm.runInNewContext('({'+source.slice(start,end)+'})',{supabaseClient:client});
(async()=>{
    assert.equal(await db.fetchDocumentRegister('documents',[]),null);
    assert.equal(await db.fetchDocumentRegister('reminders',null),null);
    assert.equal(await db.fetchDocumentRegister('documents'),null);
    assert.equal((await db.fetchEmployeeDocumentFile('file')).success,false);
    assert.equal(calls.length,0);
    replies=[{data:[{id:'a'}],count:2},{data:[{id:'b'}],count:2}];
    const rows=await db.fetchDocumentRegister('documents',['me','report']);
    assert.equal(rows.length,2);
    assert.equal(calls.filter(c=>c[0]==='employee_id' && c.join(',')==='employee_id,me,report').length,2);
    assert.deepEqual(calls.at(-1),['range',1,250]);
    assert.doesNotMatch(JSON.stringify(calls),/doc_base64/);
    assert.match(JSON.stringify(calls),/employee_document_reviews.superseded_at/);
    calls=[];
    replies=[{error:{code:'PGRST200'}},{data:[{id:'older'}],count:1}];
    assert.equal((await db.fetchDocumentRegister('documents',['me']))[0].id,'older');
    assert.doesNotMatch(calls.filter(c=>c[0]==='select').at(-1)[1],/reviews|doc_base64/);
    calls=[];
    replies=[{error:{code:'42501'}}];
    assert.equal(await db.fetchDocumentRegister('contracts',['me']),null);
    assert.equal(calls.filter(c=>c[0]==='table').length,1);
    assert.doesNotMatch(JSON.stringify(calls),/salary|wage|allowance/);
    calls=[];
    replies=[{data:[],count:0}];
    await db.fetchDocumentRegister('reminders',['me']);
    assert.ok(calls.some(c=>c[0]==='user_id' && c[1]==='me'));
    replies=[{data:{doc_base64:'sample'}}];
    assert.equal((await db.fetchEmployeeDocumentFile('doc','me')).success,true);
    assert.deepEqual(calls.slice(-2),[['id','doc'],['employee_id','me']]);
    replies=[{data:false},{data:true}];
    assert.equal(await db.reviewEmployeeDocument('doc','old','approved',''),false);
    assert.equal(await db.reviewEmployeeDocument('doc','new','approved',''),true);
    assert.deepEqual(calls.at(-1),['review_employee_document','doc','new','approved']);
    console.log('Document query scoping, metadata, paging, legacy fallback, file access and review calls passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
