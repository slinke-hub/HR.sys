const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname,'../js/db.js'),'utf8');
const methods = ['fetchTimePunches','fetchTodayAttendance','clockOut','updateAttendancePunch'];
const code = methods.map(name=>{
    const start = source.indexOf('    async ' + name + '(');
    assert.ok(start > 0);
    return source.slice(start,source.indexOf('\n    },',start)+7);
}).join('\n');
const calls = [];
let response;
const client = {
    from(table) { assert.equal(table,'attendance'); calls.length=0; return this; },
    order(key,opts) {calls.push(['order',key,opts.ascending,opts.nullsFirst]);return this;},
    select(cols) {calls.push(['select',cols]);return this;},
    update(body) {calls.push(['update',body]);return this;},
    eq(key,val) {calls.push(['eq',key,val]);return this;},
    is(key,val) {calls.push(['is',key,val]);return this;},
    limit(count) {calls.push(['limit',count]);return this;},
    maybeSingle() {return response;},
    then(resolve) {resolve(response);}
};
const day = '2026-12-14';
const db = vm.runInNewContext('({' + code + '})',{URL,console:{error(){}},supabaseClient:client,getRiyadhDateISO:()=>day});

(async()=>{
    const inTime = '2026-12-14T05:00:03Z';
    const outTime = '2026-12-14T14:00:00Z';
    const record = {id:'shift',date:day,employee_id:'me',clock_in_time:inTime,clock_out_time:outTime};
    response={data:record};
    await db.fetchTodayAttendance('me');
    assert.deepEqual(calls.slice(1),[
        ['eq','employee_id','me'],['eq','date',day],['order','clock_out_time',false,true],
        ['order','clock_in_time',false,undefined],['limit',1]
    ]);
    response={data:[record]};
    const punches = await db.fetchTimePunches('me');
    assert.deepEqual(Array.from(punches,p=>[p.attendance_id,p.punch_type]),[['shift','OUT'],['shift','IN']]);
    assert.deepEqual(calls.at(-1),['eq','employee_id','me']);
    response={error:new Error('offline')};
    assert.equal(await db.fetchTimePunches('me'),null);
    assert.equal(await db.fetchTodayAttendance('me',{unavailable:false}),false);
    const details={employeeId:'me',clockInTime:inTime};
    const save = ()=>db.clockOut('shift','24.7,46.6','OFFICE','1.00',details);
    response={data:null};
    assert.equal((await save()).stale,true);
    assert.deepEqual(calls.slice(1,-1),[['eq','id','shift'],['eq','employee_id','me'],['eq','clock_in_time',inTime],
        ['eq','date',day],['is','clock_out_time',null]]);
    response={data:record};
    assert.equal((await save()).data.clock_out_time,outTime);
    const edit={punchTime:'2026-12-14T08:30+03:00',localDate:day,location:'https://maps.google.com/?q=24.7,46.6',
        originalTime:inTime,pairedTime:outTime};
    assert.equal((await db.updateAttendancePunch('shift','IN',edit)).success,true);
    assert.equal(calls[0][1].clock_in_time,'2026-12-14T05:30:00.000Z');
    assert.deepEqual(calls.slice(1,-1),[['eq','id','shift'],['eq','clock_in_time',inTime],
        ['is','clock_in_edited_at',null],['eq','clock_out_time',outTime]]);
    response={data:null};
    assert.equal((await db.updateAttendancePunch('shift','IN',edit)).stale,true);
    console.log('Attendance query scope, open shifts, saved timestamps and concurrent edit checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
