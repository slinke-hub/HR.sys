'use strict';
const puppeteer=require('puppeteer'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {offlinePage,origin}=require('./task-workspace-parity.browser.cjs');
const dir=process.env.TASK_SHOTS;
const before=process.argv.includes('--before');
async function seed(ar){
 document.body.classList.remove('login-screen');
 document.documentElement.lang=currentLang=window.currentLang=ar?'ar':'en';
 document.documentElement.dir=ar?'rtl':'ltr';
 const d=testData,me=d.actor,team=['aaaaaaaa','bbbbbbbb','cccccccc'].map(x=>x+'-4444-4444-8444-111111111111');
 d.me.full_name=ar?'نور عادل':'Noor Adel';
 d.me.role=currentUserRole='EMPLOYEE';
 d.extraPeople=team.map((id,i)=>({id,name:(ar?['لينا سعد','عمر سالم','سارة علي']:['Lina Saad','Omar Salem','Sara Ali'])[i]}));
 d.calls=[];d.team=team;
 document.querySelector('#topbarName').textContent=d.me.full_name;
 document.querySelector('#topbarRole').textContent=ar?'موظف':'Employee';
 document.querySelector('#topbarAvatar').src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="20" fill="#19455f"/><text x="20" y="25" font-size="14" text-anchor="middle" fill="white">NA</text></svg>');
 db.fetchAllProfiles=db.fetchUsers=async()=>[d.me,...d.extraPeople.map(p=>({id:p.id,full_name:p.name,is_active:true}))];
 db.fetchTaskDependencies=async id=>d.rows.find(t=>t.id===id)?.deps||[];
 db.createTask=async(...args)=>{d.scoped=args;return {success:true,data:null}};
 db.triggerWebhooks=async()=>{};
 db.updateTaskStatus=async(id,status)=>{d.rows.find(t=>t.id===id).status=status;return {success:true}};
 for(const [fn,state] of [['markTaskWaiting','WAITING'],['markTaskBlocked','BLOCKED'],['resumeTaskProductivity','ACTIVE']]){
  db[fn]=async(id,reason,related,note)=>{
   const task=d.rows.find(t=>t.id===id);
   Object.assign(task,{work_state:state,operate:state==='ACTIVE',[state.toLowerCase()+'_category']:reason,[state.toLowerCase()+'_note']:note});
   d.lastWork={id,reason,related,note,state};return {success:true}
  }
 }
 supabaseClient.storage={from:key=>({
  upload:async(path,bytes,options)=>{d.upload={key,path,options,bytes:[...bytes]};return {}},
  download:async path=>{d.download=path;return {data:new Blob([new Uint8Array(d.upload.bytes)])}}
 })};
 const titles=ar?['مراجعة مخطط الإضاءة','تأكيد موعد التسليم','تجهيز بطاقات الضيوف','تحديث جدول العروض','اعتماد التصميم النهائي','معاينة الموقع','تسليم خطة النقل','حجز منصة العرض','مراجعة قائمة المعدات']:['Review the lighting plan','Confirm delivery window','Prepare guest badges','Update the run of show','Approve the stage artwork','Inspect the venue','Share the transport plan','Reserve the demo booth','Review equipment list'];
 const base=d.rows[1],project='33333333-3333-4333-8333-333333333333';
 d.rows.splice(0,d.rows.length,...titles.map((title,i)=>{
  const people=i===1?[me,team[1]]:i===7?[team[0]]:i===8?[]:[me];
  return {...base,id:'1000000'+i+'-1111-4111-8111-111111111111',title,description:ar?'تأكد من تغطية إضاءة المسرح ومراجعة المخطط مع فريق الإنتاج.':'Check stage coverage and review the revised plan with production.',position:i,people,assignee_id:people[0]||null,assignee_ids:people,created_by:i===0||i>=7?me:team[i%3],manage:i===0||i>=7,operate:i<3||i===6,watchers:i===7?[me]:[],project_id:i<5?project:null,start_date:null,priority:['high','urgent','medium','low'][i%4],status:['in_progress','todo','todo','in_progress','Pending Approval','completed','review','todo','todo'][i],work_state:i===3?'WAITING':i===6?'BLOCKED':'ACTIVE',waiting_category:i===3?'CLIENT':null,blocked_category:i===6?'SUPPLIER':null,due_date:['2027-01-02','2027-01-01','2027-01-04','2027-01-06','2027-01-05','2027-01-02','2027-01-08','2027-01-10',null][i],completed_at:i===5?'2027-01-01T22:00:00Z':null,comments:[],checklist:i===0?[{text:ar?'تأكيد الأبعاد':'Confirm dimensions',done:true},{text:ar?'اعتماد المخطط':'Sign off layout',done:false}]:[]};
 }));
 const rpc=supabaseClient.rpc;
 supabaseClient.rpc=async(name,{b})=>{
  d.calls.push(structuredClone(b));
  if(b.op==='file-plan')return {data:{object:b.targets[0].id+'/'+me+'/v2-'+b.key+'.txt'}};
  if(b.op==='file-link'){
    const row=d.rows.find(t=>t.id===b.targets[0].id);
    row.files.push({id:crypto.randomUUID(),name:b.name,type:b.type,local:true});
    return {data:{id:row.id}}
  }
  if(b.op==='file')return {data:{object:d.upload.path,type:'text/plain',size:d.upload.bytes.length}};
  if(b.op==='comment'){
    const row=d.rows.find(t=>t.id===b.targets[0].id);
    row.comments.push({text:b.text,by:me,time:new Date().toISOString()});return {data:{id:row.id}}
  }
  if(b.op==='read'&&d.fail)return {status:503,error:{}};
  if(b.op==='prefs'){d.saved=b.prefs;return {data:{}}}
  if(b.op==='prepare'){d.pending=b.body;return {data:{ticket:crypto.randomUUID()}}}
  if(b.op==='confirm'||b.op==='create'){
   const body=b.op==='confirm'?d.pending:b;
   const people=body.people||[],id=crypto.randomUUID();
   d.rows.push({...base,id,comments:[],title:body.title,project_id:body.project,created_by:me,status:body.status,people,assignee_ids:people,assignee_id:people[0]||null,due_date:body.due,checklist:body.checklist});
   d.notices=people;return {data:{id}}
  }
  if(b.op==='move'){
   const row=d.rows.find(x=>x.id===b.targets[0].id);
   row.status=b.status;return {data:{id:row.id}}
  }
  const r=await rpc(name,{b});
  if(b.op==='read'){
   r.data.today='2027-01-02';
   r.data.create=!d.denied;r.data.pipeline=!d.denied;
   r.data.projects[0].manager=team[0];
   r.data.tasks.push(...r.data.tasks.slice(0,1));
   r.data.prefs={...d.saved,light:ar};
   r.data.projects[0].name=ar?'معرض الرياض':'Riyadh Expo';
  }
  return r;
 };
 return testStart()
}
async function run(){
 const browser=await puppeteer.launch({headless:true,pipe:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
 const errors=[];
 try{
 const p=await offlinePage(browser,errors),h='#hrTaskWorkspace >>> ';
 const click=s=>p.$eval(h+s,e=>e.click()), wait=s=>p.waitForSelector(h+s,{visible:true});
 const start=async(w,height,ar=false)=>{
  await p.setViewport({width:w,height,hasTouch:w<1000,isMobile:w<1000});
  await p.goto(origin+'/?view=tasks');
  await p.evaluate(()=>{localStorage.clear();Date.now=()=>Date.parse('2027-01-02T09:00:00Z')});
  await p.evaluate(seed,ar);
  await wait('main');
 };
 const capture=async file=>{
  if(!dir)return;
  fs.mkdirSync(dir,{recursive:true});
  await p.evaluate(()=>document.fonts.ready);
  await p.screenshot({path:path.join(dir,(before?'before-':'after-')+file+'.png')})
 };
 for(const [w,height,ar,label] of [[1440,960,false,'desktop'],[390,844,true,'mobile-ar'],[820,1100,false,'tablet']]){
  await start(w,height,ar);
  await capture(label);
  if(!before)assert.ok(await p.$eval(h+'.scroll',e=>e.scrollWidth<=e.clientWidth+1),label);
  await click('.tools [data-do=new]');await wait('#editor');
  await capture(label+'-new');
  await click('[data-do=close]');
  if(!before){
   await click('[data-do=details][data-id^="10000000"]');await wait('dialog[open]');
   await capture(label+'-checklist');await click('[data-do=close]');
  }
  await click(''+(before?'article.card':'[data-do=details][data-id^="10000001"]'));
  await wait('dialog[open]');await capture(label+'-details');
  await click('[data-do=close]');
 }
 if(before)return;
 const ids=()=>p.$$eval(h+'[data-row]',ls=>ls.map(e=>+e.dataset.row[7]));
 const same=async(...expected)=>assert.deepEqual(await ids(),expected);
 const select=(k,v)=>p.select(h+'[data-change='+k+']',v);
 const action=(k,i)=>click('[data-do='+k+']'+(i==null?'':'[data-id^="1000000'+i+'"]'));
 const choice=(k,id)=>click('[data-do='+k+'][data-id="'+id+'"]');
 const settle=()=>p.waitForFunction(()=>!document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('dialog[open],#app[inert]'));
 const setField=(k,v)=>p.$eval(h+'[name="'+k+'"]',(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))},v);
 const submit=async id=>{
  if(id!=='filterForm')return click('#'+id+' [type=submit]');
  // Complete the filter interaction before starting the separate search scenario.
  await p.$eval(h+'#filterForm',form=>new Promise(resolve=>{
   form.closest('dialog').addEventListener('close',()=>resolve(true),{once:true});
   form.querySelector('[type=submit]').click();
  }));
 };
 const has=async s=>!!await p.$(h+s);
 const row=i=>'[data-row^="1000000'+i+'"]';
 const reload=async()=>{await p.evaluate(()=>testStart());await wait('main')};
 const team=await p.evaluate(()=>testData.team);
 await start(1440,960);
 await same(0,1,2,3,4,5,6,7,8);
 for(const [key,expected] of Object.entries({assignedSelf:[0,1,2,3,4,5,6],createdSelf:[0,7,8],watching:[7], '':[0,1,2,3,4,5,6,7,8]})){
   await choice('scope',key);await same(...expected)
 }
 for(const [key,expected] of Object.entries({approval:[4],late:[1],completed:[5], '':[0,1,2,3,4,5,6,7,8]})){
   assert.equal(await p.$eval(h+'[data-do=bucket][data-id="'+key+'"] b',e=>+e.textContent),expected.length);
   await choice('bucket',key);await same(...expected)
 }
 console.log('PASS four membership scopes and four exact distinct counters');
 await action('filters');await choice('toggle','week');
 // Focus search before the queued dialog close event runs. A delayed focus
 // restoration must not take the next keystroke away from the search input.
 const retained=await p.$eval(h+'#filterForm',form=>{
   const root=form.getRootNode(),dialog=form.closest('dialog');
   return new Promise(resolve=>{
     dialog.addEventListener('close',()=>resolve(root.activeElement?.id),{once:true});
     form.querySelector('[type=submit]').click();
     root.querySelector('#search').focus();
   });
 });
 assert.equal(retained,'search','Closing filters stole search focus');
 await same(0,1);
 await p.type(h+'#search','lighting');await same(0);
 await action('details',0);await action('close');await same(0);
 await p.type(h+'#search','zz');await same();await capture('empty');
 await action('reset');await same(0,1,2,3,4,5,6,7,8);
 await select('view','day');
 assert.deepEqual((await ids()).sort(),[0,1,2,3,4,5,6]);
 await select('view','reports');
 await click('[data-kind=blocked]');await same(6);
 await action('backReports');await wait('.report-head');
 await select('view','board');await reload();await wait('#kanban');
 assert.equal(await p.$$eval(h+'article.card',els=>els.length),9);
 await select('view','list');await reload();await same(0,1,2,3,4,5,6,7,8);
 console.log('PASS Saturday week, search, reset, My Day, report drill, saved layouts');
 await action('begin',1);await settle();assert.equal(await p.evaluate(()=>testData.rows[1].status),'in_progress');
 for(const mode of ['waiting','blocked']){
  await action('details',1);await action(mode);
  await setField('reason','CLIENT');await setField('related',team[0]);await setField('note','Call tomorrow');await submit('reason');await settle();
  assert.equal(await p.evaluate(()=>testData.lastWork.related),team[0]);
  assert.equal(await p.evaluate(()=>testData.lastWork.state),mode.toUpperCase());
  await action('details',1);assert.match(await p.$eval(h+'.work-reason',e=>e.textContent),/Call tomorrow/);
  await click('dialog [data-do=resume]');await settle();
  assert.equal(await p.evaluate(()=>testData.rows[1].work_state),'ACTIVE')
 }
 await p.evaluate(()=>Object.assign(testData.rows[2],{dependency_blocked:true,blocking_task_title:'Preflight',deps:[{relationship:'depends_on',predecessor:{title:'Preflight'}}]}));
 await reload();await action('details',2);await wait('#dependencies h3');
 assert.equal(await has('dialog [data-do=begin],dialog [data-do=resume],dialog [data-do=finishNow],#change'),false);
 await action('close');await p.evaluate(()=>testData.rows[2].dependency_blocked=false);
 await reload();assert.ok(await has(row(2)+' [data-do=begin]'));
 assert.deepEqual(await p.evaluate(()=>testData.rows[2].people),[await p.evaluate(()=>testData.actor)]);
 console.log('PASS start, reasons, resume, blocked dependency and readback after unlock');
 await action('new');assert.equal(await has('#editor [name=assignee]:checked'),false);
 await setField('title','Confirmed task');await setField('project','33333333-3333-4333-8333-333333333333');
 assert.equal(await has('#editor [name=assignee]:checked'),false);
 await click('#editor [name=assignee][value="'+team[1]+'"]');
 await p.$eval(h+'[name=initialFile]',e=>{const dt=new DataTransfer();dt.items.add(new File(['sample'],'notes.txt',{type:'text/plain'}));e.files=dt.files});
 await submit('editor');await wait('.review');
 assert.match(await p.$eval(h+'.review',e=>e.textContent),/Confirmed task.*Omar Salem/s);
 await action('revise');assert.equal(await p.$eval(h+'[name=title]',e=>e.value),'Confirmed task');
 assert.equal(await p.evaluate(()=>testData.calls.some(b=>['prepare','confirm','create','file-plan'].includes(b.op))),false);
 await submit('editor');await wait('.review');await action('confirm');await wait('[data-row]:nth-child(11)');
 await p.waitForFunction(()=>testData.rows.at(-1).files.length===1);await settle();
 assert.deepEqual(await p.evaluate(()=>[testData.rows.at(-1).people,testData.notices,testData.rows.at(-1).created_by===testData.actor]),[[team[1]],[team[1]],true]);
 assert.deepEqual(await p.evaluate(()=>[testData.upload.key,testData.upload.bytes,testData.upload.options.upsert]),['task-attachments',[115,97,109,112,108,101],false]);
 await click('[data-row]:last-child .task-link');await action('file');
 await p.waitForFunction(()=>testData.download===testData.upload.path);
 await setField('text','Ready for review');await submit('comment');await wait('.comment-body');
 assert.equal(await p.$eval(h+'.comment-body',el=>el.textContent),'Ready for review');await action('close');
 console.log('PASS no inherited selection, review/back/confirm, real bytes with private storage double, comment');
 await start(390,844,true);
 await choice('scope','watching');await same(7);await action('reset');
 await p.evaluate(()=>{
   const d=testData;
   d.rows[2].can_open_task=false;d.rows[2].description='CONFIDENTIAL';
   d.rows[2].category='CONFIDENTIAL';
   d.rows[8].task_list_id='33333333-3333-4333-8333-333333333333';
   d.rows[8].status='Cancelled';d.rows[8].due_date='2026-12-31';
   d.rows[7].status='Approved';d.rows[7].due_date='2026-12-31';
   d.rows[0].due_date='2026-12-30'
 });
 await reload();
 assert.ok(await has(row(2)));
 assert.equal(await has(row(2)+' button'),false);
 assert.doesNotMatch(await p.$eval(h+'#app',el=>el.textContent),/CONFIDENTIAL/);
 await choice('bucket','late');await same(0,1);
 await choice('bucket','completed');await same(5,7);
 await action('reset');
 await select('board','list:33333333-3333-4333-8333-333333333333');await same(8);
 await action('new');await p.waitForSelector('#createTaskModal.active');
 assert.deepEqual(await p.evaluate(()=>['taskListId','taskAssignee','taskProject'].map(id=>document.getElementById(id).value)),['33333333-3333-4333-8333-333333333333','','']);
 await p.evaluate(()=>window.closeCreateTaskModal());
 await p.evaluate(()=>testData.denied=true);await reload();
 assert.equal(await has('[data-do=new],[data-change=view] option[value=board]'),false);
 console.log('PASS RTL, restricted card redaction, terminal states, due edit, list isolation, access controls');
 await start(1440,960);
 await action('new');await setField('title','Bad upload');
 for(const [name,type,content] of [['bad.pdf','application/pdf','not PDF'],['large.txt','text/plain','x'.repeat(250001)]]){
  await p.$eval(h+'[name=initialFile]',(e,[name,type,content])=>{const dt=new DataTransfer();dt.items.add(new File([content],name,{type}));e.files=dt.files},[name,type,content]);
  const n=errors.length;await submit('editor');await wait('#toast:not([hidden])');
  await p.waitForFunction(()=>!document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('#toast').hidden);
  assert.match(errors[n]||'',/Error: 400/);errors.splice(n,1);
  await p.$eval(h+'#toast',e=>e.hidden=true)
 }
 assert.equal(await p.evaluate(()=>testData.calls.some(b=>b.op==='create')),false);
 await action('close');await action('discard');
 await p.evaluate(()=>testData.fail=true);await p.evaluate(()=>testStart());await wait('[data-do=retry]');await capture('error');
 assert.match(errors.at(-1),/Error: 503/);errors.pop();
 await p.evaluate(()=>testData.fail=false);await action('retry');await wait('.register-body');
 await same(0,1,2,3,4,5,6,7,8);
 console.log('PASS invalid bytes and size before save, read failure and retry');
 await start(1440,960);
 await p.evaluate(()=>{
  const d=testData;
  d.notes=[];db.archiveTaskAttachments=async()=>({success:true});
  db.addTaskComment=async(id,by,text,attachments)=>{d.notes.push({id,by,text,attachments});return {success:true}};
  db.uploadTaskAttachment=async(id,user,file)=>{d.designFile=[id,user,file.name];return {success:true,url:'storage://task-attachments/synthetic',data:{id:crypto.randomUUID()}}};
  Object.assign(d.rows[1],{native_task:false,manage:false,department:'Team',task_list_id:null});
  Object.assign(d.rows[2],{native_task:false,manage:false,operate:false,crm_workflow_kind:'QUOTE_PROPOSAL_DESIGN'});
 });
 await reload();
 const note=async()=>{
  await p.waitForSelector('#taskCompletionNote');
  assert.equal(await p.$eval('.task-completion-confirm',e=>e.disabled),true);
  await p.type('#taskCompletionNote','Completed inspection');await p.click('.task-completion-confirm');
 };
 await action('details',1);await action('finishNow');await note();
 await p.waitForFunction(()=>testData.notes.length===1);
 assert.deepEqual(await p.evaluate(()=>[testData.rows[1].status,testData.notes[0].text]),['Pending Approval','Completed inspection']);
 await reload();assert.equal(await has(row(1)+' [data-do=approve]'),false);
 await p.evaluate(()=>{currentUserRole=currentUserProfile.role='ADMIN'});await reload();
 await action('approve',1);await action('approveNow');await settle();
 assert.equal(await p.evaluate(()=>testData.rows[1].status),'completed');
 await action('details',2);await click('[data-action=finish]');await note();
 await p.waitForSelector('#crmDesignCompletionModal.show');
 assert.equal(await p.evaluate(()=>testData.rows[2].status),'todo');
 await p.$eval('#crmDesignCompletionFiles',el=>{
  const dt=new DataTransfer();dt.items.add(new File(['%PDF-1.4 synthetic'],'design.pdf',{type:'application/pdf'}));
  el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}))
 });
 await p.click('#crmDesignCompletionSubmit');
 await p.waitForFunction(()=>testData.rows[2].status==='completed');
 assert.deepEqual(await p.evaluate(()=>[testData.designFile[2],testData.writes[0].submission_links.length,testData.notes.length]),['design.pdf',1,3]);
 console.log('PASS required completion note, pending approval, admin approval and CRM submission through host dialogs');
 await start(1440,960);
 await p.evaluate(()=>{
   currentUserRole=currentUserProfile.role='ADMIN';
   window.appUserPermissions=['tasks'];
 });await reload();
 await select('board','list:33333333-3333-4333-8333-333333333333');
 await action('new');await p.waitForSelector('#createTaskModal.active');
 assert.equal(await p.$eval('#taskAssignee',el=>el.value),'');
 await p.select('#taskAssignee',team[1]);
 assert.equal(await p.$eval('#taskAssignee',el=>el.value),team[1]);
 const scopedSubmit=async()=>{
  await p.evaluate(()=>{
   document.getElementById('taskTitle').value='Scoped work';
   document.getElementById('taskDue').value='2027-01-05';
   void window.handleCreateTask({preventDefault(){}});
  });
  await p.waitForSelector('#reviewScopedTask[open]');
 };
 await scopedSubmit();assert.equal(await p.evaluate(()=>!!testData.scoped),false);
 await p.click('#reviewScopedTask [value=back]');
 // A closed dialog is hidden before its close handler restores the form.
 await p.waitForFunction(()=>!document.getElementById('reviewScopedTask')&&document.getElementById('standardTaskForm')?.inert===false);
 assert.equal(await p.evaluate(()=>!!testData.scoped),false);
 await scopedSubmit();await p.click('#reviewScopedTask [value=yes]');
 await p.waitForFunction(()=>!!testData.scoped);
 assert.deepEqual(await p.evaluate(()=>[testData.scoped[2],testData.scoped[13],testData.scoped.includes('33333333-3333-4333-8333-333333333333')]),[team[1],null,true]);
 console.log('PASS shared list form, empty initial picker, cancel and explicit scoped confirmation');
 await start(1440,960);
 await p.evaluate(()=>{
  const d=testData;
  db.assignTask=async(id,ids)=>{
   d.replaced=ids;
   const row=d.rows.find(x=>x.id===id);
   row.people=row.assignee_ids=ids;row.assignee_id=ids[0];return {success:true}
  };
  Object.assign(d.rows[0],{native_task:false,manage:false})
 });
 await reload();await action('details',0);await click('.context-actions summary');await click('[data-action=assign]');
 assert.equal(await has('#assign input:checked'),false);
 await click('#assign [name=assignee][value="'+team[0]+'"]');
 await click('#assign [name=assignee][value="'+team[2]+'"]');
 await submit('assign');await wait('.replace-warning');
 assert.equal(await p.evaluate(()=>!!testData.replaced),false);
 await action('confirm');await settle();
 assert.deepEqual(await p.evaluate(()=>testData.rows[0].people),[team[0],team[2]]);
 console.log('PASS manual multi-recipient legacy replacement after explicit review');
 for(const [w,hgt,ar] of [[320,640,false],[360,780,true],[768,1024,true],[1024,768,false],[1280,800,true]]){
  await start(w,hgt,ar);
  await choice('scope','assignedSelf');await same(0,1,2,3,4,5,6);
  assert.equal(await p.$eval(h+'.scroll',e=>e.scrollWidth<=e.clientWidth+1),true,'width '+w);
  await action('new');assert.ok(await p.$eval(h+'dialog',e=>e.scrollWidth<=e.clientWidth+1));
  await action('close');await action('details',0);assert.ok(await p.$eval(h+'dialog',e=>e.scrollWidth<=e.clientWidth+1));
 }
 console.log('PASS Simple list and both drawers on five additional viewport sizes');
 await start(1440,960);
 await p.evaluate(()=>{
   const d=testData,rpc=supabaseClient.rpc;d.rules=[];
   supabaseClient.rpc=async(name,{b})=>{
    if(b.op==='schedule'){
     d.schedule=b;
     d.rules=b.kind==='off'?[]:[{source:b.id,kind:b.kind,next_run:b.next,revision:crypto.randomUUID()}];
     if(b.days!==null)d.rules.push({source:b.id,kind:'reminder',next_run:'2027-01-02',revision:crypto.randomUUID()});
     return {data:{id:b.id}}
    }
    const r=await rpc(name,{b});
    if(b.op==='read')r.data.rules=structuredClone(d.rules);
    return r
   }
 });
 await action('details',0);await click('.context-actions summary');await action('schedule');
 await p.select(h+'#schedule [name=kind]','weekly');await p.select(h+'#schedule [name=days]','0');
 await submit('schedule');await settle();
 assert.deepEqual(await p.evaluate(()=>[testData.schedule.kind,testData.schedule.days,'people' in testData.schedule]),['weekly','0',false]);
 await action('details',0);await action('schedule');
 assert.equal(await p.$eval(h+'#schedule [name=kind]',e=>e.value),'weekly');
 await action('stopSchedule');await settle();assert.deepEqual(await p.evaluate(()=>testData.rules),[]);
 await action('filters');await p.select(h+'[name=work]','waiting');await action('remember');await wait('#toast:not([hidden])');
 await submit('filterForm');await same(3);await action('reset');
 await action('filters');await action('restore');await same(3);await action('reset');
 await action('advanced');await wait('table');await action('advanced');await same(0,1,2,3,4,5,6,7,8);
 await p.$eval(h+'.scroll',el=>el.scrollTop=170);
 const top=await p.$eval(h+'.scroll',el=>el.scrollTop);
 await action('details',3);await action('close');
 assert.equal(await p.$eval(h+'.scroll',el=>el.scrollTop),top);
 console.log('PASS save/load work filter, advanced switch, details scroll, repeat and reminder settings');
 await start(1440,960);
 await action('new');await setField('title','   ');await submit('editor');
 assert.equal(await p.$eval(h+'#editor',form=>form.checkValidity()),false);
 await action('close');await action('discard');
 await p.evaluate(()=>{
   const d=testData,rpc=supabaseClient.rpc,record=d.rows[0];
   Object.assign(d.rows[7],{manage:false,created_by:d.team[2],checklist:[{text:'Restricted',done:false}]});
   supabaseClient.rpc=async(name,args)=>{
    if(name!=='tm2_set_checklist_item')return rpc(name,args);
    record.checklist[args.p_index].done=args.p_done;
    record.updated_at='2027-01-02T09:00:01Z';
    return {data:{updated_at:record.updated_at,done:args.p_done}}
   }
 });
 await reload();await choice('scope','watching');await same(7);await action('details',7);
 assert.equal(await has('dialog [data-do=edit],dialog [data-do=assign],dialog [data-change=check]:enabled'),false);
 await action('close');await action('reset');await action('details',0);
 await click('[data-change=check][data-n="1"]');await wait('#checkStatus:not(:empty)');
 assert.deepEqual(await p.evaluate(()=>[testData.rows[0].checklist.every(c=>c.done),testData.rows[0].status,
  testData.rows[0].people.join()===testData.actor,testData.calls.some(c=>['create','confirm','prepare','move'].includes(c.op))]),
  [true,'in_progress',true,false]);
 console.log('PASS blank titles, distinct watcher denial and 100% checklist without status or assignment writes');
 assert.deepEqual(errors,[]);
 }catch(e){console.error(errors.slice(-2));throw e}finally{await browser.close()}
}
run().catch(e=>{console.error(e.stack);process.exitCode=1});
