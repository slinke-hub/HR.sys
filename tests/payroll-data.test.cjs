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
(async()=>{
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
