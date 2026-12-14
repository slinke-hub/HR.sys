const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=file=>fs.readFileSync(require('node:path').join(__dirname,'../js',file),'utf8');
const {topics,match}=vm.runInNewContext(read('assistant-topics.js')+';assistantTopics');
assert.equal(new Set(topics.map(t=>t.id)).size,topics.length);
for (const t of topics) {
    assert.ok(t.answer && t.arabic);
    for (const lang of ['en','ar']) assert.deepEqual([...match(t[lang])],[t]);
}
for (const [query,id] of [
    ['How many days of vacation do I have left?', 'annual'],
    ['my anual leave','annual'],['كَمْ بَاقِي لي مِن الإِجَازَةِ السّنويّة؟','annual'],
    ['What about sick leave?','sick'],['How can I apply for annual leave?', 'apply'],
    ['كيف اقدم طلب اجازه','apply'],['كيف أسجل حضوري؟','attendance'],
    ['How do I check my request status?', 'requests'],['هل عندي طلبات معلقة؟','requests'],
    ['Can I see my latest payslip?', 'payslip'],['هل يمكنني رفع مستند؟','documents'],
    ['new hire onboarding','onboard'],['when does my passport expire','documents']
]) assert.deepEqual([...match(query)].map(t=>t.id),[id],query);
assert.ok(match('leave').length>1);
for (const q of ['who is my manager','what is the capital of france','12345','مرحبا','']) assert.equal(match(q).length,0,q);

const source=read('db.js');
const start=source.indexOf('    async fetchAssistantSummary('), end=source.indexOf('    // Recruitment lists',start);
assert.ok(start>0&&end>start);
const calls=[];
let reply;
const supabaseClient={rpc:async(name,params)=>{calls.push([name,{...params}]);return reply;}};
const db=vm.runInNewContext('({'+source.slice(start,end)+'})',{supabaseClient,getRiyadhDateISO:()=> '2026-12-14'});
(async()=>{
    assert.equal(await db.fetchAssistantSummary('look up someone','me'),null);
    assert.equal(await db.fetchAssistantSummary('annual',null),null);
    assert.equal(calls.length,0);
    const data={viewer:'me',topic:'annual',day:'2026-12-14',pending:2,approved:1,allowance:30};
    reply={data};
    assert.equal(await db.fetchAssistantSummary('annual','me'),data);
    assert.deepEqual(calls,[['my_assistant_summary',{p_topic:'annual'}]]);
    for (const patch of [{viewer:'other'},{day:'2026-12-13'},{topic:'sick'}]) {
        reply={data:{...data,...patch}};
        assert.equal(await db.fetchAssistantSummary('annual','me'),null);
    }
    reply={data,error:{message:'permission denied'}};
    assert.equal(await db.fetchAssistantSummary('annual','me'),null);
    console.log('Assistant bilingual matching, ambiguity, summary payloads and response validation passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
