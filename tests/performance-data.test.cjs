const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../js/db.js'),'utf8');
const start=source.indexOf('    async fetchPerformanceRows(');
const end=source.indexOf('    // DOCUMENT REQUESTS',start);
assert.ok(start>0 && end>start);
let calls=[],replies=[];
const client={
    from(table){calls.push(['table',table]);return this;},
    select(cols){calls.push(['select',cols]);return this;},
    eq(key,value){calls.push([key,value]);return this;},
    or(filter){calls.push(['or',filter]);return this;},
    in(key,ids){calls.push([key,...ids]);return this;},
    order(){return this;},
    range(a,b){calls.push(['range',a,b]);return replies.shift();},
    rpc(method,args){calls.push([method,args.p_employee,args.p_action,args.p_data.revision]);return replies.shift();}
};
const api=vm.runInNewContext('({'+source.slice(start,end)+'})',{supabaseClient:client});
(async()=>{
    assert.equal(await api.fetchPerformanceRows('goals',[]),null);
    assert.equal(await api.fetchPerformanceRows('people',['me'],'all'),null);
    assert.equal(await api.fetchPerformanceRows('other',['me']),null);
    assert.equal(calls.length,0);
    replies=[{data:[{id:'me'}],count:2},{data:[{id:'report'}],count:2}];
    assert.equal((await api.fetchPerformanceRows('people',['me'],'team')).rows.length,2);
    assert.deepEqual(calls.at(-1),['range',1,250]);
    assert.equal(calls.filter(c=>c[0]==='or' && c[1]==='id.eq.me,manager_id.eq.me').length,2);
    assert.doesNotMatch(JSON.stringify(calls),/salary|phone|email/);
    calls=[];
    replies=[{data:[],count:0},{data:[],count:0}];
    await api.fetchPerformanceRows('tasks',Array.from({length:80},(_,i)=>'id'+i));
    assert.deepEqual(calls.filter(c=>c[0]==='assignee_id').map(c=>c.length-1),[75,5]);
    assert.doesNotMatch(JSON.stringify(calls),/title|description|comments/);
    calls=[];
    replies=[{error:{code:'42703'}},{data:[{id:'g'}],count:1}];
    assert.equal((await api.fetchPerformanceRows('goals',['me'])).legacy,true);
    assert.equal(calls.filter(c=>c[0]==='employee_id' && c[1]==='me').length,2);
    replies=[{error:{code:'42501'}}];
    assert.equal(await api.fetchPerformanceRows('reviews',['me']),null);
    replies=[{error:{message:'stale'}},{data:'updated'}];
    assert.equal(await api.savePerformanceAction('draft','report',{revision:1}),false);
    assert.equal(await api.savePerformanceAction('publish','report',{revision:2}),true);
    assert.deepEqual(calls.at(-1),['record_performance_action','report','publish',2]);
    console.log('Performance paging, projections, scoped queries, legacy goals and write responses passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
