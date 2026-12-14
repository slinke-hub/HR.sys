const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync(path.join(__dirname, '../js',file),'utf8');
const source = read('db.js');
const localDay = source.match(/function getRiyadhDateISO\([\s\S]*?\n\}/)[0];
const planner = vm.runInNewContext(localDay + '\n' + read('leave.js') + '\nleavePlanner',{currentLang:'en'});
const {days,combine,totals,remaining,allowance} = planner;
assert.equal(days('2024-02-28','2024-03-01'),3);
assert.equal(days('2026-02-29','2026-03-01'),0);
assert.equal(days('2026-03-07','2026-03-09'),3);
assert.equal(days('2026-07-01','2026-06-30'),0);
assert.equal(days('2026-12-01','2026-12-01'),1);
const leave = {status:'APPROVED_ARCHIVED',leave_type:'Annual Leave',start_date:'2025-12-30',end_date:'2026-01-02'};
const request = {request_type:'Leave Request',status:'PENDING_HR',leave_type:'Annual/Vacation',number_of_days:8,
    start_date:'2026-12-31',end_date:'2027-01-02',created_at:'2025-12-09T09:00:00Z'};
const items = combine([
    leave, {...leave,leave_type:'Sick Leave'}, {...leave,leave_type:'Unpaid Leave'},
    {...leave,status:'REJECTED'}, {...leave,status:'CANCELLED'}, {...leave,leave_type:'Short Leave'}
],[
    request, {...request,request_type:'IT Support'}, {...request,status:'REJECTED'},
    {...request,start_date:null,end_date:null,created_at:'2025-12-31T21:01:00Z',number_of_days:2}
]);
const used = totals(items,2026);
assert.equal(used.annual.approved,2);
assert.equal(used.annual.pending,3);
assert.equal(used.sick.approved,2);
assert.equal(used.unpaid.approved,2);
assert.equal(totals(items,2025).annual.approved,2);
assert.equal(totals(items,2027).annual.pending,2);
assert.equal(remaining(allowance(25),used.annual),20);
assert.equal(remaining(allowance(null),used.annual),null);
assert.equal(remaining(allowance(3),used.annual),0);

const methods = ['fetchLeaveLedger','fetchLeaveAllowances','fetchLeaveStages'].map(name=>{
    const start = source.indexOf('    async '+name+'(');
    assert.ok(start>0);
    return source.slice(start,source.indexOf('\n    },',start)+7);
});
const calls=[];
let failed=false;
const supabaseClient = {from(table){
    const record = {table};
    calls.push(record);
    return {
        select(cols){record.cols=cols;return this;},
        in(column,ids){record[column]=ids;return this;},
        eq(column,value){record[column]=value;return this;},
        is(column,value){record[column]=value;return this;},
        order(){return this;},
        range(offset){
            record.offset=offset;
            if (failed && table==='requests') return {error:{code:'offline'}};
            return {data:table==='leave_requests' && !offset ? Array(500).fill({}) : [{}]};
        },
        then(resolve){resolve({data:[]});}
    };
}};
const db=vm.runInNewContext('({'+methods.join('\n')+'})',{supabaseClient,applyI18nGetters:x=>x});
(async()=>{
    assert.equal(await db.fetchLeaveLedger([]),null);
    assert.equal(calls.length,0);
    const data = await db.fetchLeaveLedger(['me','direct']);
    assert.equal(data.leaves.length,501);
    assert.equal(data.requests.length,1);
    assert.equal(calls.find(q=>q.table==='requests').request_type,'Leave Request');
    for(const q of calls){
        assert.deepEqual(q.employee_id,['me','direct']);
        assert.doesNotMatch(q.cols,/\*|reason|loan_amount|salary/);
    }
    failed=true;
    assert.equal(await db.fetchLeaveLedger(['me']),null);
    await db.fetchLeaveStages(['a','b']);
    const query = calls.at(-1);
    assert.equal(query.status,'PENDING');
    assert.equal(query.archived_at,null);
    assert.deepEqual(query.source_id,['a','b']);
    await db.fetchLeaveAllowances();
    assert.match(calls.at(-1).cols,/annual_leave_allowance/);
    assert.doesNotMatch(calls.at(-1).cols,/salary|phone|iqama/);
    console.log('Leave balance, cross-year, Riyadh, scope, pagination and unavailable-data checks passed.');
})().catch(error=>{ console.error(error); process.exitCode=1; });
