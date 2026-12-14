const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..','js',file),'utf8');
const source=read('db.js');
const method=(name,next)=>{
    const a=source.indexOf('    async '+name+'('),b=source.indexOf('    async '+next+'(',a);
    assert.ok(a>0&&b>a);
    return source.slice(a,b);
};
let reply,signed=0;
const calls=[];
const client={rpc:async(name,props)=>{calls.push([name,props]);return reply;}};
const db=vm.runInNewContext('({'+method('fetchNotifications','createNotification')+
    method('markNotificationRead','fetchNotification')+method('getUnreadNotificationCount','deleteNotification')+'})',
    {supabaseClient:client,applyI18nGetters:n=>n});
db.resolveStorageReferences=async refs=>{signed++;return refs.map(r=>'signed-'+r);};
const window={location:{origin:'https://example.test'}};
vm.runInNewContext(read('inbox.js'),{window,URL,document:{addEventListener(){}}});
const target=n=>window.inbox.target(n);
for (const view of ['leave','requests','documents','payroll','performance','lms_beta','ats_beta','appraisals_beta','time','approvals']) {
    assert.equal(target({action_url:'/?view='+view,message:'request'}).view,view);
}
assert.equal(target({action_url:'/?view=admin'}).view,'');
assert.equal(target({event_type:'crm_design_task_approval_requested',task_id:'1'}).view,'approvals');
assert.equal(target({event_type:'document_expiry'}).view,'documents');
assert.equal(target({event_type:'request_approved'}).view,'requests');
assert.equal(target({action_url:'/?view=requests&request=req-1'}).request,'req-1');
assert.equal(target({action_url:'/?view=projects&project=p1&todo=t1'}).todo,'t1');
assert.equal(target({action_url:'/?task=t1'}).task,'t1');
assert.equal(target({action_url:'/?view=requests&request=%22%3E'}).request,'');
(async()=>{
    reply={data:[{id:'a',metadata:{attachment_links:['one']}}]};
    const list=await db.fetchNotifications({limit:6,resolveAttachments:false,reportFailure:true});
    assert.equal(signed,0);
    assert.equal(list[0].metadata.attachment_links.length,0);
    assert.deepEqual({...calls[0][1]},{p_limit:6,p_before:null,p_unread_only:false});
    const open=await db.fetchNotifications({unreadOnly:true,limit:100});
    assert.equal(signed,1);
    assert.equal(open[0].metadata.attachment_links[0],'signed-one');
    assert.equal(calls[1][1].p_unread_only,true);
    reply={data:'117'};
    assert.equal(await db.getUnreadNotificationCount(null),117);
    reply={error:new Error('offline')};
    assert.equal(await db.getUnreadNotificationCount(null),null);
    assert.equal(await db.fetchNotifications({reportFailure:true}),null);
    assert.equal((await db.fetchNotifications('legacy')).length,0);
    assert.equal((await db.markNotificationRead('1')).success,false);
    reply={data:true};
    assert.equal((await db.markNotificationRead('1')).success,true);
    assert.deepEqual({...calls.at(-1)[1]},{p_notification_id:'1'});
    reply={data:4};
    assert.equal((await db.markNotificationsRead()).count,4);
    assert.equal(calls.at(-1)[0],'mark_all_notifications_read');
    console.log('Notification RPC parameters, attachment resolution, failures, counts and routing passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
