const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
const methods = ['fetchEmployeeDirectory', 'fetchDirectoryExportContacts', 'updateUserProfileDetails'];
const calls = [];
let result;
const query = {
    from(table) { assert.equal(table, 'profiles'); return this; },
    select(columns) { calls.push(['select', columns]); return this; },
    eq(key, value) { calls.push([key, value]); return this; },
    or(filter) { calls.push(['or', filter]); return this; },
    order(column) { calls.push(['order', column]); return result(); },
    in(column, ids) { calls.push([column, ids.length]); return result(ids); },
    update(fields) { calls.push(['update', Object.keys(fields).sort()]); return this; },
    single() { return result(); }
};
const code = methods.map(name => {
    const marker = '    async ' + name + '(';
    assert.equal(source.split(marker).length, 2, 'one implementation of ' + name);
    const start = source.indexOf(marker);
    return source.slice(start, source.indexOf('\n    },', start) + 7);
}).join('\n');
const db = vm.runInNewContext('({' + code + '})', {supabaseClient:query, applyI18nGetters: x => x});

(async () => {
    result = () => ({ data: [{id:'self'}] });
    assert.equal(await db.fetchEmployeeDirectory('self', 'unknown'), null);
    assert.equal(calls.length, 0);
    for (const scope of ['self','team','company']) {
        calls.length = 0;
        const rows = await db.fetchEmployeeDirectory('self', scope);
        assert.equal(rows[0].id, 'self');
        assert.equal(calls[0][1], 'id, emp_index, full_name, department_id, job_title, manager_id, role, display_name_ar, job_title_ar');
        assert.deepEqual(calls.slice(1), [['is_active',true],
            ...(scope === 'self' ? [['id','self']] : scope === 'team' ? [['or','id.eq.self,manager_id.eq.self']] : []),
            ['order','emp_index']]);
    }
    calls.length = 0;
    result = () => calls.length === 4 ? {error:{code:'42703'}} : {data:[]};
    assert.equal((await db.fetchEmployeeDirectory('self','team')).length, 0);
    assert.equal(calls[4][1], 'id, emp_index, full_name, department_id, job_title, manager_id, role');
    assert.deepEqual(calls.slice(5), calls.slice(1,4));
    result = () => ({error:{code:'42501'}});
    calls.length = 0;
    assert.equal(await db.fetchEmployeeDirectory('self','team'), null);
    assert.equal(calls.length, 4);
    assert.equal(await db.fetchDirectoryExportContacts(['self']), null);
    calls.length = 0;
    result = ids => ({data:ids.map(id => ({id}))});
    const ids = Array.from({length:76}, (_,i) => String(i));
    assert.equal((await db.fetchDirectoryExportContacts(ids)).length, ids.length);
    assert.deepEqual(calls, [75,1].flatMap(size => [['select','id, iqama_number, phone_number'],['is_active',true],['id',size]]));
    calls.length = 0;
    result = () => ({data:{display_name:'Dani'}});
    assert.equal((await db.updateUserProfileDetails('self','Dani','000','050')).success, true);
    assert.deepEqual(calls.slice(0,2), [['update',['display_name','iqama_number','phone_number']],['id','self']]);
    console.log('Directory scope, selected fields, contact batching and profile write checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
