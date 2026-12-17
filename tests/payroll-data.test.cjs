const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname,'../js/db.js'),'utf8');
const start = source.indexOf('    async fetchReleasedPayslips(');
const end = source.indexOf('    async fetchPayrollAdjustments(',start);
assert.ok(start>0 && end>start);
const calls = [];
let pages = [], reply;
const supabaseClient = {
    from(table){ assert.equal(table,'released_payslips'); calls.push('query'); return this; },
    select(cols,options){ assert.equal(options.count,'exact'); return this; },
    order(){ return this; },
    eq(column,value){ calls.push([column,value]); return this; },
    range(a,b){ calls.push([a,b]); return pages.shift(); },
    rpc(name,args){ calls.push([name,args.p_month,args.p_rows?.length]); return reply; }
};
const api = vm.runInNewContext('({'+source.slice(start,end)+'})',{supabaseClient});
// Exercise the shipped Supabase client with in-memory HTTP responses only.
async function settingsChecks(){
    const sdk=vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../js/vendor/supabase.js'),'utf8')+';supabase',
        {URL,Headers,Request,Response,fetch,TextEncoder,TextDecoder,AbortController,setTimeout,clearTimeout,console,WebSocket:class {}});
    const requests=[];
    let result=[],status=200;
    const client=sdk.createClient('https://payroll.invalid','fixture',{
        auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
        global:{fetch:async(url,options)=>{
            const path=new URL(url);
            const accept=new Headers(options.headers).get('accept');
            requests.push({method:options.method,accept,path,body:options.body});
            if(accept?.includes('vnd.pgrst.object')&&!result.length)
                return Response.json({code:'PGRST116'},{status:406});
            return Response.json(result,{status});
        }}
    });
    const code=source.slice(source.indexOf('    async fetchPayrollSettings('),source.indexOf('    async fetchCommissionTiers('));
    const service=vm.runInNewContext('({'+code+'})',{supabaseClient:client});
    for(const value of [null,true,false]){
        result=[{is_overtime_enabled:value}];
        assert.equal((await service.fetchPayrollSettings()).is_overtime_enabled,value);
    }
    result=[];
    const empty=await service.fetchPayrollSettings();
    assert.equal(empty.missing,true);
    assert.equal(empty.is_overtime_enabled,null);
    status=403;
    assert.equal(await service.fetchPayrollSettings(),null);
    assert.equal(requests.length,5);
    for(const {method,accept,path} of requests){
        assert.equal(method,'GET');
        assert.equal(path.pathname,'/rest/v1/payroll_settings');
        assert.equal(path.searchParams.get('select'),'is_overtime_enabled');
        assert.equal(path.searchParams.get('id'),'eq.1');
        assert.ok(!accept?.includes('vnd.pgrst.object'));
    }
    status=201;
    const choice={is_overtime_enabled:false};
    result=[choice];
    assert.equal((await service.updatePayrollSettings(choice,true)).success,true);
    assert.equal(requests.at(-1).method,'POST');
    assert.deepEqual(JSON.parse(requests.at(-1).body),{id:1,...choice});
    status=409;
    result={code:'23505'};
    assert.equal((await service.updatePayrollSettings(choice,true)).success,false);
    status=200;
    result=[];
    assert.equal((await service.updatePayrollSettings(choice)).success,false);
    assert.equal(requests.at(-1).method,'PATCH');
    assert.equal(requests.at(-1).path.searchParams.get('id'),'eq.1');
    result=[choice];
    assert.equal((await service.updatePayrollSettings(choice)).success,true);
}
(async()=>{
    await settingsChecks();
    const month='2026-12';
    assert.equal(await api.fetchReleasedPayslips(),null);
    assert.equal(calls.length,0);
    pages=[{data:[{id:1}],count:2},{data:[{id:2}],count:2}];
    assert.equal((await api.fetchReleasedPayslips(month)).length,2);
    assert.deepEqual(calls,['query',['month_year',month],[0,499],'query',['month_year',month],[1,500]]);
    pages=[{data:[{id:1}],count:2},{error:{message:'offline'}}];
    assert.equal(await api.fetchReleasedPayslips(null,'me'),null);
    assert.deepEqual(calls.at(-2),['employee_id','me']);
    reply={error:{message:'not migrated'}};
    await assert.rejects(api.fetchPayrollInputs(month));
    reply={data:1};
    assert.equal(await api.releaseReviewedPayslips(month,[{},{}]),false);
    assert.deepEqual(calls.at(-1),['release_reviewed_payslips',month,2]);
    assert.equal(await api.releaseReviewedPayslips(month,[{}]),true);
    console.log('Payroll scoped reads, pagination, unavailable data and release counts passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
