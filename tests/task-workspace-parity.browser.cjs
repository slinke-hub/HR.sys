'use strict';
// Synthetic browser exercise of the real web-only host and HR.sys dialogs.
// The browser is offline apart from intercepted in-memory assets. No credentials.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const puppeteer=require('puppeteer');
const rehearsal=process.argv[2]==='--rehearsal';
const site=rehearsal?path.resolve(process.argv[3]):path.resolve(__dirname,'../www-vercel');
if(rehearsal){
 const local=path.relative(path.resolve(__dirname,'../node_modules'),site).split(path.sep).join('/');
 assert.match(local,/^\.hrsys-phase1-artifacts-retirement-[a-z0-9]+\/(retired|rollback)$/i);
}
// Explicit expectations keep a mistakenly built V1 fallback from passing its own checks.
const retired=rehearsal?path.basename(site)==='retired':process.argv[2]!=='--expect-fallback';
const origin='https://workspace.invalid';
function fixture(){
 const actor='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
 const list='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
 const file='55555555-5555-4555-8555-555555555555';
 const me={id:actor,role:'ADMIN',full_name:'Test Owner',is_active:true};
 const legacy={id,title:'Existing test task',description:'Synthetic',created_by:actor,people:[actor],
  assignee_id:actor,assignee_ids:[actor],watchers:['66666666-6666-4666-8666-666666666666'],can_open_task:true,task_list_id:list,priority:'medium',category:'Work',
  status:'todo',work_state:'ACTIVE',created_at:'2026-03-03T12:00:00Z',updated_at:'2026-03-03T12:00:00Z',
  comments:['123 · في انتظار الموافقة','123 · Waiting for approval'].map(text=>({text,by:actor,time:'2026-03-03T13:00:00Z'})),
  events:[],files:[{id:file,time:'2026-03-03T13:00:00Z',by:actor,name:'old.pdf',local:false}],native_task:false,operate:true};
 const native={...legacy,id:other,title:'New test task',native_task:true,manage:true,attach:true,task_list_id:null,files:[],checklist:[]};
 legacy.checklist=[];
 legacy.start_date=legacy.due_date='2026-03-04';
 native.due_date='2026-03-04';
 const rows=[legacy,native];
 const listInfo={id:list,name:'Test list',owner_id:actor};
 window.testData={actor,id,rows,me,writes:[],unsubscribed:0};
 const base='https://test-project.supabase.co';
 window.HR_RUNTIME_CONFIG={mode:'staging',valid:true,projectRef:'test-project',supabaseUrl:base};
 window.hrRuntimeMode='staging';
 window.supabaseClient={supabaseUrl:base,auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe:()=>window.testData.unsubscribed++}}})},
  rpc:async(name,args)=>{
   if(name==='tm2_edit_legacy_task'){
    testData.legacyEdit=structuredClone(args);
    if(testData.stale)return {error:{code:'PT409'}};
    legacy.checklist=args.p_checklist;
    return {data:true};
   }
   const {b}=args;
   if(name!=='tm2_web')throw Error('Unexpected RPC');
   if(b.op==='me')return {data:{id:me.id,staging:true}};
   if(b.op==='edit'&&testData.editFixture){
    testData.nativeEdit=structuredClone(b);
    native.checklist=b.checklist;
    return {data:{id:native.id}};
   }
   if(b.op!=='read')throw Error('Unexpected workspace write');
   return {data:structuredClone({me:me.id,people:[{id:me.id,name:me.full_name},...(testData.extraPeople||[])],create:true,complete:true,pipeline:true,today:'2026-03-04',scheduling:true,
     tasks:rows.filter(t=>t.can_open_task),prefs:{layout:"board",advancedList:true,ar:window.testData.ar??true,columns:[
       {id:'todo',status:'todo',label:'Backlog'},{id:'in_progress',status:'in_progress',label:'قيد التنفيذ'},
       {id:'11111111-1111-4111-8111-222222222222',status:'todo',label:'My custom lane'}
     ]},inbox:[{task:id,text:'Task deadline reminder'}],rules:[],projects:[{id:list,name:'Example project',status:'ACTIVE'}]})};
  }};
 window.db=new Proxy({
   fetchTasks:async()=>structuredClone(rows),fetchTasksWithProfiles:async()=>structuredClone(rows),
   fetchAllProfiles:async()=>[me],fetchUsers:async()=>[me],fetchTaskLists:async()=>[listInfo],
   watchedTaskUpdates:async()=>[{id,title:'Test watch'}],fetchTaskAttachments:async()=>[{id:file,file_name:'old.pdf',file_type:'application/pdf',file_url:'https://files.invalid/old.pdf'}],
   fetchArchivedTasks:async()=>[{...legacy,id:crypto.randomUUID(),title:'Archived example',archived_at:'2026-03-06T12:00:00Z'}],
   updateTask:async(id,patch)=>{window.testData.writes.push(patch);return {success:true,data:{...legacy,...patch}}},
   deleteTask:async()=>{throw Error('Unexpected delete')}
 },{get:(obj,name)=>name in obj?obj[name]:async()=>[]});
}
async function offlinePage(browser,errors,faults={}){
 const page=await browser.newPage();page.setDefaultTimeout(4000);
 page.on('pageerror',e=>errors.push(e.stack?.slice(0,350)||e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,460))});
 await page.evaluateOnNewDocument(()=>Object.defineProperty(navigator,'serviceWorker',{value:undefined,configurable:true}));

 await page.setRequestInterception(true);
 page.on('request',async r=>{
   const u=new URL(r.url());
   if(u.protocol==='data:')return r.continue();
   if(u.origin!==origin||r.method()!=='GET')return r.respond({status:204});
   const file=path.resolve(site,'.'+(u.pathname==='/'?'/index.html':u.pathname));
   if(!file.startsWith(site+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.respond({status:204});
   const type=path.extname(file);
   let body=fs.readFileSync(file);
   if(faults.failModule && u.pathname==='/tm2/embedded.mjs')body='throw Error("Synthetic module unavailable")';
   if(u.pathname==='/tm2/embedded.mjs')body=body.toString().replace('function failure(e){','function failure(e){console.error(e.stack);');
   if(u.pathname==='/js/db.js')body='('+fixture.toString()+')();';
   if(['/runtime-config.js','/sw.js','/js/web-updates.js'].includes(u.pathname))body='';
   if(u.pathname==='/js/app.js')body=body.toString().replace('\ninitApp();',`
     currentUser=currentUserProfile=window.testData.me;
     currentUserRole=currentUser.role;
     window.appUserPermissions=['tasks','archived_tasks'];window.appUserDisabledPages=[];
     currentLang=window.currentLang='en';
     window.testStart=()=>window.renderView('tasks');
   `);
   return r.respond({status:200,contentType:({'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css'})[type]||'application/octet-stream',body});
 });
 return page;
}
async function run(){
 const errors=[];
 const browser=await puppeteer.launch({headless:true,pipe:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
 const faults={failModule:false};
 const page=await offlinePage(browser,errors,faults);
 try{
  await page.goto(origin+'/?view=tasks');
  await page.evaluate(()=>window.testStart());
  const state=()=>page.evaluate(()=>{const root=document.querySelector('#hrTaskWorkspace')?.shadowRoot;
   return {v:currentView,comp:!!root,content:root?.querySelector("#app")?.innerText.slice(0,125),rv:document.querySelector("#viewContainer")?.innerHTML.slice(0,114),rows:root?.querySelectorAll('article.card').length,tools:!!root?.querySelector('[data-action=tools]'),error:root?.querySelector('.panel')?.innerText.slice(0,60),page:document.querySelector('#viewContainer')?.innerText.slice(0,90)}});
  const click=async selector=>page.evaluate(s=>{const el=document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector(s);if(!el)throw Error('Missing '+s);el.click()},selector);
  await page.waitForFunction(()=>document.querySelector('#hrTaskWorkspace')?.shadowRoot?.querySelector('article.card'),{timeout:2000}).catch(()=>{});
  const test=await state();
  assert.equal(test.rows,2,JSON.stringify(test));
  assert.equal(test.tools,true);
  console.log('PASS normal Tasks navigation defaults to V2');
  const host='#hrTaskWorkspace >>> ';
  async function checkCommentLayout(widths,dir){
    const previous=page.viewport();
    const box=host+'dialog[open] #comment textarea';
    for(const width of widths){
      await page.setViewport({width,height:740});
      const layout=await page.$eval(box,(area,dir)=>{
        const form=area.form,dialog=form.closest('dialog');
        area.value=(dir==='ltr'?'في انتظار القرار النهائي':'Waiting for review')+'\n'+'x'.repeat(180);
        area.focus();
        const field=area.getBoundingClientRect(),button=form.querySelector('button').getBoundingClientRect();
        const result={
          direction:getComputedStyle(form).direction,typing:getComputedStyle(area).direction,
          fits:dialog.scrollWidth<=dialog.clientWidth+1&&area.scrollWidth<=area.clientWidth+1,
          full:Math.abs(field.width-form.clientWidth)<=1,
          below:button.top>=field.bottom+6,
          buttonWidth:Math.abs(button.width-form.clientWidth)<=1,
          divided:[...dialog.querySelectorAll('h3')].filter(h=>getComputedStyle(h,'::after').height==='1px').length
        };
        area.value='';
        return result;
      },dir);
      assert.equal(layout.direction,dir);
      assert.equal(layout.typing,dir==='ltr'?'rtl':'ltr');
      assert.ok(layout.fits&&layout.full&&layout.below&&layout.divided>=5,width+' '+JSON.stringify(layout));
      if(width<=560)assert.ok(layout.buttonWidth);
      const comments=await page.$$eval(host+'dialog[open] .comment-body',nodes=>nodes.map(node=>{
        const rect=node.getBoundingClientRect(),range=document.createRange();
        range.selectNodeContents(node);
        const text=range.getBoundingClientRect();
        const author=node.parentElement.querySelector('b').getBoundingClientRect();
        return {
          direction:getComputedStyle(node).direction,
          below:text.top>=author.bottom,
          full:Math.abs(rect.width-node.parentElement.clientWidth)<=1,
          edge:Math.abs(text.right-rect.right)<2?'right':Math.abs(text.left-rect.left)<2?'left':'middle'
        };
      }));
      assert.deepEqual(comments,[
        {direction:'rtl',below:true,full:true,edge:'right'},
        {direction:'ltr',below:true,full:true,edge:'left'}
      ],'Posted comments at '+width+'px in '+dir);
    }
    await page.setViewport(previous);
  }
  assert.ok(await page.$('header.topbar #headerNotificationsButton'));
  assert.equal(await page.$(host+'header'),null);
  assert.equal(await page.$(host+'.profile'),null);
  assert.equal((await page.$$(host+'[data-change="board"]')).length,1);
  const picker=host+'[data-change="view"]';
  const boardLabels=()=>page.$eval(host+'.workspace-body',el=>({
    lang:el.lang,dir:el.dir,search:el.querySelector('#search').placeholder,
    columns:[...el.querySelectorAll('.lane h2')].map(h=>h.textContent),
    controls:[...el.querySelectorAll('.tools [data-change=board],.tools [data-change=view],.tools [data-do=filters],.tools [data-do=column],.tools [data-do=new],.stats h2')].map(n=>(n.selectedOptions?.[0]||n).textContent.trim())
  }));
  const english=await boardLabels();
  assert.equal(english.lang,'en');
  assert.deepEqual(english.columns,['Backlog','In Progress','My custom lane','In Review','Done']);
  await page.evaluate(()=>{
    testData.ar=false;
    testData.rows[0].category='General';
    testData.rows[1].category='CRM';
    testData.rows[0].events=[{event:'COMMENT_EDITED',time:'2026-03-05T13:00:00Z',by:testData.actor}];
    window.toggleLanguage();
  });
  await page.waitForSelector(host+'[lang=ar] .lane');
  assert.equal(await page.evaluate(()=>testData.unsubscribed),1,'language switch disposes the previous workspace');
  assert.deepEqual(await boardLabels(),{
    lang:'ar',dir:'rtl',search:'بحث في المهام...',
    columns:['قائمة الانتظار','قيد التنفيذ','My custom lane','قيد المراجعة','مكتمل'],
    controls:['القوائم والمشاريع','اللوحة','تصفية','إضافة عمود','إضافة مهمة','نظرة عامة']
  });
  assert.equal(await page.$eval(host+'article.card .badge',el=>el.textContent),'عام');
  assert.match(await page.$eval(host+'.feed',el=>el.textContent),/عدّل تعليقًا على/);
  await click('article.card');
  assert.deepEqual(await page.$eval(host+'#change select',el=>[...el.options].map(o=>o.text)),['قائمة الانتظار','قيد التنفيذ','My custom lane','قيد المراجعة','مكتمل']);
  assert.equal(await page.$eval(host+'#heading',el=>el.textContent),'Existing test task');
  await click('[data-do=close]');
  await click('[data-do=filters]');
  assert.equal(await page.$eval(host+'select[name=category] option[value=General]',el=>el.text),'عام');
  assert.equal(await page.$eval(host+'select[name=category] option[value=CRM]',el=>el.text),'إدارة علاقات العملاء');
  await click('[data-do=close]');
  for(const [view,label] of [['list','قائمة'],['calendar','اليوم'],['day','يومي'],['reports','التقارير']]){
    await page.select(picker,view);
    assert.ok((await page.$eval(host+'main.'+view,el=>el.textContent)).includes(label),view);
  }
  await page.select(picker,'projects');
  assert.match(await page.$eval(host+'main.projects',el=>el.textContent),/Example project.*نشط/s);
  await page.select(picker,'board');
  await click('[data-action=tools]');
  await click('[data-do=inbox]');
  assert.match(await page.$eval(host+'dialog',el=>el.textContent),/تذكير بموعد استحقاق المهمة/);
  await click('[data-do=close]');
  await click('[data-do=settings]');
  await click('[data-do=lang]');
  await page.waitForSelector(host+'[lang=en] .lane');
  assert.deepEqual(await boardLabels(),english);
  assert.equal(await page.$$eval(host+'article.card small.badge',badges=>badges.some(b=>b.textContent==='CRM')),true);
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'en');
  assert.equal(await page.evaluate(()=>testData.unsubscribed),2,'switching back disposes the Arabic workspace');
  console.log('PASS app language overrides stale workspace preferences, preserves custom names and switches back from settings');
  for(const view of ['list','calendar','day','projects','reports','board']){
    await page.select(picker,view);
    assert.ok(await page.$(host+'main.'+view));
    if(view==='calendar'){
      for(const period of ['month','weekCal','dayCal']){
        await click('[data-do=period][data-id="'+period+'"]');
        const entries=host+'.cal.'+period+' .today button';
        const names=await page.$$eval(entries,buttons=>buttons.map(b=>b.textContent));
        assert.deepEqual(names,['Existing test task','New test task']);
        for(const [i,button] of (await page.$$(entries)).entries()){
          await button.click();
          assert.equal(await page.$eval(host+'dialog[open] #heading',h=>h.textContent),names[i]);
          await click('[data-do=close]');
        }
      }
      assert.equal(await page.evaluate(()=>testData.writes.length),0);
      console.log('PASS month, week and day show only task names and open the matching details');
    }
  }
  await page.$eval(picker,el=>{
    el.add(new Option('Unsupported','unknown-view',true,true));
    el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.ok(await page.$(host+'main.board'));
  await page.select(picker,'board');
  await click('[data-action=tools]');
  await click('[data-do=inbox]');
  assert.equal(await page.$eval(host+'#heading',el=>el.textContent),'Notifications');
  await click('[data-do=close]');
  console.log('PASS one app header, six task views, task tools and notifications');
  await page.evaluate(()=>{testData.editFixture=true});
  const newCard='article.card[data-id^="44444444"]';
  await click(newCard);
  await click('[data-do=edit]');
  const items=host+'#editor .tm-row';
  await click('#editor .tm-add');
  await page.keyboard.type('Inspect');
  await page.keyboard.press('Enter');
  await page.keyboard.sendCharacter('استلام');
  await click('#editor .tm-row input[type=checkbox]');
  await click('#editor .tm-add');
  assert.equal(await page.$eval(host+'#editor',f=>f.checkValidity()),false);
  await click('#editor .tm-row:last-child .tm-remove');
  assert.equal(await page.$$eval(items,rows=>rows.length),2);
  await click('#editor [type=submit]');
  await page.waitForFunction(()=>testData.nativeEdit);
  const nativeEdit=await page.evaluate(()=>testData.nativeEdit);
  assert.deepEqual(nativeEdit.checklist,[{text:'Inspect',done:true},{text:'استلام',done:false}]);
  assert.equal(nativeEdit.targets[0].version,'2026-03-03T12:00:00Z');
  assert.ok(!('people' in nativeEdit));
  await page.waitForSelector(host+'dialog[open]',{hidden:true});
  await click(newCard);
  await click('[data-do=edit]');
  assert.equal(await page.$eval(items+' input[type=checkbox]',e=>e.checked),true);
  await click('#editor .tm-remove');
  await click('[data-do=close]');
  await click('[data-do=discard]');
  assert.equal(await page.evaluate(()=>testData.rows[1].checklist.length),2);
  await page.evaluate(()=>{testData.editFixture=false;testData.rows[1].checklist=[]});
  await click('article.card');
  await click('[data-action=edit]');
  await page.waitForSelector('#editTaskModal.active .tm-add');
  await page.click('#editTaskModal .tm-add');
  await page.keyboard.type('Check <label>');
  await page.evaluate(()=>{testData.stale=true;return window.handleEditTaskSubmit({preventDefault(){}})});
  assert.ok(await page.$('#editTaskModal.active'));
  assert.equal(await page.evaluate(()=>testData.rows[0].checklist.length),0);
  await page.evaluate(()=>{testData.stale=false;return window.handleEditTaskSubmit({preventDefault(){}})});
  const legacyEdit=await page.evaluate(()=>testData.legacyEdit);
  assert.deepEqual(legacyEdit.p_checklist,[{text:'Check <label>',done:false}]);
  assert.deepEqual(legacyEdit.p_patch,{});
  assert.equal(legacyEdit.p_version,'2026-03-03T12:00:00Z');
  assert.equal(await page.evaluate(()=>testData.writes.length),0);
  await page.waitForFunction(()=>document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('article.card').textContent.includes('0/1'));
  await click('article.card');
  assert.equal(await page.$eval(host+'[data-change=check]',e=>e.parentElement.textContent),'Check <label>');
  await click('[data-do=close]');
  await page.evaluate(()=>{testData.rows[0].checklist=[]});
  console.log('PASS edit checklists, entered items, completion, cancel and stale legacy save');
  await click('[data-do=new]');
  assert.equal(await page.$$eval(host+'#editor h3',headings=>headings.length),3);
  await click('[data-do=close]');
  await click('article.card');
  await checkCommentLayout([320,390,560,768,1440],'ltr');
  console.log('PASS responsive composer, posted comments below author with automatic alignment, and task dividers');
  await click('[data-action=edit]');
  await page.waitForSelector('#editTaskModal.active');
  assert.equal(await page.$$eval('#editTaskModal details input[type=checkbox]',a=>a.length),1);
  assert.equal(await page.$eval('#editTaskTitle',e=>e.value),'Existing test task');
  await page.evaluate(()=>{
   const title=document.querySelector('#editTaskTitle');title.value='Changed title';title.dispatchEvent(new Event('input',{bubbles:true}));
   return window.handleEditTaskSubmit({preventDefault(){}});
  });
  assert.deepEqual(await page.evaluate(()=>Object.keys(testData.writes[0]).sort()),['title','title_i18n']);
  await click('article.card');
  await click('[data-action=assign]');
  await page.waitForSelector(host+'#assign');
  assert.equal(await page.$$eval(host+'#assign input:checked',els=>els.length),0);
  await click('[data-do=close]');
  assert.equal(await page.evaluate(()=>testData.writes.length),1);
  await click('article.card');
  await click('[data-action=remove]');
  await page.waitForSelector('#confirmModal.show');
  await page.evaluate(()=>window.closeConfirmModal());
  await click('article.card');
  await page.evaluate(()=>{
    const form=document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('#change');
    form.querySelector('select').value='completed';form.requestSubmit();
  });
  await page.waitForSelector('.task-completion-modal');
  await page.evaluate(()=>document.querySelector('.task-completion-cancel').click());
  await page.waitForFunction(()=>!document.querySelector('.task-completion-modal'));
  console.log('PASS canceled delete and completion prompt');
  console.log('PASS title-only update preserves all other fields and canceled assignment makes no write');
  await click('article.card');
  await click('[data-action=details]');
  await page.waitForSelector('#taskSidePanel.active');
  await page.waitForFunction(()=>document.querySelector('#taskSidePanel').innerText.includes('old.pdf'));
  console.log('PASS legacy edit, shared task panel and historical attachment');
  await page.evaluate(()=>window.closeTaskDetailsModal());
  await click('article.card');
  await click('[data-action=edit]');
  await page.waitForSelector('#editTaskModal.active');
  await page.evaluate(()=>{
    document.querySelector('#editTaskModal details input[type=checkbox]').click();
    return window.handleEditTaskSubmit({preventDefault(){}});
  });
  assert.deepEqual(await page.evaluate(()=>testData.writes[1]),{watchers:['66666666-6666-4666-8666-666666666666','11111111-1111-4111-8111-111111111111']});
  console.log('PASS watcher edits preserve existing members outside the directory');
  await click('[data-action=tools]');
  await click('[data-do=listScope][data-id]:not([data-id=""])');
  await click('[data-action=tools]');
  await click('[data-action=archive]');
  await page.waitForSelector('#archivedTaskSearch');
  assert.equal(await page.evaluate(()=>testData.unsubscribed),3,'archive navigation disposes the final workspace');
  await page.evaluate(()=>window.openTaskNotification(testData.id));
  assert.equal(await page.evaluate(()=>document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('#heading').textContent),'Existing test task');
  console.log('PASS list, archive, subscription cleanup and notification routing');
  await click('[data-do=close]');
  await click('article.card');
  await page.evaluate(()=>testData.rows[0].can_open_task=false);
  await click('[data-action=edit]');
  await page.waitForFunction(()=>document.querySelector('#hrTaskWorkspace').shadowRoot.querySelectorAll('article.card').length===1);
  assert.equal(await page.$('#editTaskModal.active'),null);
  for(const role of ['MANAGER','SUPERVISOR']){
    await page.evaluate(role=>{
     currentUserRole=currentUserProfile.role=role;
     testData.rows[0].can_open_task=true;testData.rows[0].created_by=testData.rows[1].id;
     return window.testStart();
    },role);
    await click('article.card');
    assert.equal(await page.evaluate(()=>!!document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('[data-action=edit],[data-action=remove],[data-action=assign]')),false);
    await click('[data-do=close]');
  }
  console.log('PASS manager and supervisor role alone cannot edit or delete another creator’s task');
  await page.evaluate(()=>{currentLang=window.currentLang='ar';testData.rows[0].can_open_task=true;currentUserRole=currentUserProfile.role='EMPLOYEE';window.appUserDisabledFeatures=['task_edit','task_delete'];window.appUserPermissions=['tasks'];return window.testStart()});
  await page.setViewport({width:390,height:844});
  assert.ok(await page.evaluate(()=>{const h=document.querySelector('#hrTaskWorkspace');return h?.offsetWidth>=300&&h.shadowRoot.querySelector('#app').scrollWidth<=h.offsetWidth+1&&document.body.scrollWidth<=390}));
  await click('article.card');
  const exists=s=>page.evaluate(sel=>!!document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector(sel),s);
  assert.equal(await exists('[data-action=remove],[data-action=edit],[data-action=assign]'),false);
  assert.equal(await exists('[dir=rtl] svg'),true);
  await checkCommentLayout([320,390,768,1440],'rtl');
  await click('[data-do=close]');
  await click('[data-action=tools]');
  assert.equal(await exists('[data-action=archive],[data-action=bulk],[data-action=access]'),false);
  console.log('PASS revoked access, employee restrictions and Arabic toolbar');
  if(retired){
    await page.evaluate(()=>{
      sessionStorage.setItem('hr.task.workspace.'+currentUser.id,'1');
      history.replaceState({},'', '/?view=tasks&workspace=1&source=bookmark#details');
      return window.testStart();
    });
    assert.equal((await state()).tools,true);
    assert.equal(await page.$('.task-v2-shell'),null);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('hr.task.workspace.'+currentUser.id)),'1');
    assert.equal(await page.evaluate(()=>new URL(location.href).searchParams.has('workspace')),false);
    assert.equal(await page.evaluate(()=>new URL(location.href).searchParams.get('source')),'bookmark');
    assert.equal(await page.evaluate(()=>location.hash),'#details');
    await page.reload();
    await page.evaluate(()=>window.testStart());
    assert.equal((await state()).tools,true);
    await click('[data-do=settings]');
    assert.equal(await exists('dialog[open] [data-do=reload]'),true);
    assert.equal(await exists('[data-do=v1],a[href*="workspace=1"]'),false);
    await click('[data-do=close]');
    console.log('PASS V1 bookmark and stale tab preference open V2 and keep the rollback preference');
  } else {
    await page.evaluate(()=>{history.replaceState({},'', '/?view=tasks&workspace=1');return window.testStart()});
    assert.equal(await page.$('#hrTaskWorkspace'),null);
    assert.ok(await page.$('.task-v2-shell'));
    assert.ok(await page.$('a[href="/?view=tasks&workspace=2"]'));
    await page.reload();
    await page.evaluate(()=>window.testStart());
    assert.ok(await page.$('.task-v2-shell'));
    // Another authorized user in the same tab must not inherit the fallback.
    await page.evaluate(()=>{
      currentUser.id=crypto.randomUUID();
      currentUserRole=currentUserProfile.role='EMPLOYEE';
      return window.testStart();
    });
    assert.equal((await state()).tools,true);
    await page.goto(origin+'/?view=tasks&workspace=2');
    await page.evaluate(()=>window.testStart());
    assert.equal((await state()).tools,true);
    assert.equal(await page.evaluate(()=>new URL(location.href).searchParams.has('workspace')),false);
    console.log('PASS V1 fallback survives reload, stays user-specific and can switch back to V2');
  }
  assert.deepEqual(await page.evaluate(()=>{
    currentUserRole=currentUserProfile.role='EMPLOYEE';
    window.appUserPermissions=[];
    window.appRolePermissionsCache=[];
    const denied=taskWorkspaceHost.selected();
    window.appUserPermissions=['tasks'];
    currentUserProfile.employee_id='MQ-20';
    const restricted=taskWorkspaceHost.selected();
    return [denied,restricted];
  }),[false,false]);
  console.log('PASS saved V2 preference cannot override page access or restricted profiles');
  for(const [lang,warning] of [['en','Check due date'],['ar','تحقق من تاريخ الاستحقاق']]){
   await page.goto(origin+'/?view=tasks&workspace=2');
   await page.evaluate(lang=>{
    currentLang=window.currentLang=lang;
    testData.rows[0].status='in_progress'; // To-do tasks skip the fallback pipeline renderer.
    testData.rows[0].due_date='20261-12-29';
    testData.rows[1].due_date='2028-02-29';
    return testStart();
   },lang);
   assert.equal((await state()).rows,2,'A single unsupported year must not prevent V2 mounting');
   assert.ok((await page.$eval(host+'article.card[data-id^="22222222"]',el=>el.innerText)).includes(warning));
   assert.doesNotMatch(await page.$eval(host+newCard+' time',el=>el.textContent),/Invalid|Check|تحقق/);
   await click(newCard);
   await click('[data-do=edit]');
   assert.deepEqual(await page.$eval(host+'#editor [name=due]',el=>{
    const value=el.value;
    el.value='20261-12-29';
    return [value,el.max,el.checkValidity()];
   }),['2028-02-29','9999-12-31',false]);
   await page.goto(origin+'/?view=tasks&workspace=1');
   await page.evaluate(lang=>{
    currentLang=window.currentLang=lang;
    testData.rows[0].status=testData.rows[1].status='in_progress';
    testData.rows[0].due_date='20261-12-29';
    testData.rows[1].due_date=null;
    return testStart();
   },lang);
   if(retired){
    assert.equal((await state()).rows,2);
    assert.ok((await page.$eval(host+'article.card[data-id^="22222222"]',el=>el.innerText)).includes(warning));
    assert.equal(await page.evaluate(()=>testData.rows[0].due_date),'20261-12-29');
    continue;
   }
   const labels=await page.$$eval('.task-item-card .task-due-date',els=>els.map(el=>el.textContent.trim()));
   assert.equal(labels.filter(s=>s===warning).length,1,JSON.stringify(labels));
   assert.equal(await page.evaluate(()=>window.taskCache[testData.id].due_date),'20261-12-29');
  }
  for(const corrected of [false,true]){
   await page.goto(origin+'/?view=tasks&workspace=2');
   await page.evaluate(()=>{
    testData.editFixture=true;
    testData.rows[1].due_date='20300-01-01';
    return testStart();
   });
   await click(newCard);
   await click('[data-do=edit]');
   await page.$eval(host+'#editor [name=title]',el=>el.value='Revised title');
   if(corrected)await page.$eval(host+'#editor [name=due]',el=>el.value='2030-01-01');
   await click('#editor [type=submit]');
   await page.waitForFunction(()=>testData.nativeEdit);
   assert.equal(await page.evaluate(()=>testData.nativeEdit.due),corrected?'2030-01-01':'20300-01-01');
  }
  console.log('PASS unsupported due dates isolated on both task URLs, leap day and missing dates preserved in both languages');
  for(const [row,lang] of [[0,'ar'],[1,'en']]){
   await page.goto(origin+'/?view=tasks');
   const cardId=await page.evaluate(async(row,lang)=>{
    currentLang=window.currentLang=lang;
    currentUserRole=currentUserProfile.role='EMPLOYEE';
    window.appUserDisabledFeatures=['task_edit'];
    const record=testData.rows[row], other=crypto.randomUUID();
    record.created_by=other;record.manage=false;
    record.people=row?[other,testData.actor]:[testData.actor];
    record.assignee_id=record.people[0];record.assignee_ids=record.people;
    record.checklist=[{text:'First',done:false},{text:'Second',done:false}];
    const rpc=window.supabaseClient.rpc;
    window.supabaseClient.rpc=async(name,args)=>{
     if(name!=='tm2_set_checklist_item')return rpc(name,args);
     testData.writes.push(args);
     if(testData.conflict||args.p_version!==record.updated_at)return {error:{code:'PT409'},status:409};
     record.checklist[args.p_index].done=args.p_done;
     record.updated_at=new Date(Date.parse(record.updated_at)+1000).toISOString();
     return {data:{updated_at:record.updated_at,done:args.p_done}};
    };
    await testStart();
    return record.id;
   },row,lang);
   const card='article.card[data-id="'+cardId+'"]',box='[data-change=check][data-n="1"]';
   await click(card);
   assert.equal(await exists('dialog [data-do=edit],dialog [data-action=edit]'),false);
   await page.type(host+'#comment textarea','Draft');
   for(const done of [true,false]){
    await click(box);
    await page.waitForSelector(host+box+':enabled');
    assert.equal(await page.$eval(host+box,e=>e.checked),done);
    assert.equal(await page.$eval(host+'#comment textarea',e=>e.value),'Draft');
    assert.equal(await page.$eval(host+'#detailProgress',e=>e.textContent),done?'50%':'0%');
    assert.equal(await page.$eval(host+card,e=>e.textContent.includes('1/2')),done);
   }
   const writes=await page.evaluate(()=>testData.writes);
   assert.deepEqual(writes.map(x=>[x.p_task_id,x.p_index,x.p_done]),[[cardId,1,true],[cardId,1,false]]);
   assert.deepEqual(Object.keys(writes[0]).sort(),['p_done','p_index','p_task_id','p_version']);
   assert.notEqual(writes[1].p_version,writes[0].p_version);
   await page.evaluate(()=>{testData.conflict=true});
   await click(box);
   await page.waitForFunction(()=>/Task changed|تغيّرت/.test(document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('#checkStatus').textContent));
   assert.equal(await page.$eval(host+box,e=>!e.checked&&e.disabled),true);
   assert.equal(await page.$eval(host+'#comment textarea',e=>e.value),'Draft');
   await page.evaluate(row=>{
    const t=testData.rows[row];
    t.people=t.assignee_ids=[t.created_by];t.assignee_id=t.created_by;t.watchers=[testData.actor];
    return testStart();
   },row);
   await click(card);
   assert.equal(await page.$eval(host+box,e=>e.disabled),true);
   await click(box);
   assert.equal(await page.evaluate(()=>testData.writes.length),3);
  }
  console.log('PASS assigned employees toggle one checklist flag, preserve drafts and detect conflicts. Watchers stay read-only');
  if(rehearsal||retired){
    await page.goto(origin+'/?view=tasks&workspace=2');
    await page.evaluate(async()=>{
      currentUserRole=currentUserProfile.role='EMPLOYEE';
      currentUserProfile.employee_id='MQ-20';
      window.appUserPermissions=['tasks'];
      window.supabaseClient.rpc=async()=>{testData.unexpectedRpc=true;throw Error('Unexpected workspace RPC')};
      await window.testStart();
      await window.openTaskDetailsModal(testData.id);
    });
    assert.ok(await page.$('.task-v2-shell'));
    assert.equal(await page.$('#hrTaskWorkspace,#taskSidePanel.active,#taskListModal'),null);
    assert.equal(await page.evaluate(()=>!!testData.unexpectedRpc||!!testData.writes.length),false);
    assert.equal(!!await page.$('a[href*="workspace=2"]'),!retired);
    console.log('PASS restricted profile retains its scoped view and cannot open full details or invoke V2');

    await page.goto(origin+'/tm2/index.html');
    await page.waitForSelector('header [data-do=profile]');
    await page.click('header [data-do=profile]');
    await page.waitForSelector('dialog[open] [data-do=settings]');
    assert.equal(!!await page.$('dialog[open] [data-do=v1]'),!retired);
    console.log('PASS standalone profile follows the compiled fallback policy');

    faults.failModule=true;
    await page.goto(origin+'/?view=tasks&workspace=2');
    await page.evaluate(()=>window.testStart());
    const recovery='a[data-task-recovery]';
    assert.equal(await page.$eval(recovery,e=>e.dataset.taskRecovery),retired?'retry':'fallback');
    assert.equal(await page.evaluate(()=>testData.writes.length),0);
    faults.failModule=false;
    await Promise.all([page.waitForNavigation(),page.click(recovery)]);
    await page.evaluate(()=>window.testStart());
    assert.equal((await state()).tools,retired);
    assert.equal(!!await page.$('.task-v2-shell'),!retired);
    assert.equal(await page.evaluate(()=>testData.writes.length),0);
    console.log('PASS interrupted task module load offers a working recovery route without writes');
    await page.goto(origin+'/?view=tasks&workspace=2');
    await page.evaluate(()=>window.testStart());
  }
  await page.goto(origin+'/?view=tasks');
  await page.evaluate(()=>window.testStart());
  const dashboard='[data-do="nav"][data-id="dashboard"]';
  for(const standalone of [false,true]){
    if(standalone){
      await page.goto(origin+'/tm2/index.html');
      await page.waitForSelector('header nav');
    }else await click('[data-action=tools]');
    assert.equal(await page.evaluate(()=>localStorage.getItem('muqam_hr_last_view')),'tasks');
    const target=standalone?'header nav '+dashboard:host+'.task-tools '+dashboard;
    await page.waitForSelector(target);
    await Promise.all([page.waitForNavigation(),page.click(target)]);
    assert.equal(page.url(),origin+'/?view=dashboard');
  }
  console.log('PASS Dashboard overrides saved Tasks on embedded and standalone V2');
  // Use the real app shell and bottom navigation, with an offline synthetic board.
  const phones=[[430,932,'en'],[440,956,'ar'],[393,750,'en'],[932,430,'ar'],[956,440,'en']];
  const android=[[320,640,'ar'],[360,740,'en'],[384,824,'ar'],[412,915,'en'],
    [640,320,'ar'],[740,360,'en'],[800,360,'ar'],[915,412,'en']];
  const tablets=[[600,960,'ar','android'],[768,1024,'en','ipad'],[800,1280,'ar','android'],
    [820,1180,'en','ipad'],[1024,768,'ar','ipad'],[1180,820,'en','ipad'],[1280,800,'en','android'],[1366,1024,'ar','ipad']];
  for(const [width,height,lang,device] of [...phones,...android.map(size=>[...size,'android']),...tablets]){
    const tablet=width>=600&&height>540;
    if(device==='android')await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; '+(tablet?'Tablet':'Pixel 7')+') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 '+(tablet?'':'Mobile ')+'Safari/537.36');
    if(device==='ipad')await page.setUserAgent('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1');
    const portrait=width<height;
    await page.setViewport({width,height,isMobile:true,hasTouch:true,isLandscape:!portrait});
    await page.goto(origin+'/?view=tasks');
    await page.evaluate(language=>{
      document.body.classList.remove('login-screen');
      document.querySelector('.topbar').style.display='flex';
      document.documentElement.lang=currentLang=window.currentLang=language;
      document.documentElement.dir=language==='ar'?'rtl':'ltr';
      localStorage.removeItem('hr.tasks.layout.'+testData.actor);
      for(let i=0;i<9;i++)testData.rows.push({...testData.rows[0],id:crypto.randomUUID()});
      return window.testStart();
    },lang);
    const fits=el=>el.scrollWidth<=el.clientWidth+1;
    const layout=await page.$eval(host+'#app',el=>{
      const nav=document.querySelector('.sidebar').getBoundingClientRect();
      const view=document.querySelector('#viewContainer');
      const board=el.querySelector('#kanban'),lane=board.querySelector('.column');
      return {
        contained:el.getBoundingClientRect().bottom<=(nav.height?nav.top:innerHeight)&&view.scrollHeight<=view.clientHeight+1,
        fits:el.scrollWidth<=el.clientWidth+1&&document.body.scrollWidth<=innerWidth,
        lanes:Math.round(board.clientWidth/lane.clientWidth),
        search:getComputedStyle(el.querySelector('#search')).fontSize,
        rows:new Set([...el.querySelectorAll('.tools button,.tools label')].filter(b=>b.offsetWidth).map(b=>Math.round(b.getBoundingClientRect().top))).size
      };
    });
    const lanes=tablet?(width<=800?2:width<=1024?3:4):portrait?1:width<=780?2:3;
    const rows=tablet?(width<=940?2:1):portrait?2:1;
    assert.deepEqual(layout,{contained:true,fits:true,lanes,search:'16px',rows},width+' '+lang+' '+JSON.stringify(layout));
    const visibleTitle=()=>page.$eval(host+'.column .card h3',el=>{
      const title=el.getBoundingClientRect(),column=el.closest('.column').getBoundingClientRect();
      return title.bottom<=column.bottom&&title.top>=column.top&&title.left>=column.left-1&&title.right<=column.right+1;
    });
    assert.ok(await visibleTitle(),width+' first task title must be fully visible');
    if(width===360){
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.platform),'android');
      await page.tap(host+'.tools [data-do=overview]');
      await click('dialog .quick [data-id=important]');
      assert.equal(await page.$eval(host+'dialog .stats button b',el=>el.textContent),'0');
      await click('dialog .quick [data-id=important]');
      assert.equal(await page.$eval(host+'dialog .stats button b',el=>el.textContent),'11');
      await click('[data-do=close]');
      // Simulate the reduced height from Chrome's interactive-widget=resizes-content.
      const full=page.viewport();
      await page.focus(host+'#search');
      await page.setViewport({...full,height:326});
      await page.type(host+'#search','test');
      assert.ok(await visibleTitle(),'search results fit above the keyboard');
      await page.setViewport(full);
      await page.tap(host+'[data-do=new]');
      assert.ok(await page.$eval(host+'dialog[open] #editor',fits));
      await click('[data-do=close]');
    }
    if(tablet){
      const panel=host+'#boardInsights',toggle=host+'.insights-toggle';
      assert.ok(await page.$eval(panel,el=>!el.offsetWidth));
      await page.tap(toggle);
      assert.ok(await page.$eval(panel,el=>el.offsetWidth>=240&&el.scrollWidth<=el.clientWidth+1));
      assert.ok(await page.$eval(host+'.column',el=>el.clientWidth>=220&&el.scrollWidth<=el.clientWidth+1));
      await page.tap(host+'aside [data-id=important]');
      assert.equal(await page.$eval(panel+' .stats button b',b=>b.textContent),'0');
      await page.tap(host+'[data-do=removeFilter][data-id=important]');
      assert.equal(await page.$eval(panel+' .stats button b',b=>b.textContent),'11');
      await page.tap(toggle);
      assert.ok(await page.$eval(panel,el=>!el.offsetWidth));
      await page.tap(host+'.tools .filter');
      await page.select(host+'#filterForm select[name=priority]','high');
      assert.match(await page.$eval(host+'.filter-count',el=>el.textContent),/· 0$/);
      await click('dialog [data-do=toggle][data-id=mine]');
      await click('#filterForm [type=submit]');
      assert.equal((await page.$$(host+'.filter-bar button')).length,2);
      await page.tap(host+'[data-do=removeFilter][data-id=priority]');
      assert.match(await page.$eval(host+'.filter-bar strong',el=>el.textContent),/· 11$/);
      await page.tap(host+'[data-do=removeFilter][data-id=mine]');
      assert.equal(await page.$(host+'.filter-bar'),null);
      await page.tap(host+'.tools [data-do=new]');
      assert.ok(await page.$eval(host+'dialog[open] #editor',fits));
      await click('[data-do=close]');
    }else if(portrait){
      await page.$eval(host+'.column',el=>el.scrollTop=120);
      for(const [from,action,to] of [[1,'nextLane',2],[2,'previousLane',1]]){
        await page.tap(host+'.column:nth-child('+from+') [data-do='+action+']');
        await page.waitForFunction(n=>{
          const board=document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('#kanban');
          return Math.abs(board.children[n-1].getBoundingClientRect().left-board.getBoundingClientRect().left)<1;
        },{timeout:3000},to);
      }
      assert.ok(await page.$eval(host+'.column',el=>el.scrollTop>0));
    }
    for(const view of ['list','calendar','day','projects','reports']){
      await page.select(picker,view);
      assert.ok(await page.$eval(host+'.scroll',fits),width+' '+view);
      if(view==='list'){
        if(width===360){
          await page.tap(host+'[data-change=all]');
          assert.ok(await page.$eval(host+'[data-do=assignMany]',b=>!b.disabled&&b.offsetWidth>0));
          assert.ok(await page.$eval(host+'.scroll',fits));
        }
        await page.select(host+'.phone-sort select','priority');
        assert.ok(await page.$eval(host+'.table',fits));
        assert.ok(await page.$eval(host+'.phone-sort select',s=>s.value==='priority'&&s.offsetWidth>0));
      }
      if(view==='calendar'){
        assert.ok(await page.$eval(host+'.cal',fits));
        await page.tap(host+'.calendar-task');
        assert.ok(await page.$eval(host+'dialog[open]',fits));
        await click('[data-do=close]');
      }
    }
    assert.equal(await page.evaluate(()=>testData.writes.length),0);
  }
  console.log('PASS phone and tablet layouts, RTL/LTR column paging, collapsible overview, live filters and six views');
  // Exercise the same embedded bundle against the access-filtered RPC response.
  await page.setViewport({width:1024,height:768,isMobile:true,hasTouch:true});
  await page.goto(origin+'/?view=tasks');
  await page.evaluate(()=>{
    document.body.classList.remove('login-screen');
    document.documentElement.lang=currentLang=window.currentLang='en';
    document.documentElement.dir='ltr';
    const {rows,actor}=testData,first=rows[0],partner=crypto.randomUUID();
    testData.extraPeople=[{id:partner,name:'Partner'}];
    first.project_id=first.task_list_id;
    first.category='Work | Design';
    rows[1].due_date=null;
    const add=values=>rows.push({...first,id:crypto.randomUUID(),...values});
    add({people:[actor,partner,partner],status:'completed',due_date:'2026-03-03',
      started_at:'2026-03-01T00:30:00+03:00',completed_at:'2026-02-28T22:00:00Z'});
    add({status:'completed',priority:'low',completed_at:null,project_id:null});
    add({status:'completed',priority:'low',started_at:'2026-03-03T10:00:00Z',completed_at:'2026-03-03T09:00:00Z'});
    add({people:[],due_date:'2026-03-01',category:null});
    add({can_open_task:false,title:'Inaccessible',category:'Hidden'});
    rows.push({...first});
    return window.testStart();
  });
  await page.waitForSelector(picker);
  await page.select(picker,'reports');
  const metric=kind=>page.$eval(host+'[data-kind="'+kind+'"] strong',el=>el.textContent);
  assert.equal(await metric('total'),'6');
  assert.equal(await metric('completed'),'50%');
  assert.equal(await metric('late'),'17%');
  assert.equal(await metric('cycle'),'30 min');
  assert.equal(await metric('unassigned'),'1');
  assert.equal(await page.$(host+'[data-id=Hidden]'),null);
  assert.equal(await page.$$eval(host+'[data-kind=person]',els=>els.length),2);
  assert.match(await page.$eval(host+'[data-kind=person]:last-child',el=>el.textContent),/Partner.*Done 1/);
  const drill=async(selector,count)=>{
    await click(selector);
    assert.equal(await page.$$eval(host+'.table tbody tr',els=>els.length),count,selector);
    await click('[data-do=backReports]');
    assert.equal(await page.$eval(picker,el=>el.value),'reports');
  };
  await drill('[data-kind=finished][data-id="2026-03"]',2);
  await drill('[data-kind=cycle]',1);
  await drill('[data-kind=late]',1);
  await drill('[data-kind=noCategory]',1);
  await drill('[data-kind=person]:last-child',1);
  await drill('[data-kind=category][data-id="Work | Design"]',4);
  await page.type(host+'#search','test');
  await click('.report-head [data-do=filters]');
  await page.select(host+'#filterForm select[name=priority]','medium');
  await page.select(host+'#filterForm select[name=person]',await page.evaluate(()=>testData.actor));
  await page.$eval(host+'#filterForm [name=from]',el=>el.value='2026-03-04');
  await click('#filterForm [type=submit]');
  assert.equal(await metric('total'),'1');
  await drill('[data-kind=total]',1);
  await drill('[data-kind=project]',1);
  assert.equal(await page.$eval(host+'#search',el=>el.value),'test');
  assert.equal(await page.$eval(host+'.tools [data-change=board]',el=>el.value),'');
  await page.select(host+'.tools [data-change=board]','33333333-3333-4333-8333-333333333333');
  assert.equal(await metric('total'),'1');
  await page.type(host+'#search','xyz');
  assert.equal(await metric('total'),'0');
  assert.equal(await metric('completed'),'—');
  assert.equal(await page.evaluate(()=>testData.writes.length),0);
  console.log('PASS scoped reports, shared tasks, Riyadh completion dates, filter-preserving drill and return');
  // A synthetic server commits, but its first reply never arrives. Its receipt is keyed by request.
  await page.goto(origin+'/?view=tasks');
  await page.evaluate(()=>{
    document.body.classList.remove('login-screen');
    document.documentElement.lang=currentLang=window.currentLang='en';
    document.documentElement.dir='ltr';
    const rpc=supabaseClient.rpc;
    localStorage.removeItem('hr.tasks.layout.'+testData.actor);
    const receipts=new Map();
    Object.assign(testData,{calls:[],commits:0,mode:'lost',uploads:0,failRead:false});
    supabaseClient.storage={from:()=>({upload:async()=>{testData.uploads++;return {error:null}}})};
    supabaseClient.rpc=async(name,{b})=>{
      testData.calls.push(structuredClone(b));
      if(b.op==='read'&&testData.failRead){
        testData.failRead=false;
        return {error:{},status:503};
      }
      if(['me','read'].includes(b.op)){
        const result=await rpc(name,{b});
        if(b.op==='read'){
          if(b.cursor)result.data.tasks=result.data.tasks.slice(1);
          else{result.data.tasks=result.data.tasks.slice(0,1);result.data.next=testData.id}
        }
        return result;
      }
      if(b.op==='prepare')return {data:{ticket:crypto.randomUUID()}};
      if(b.op==='file-plan')return {data:{object:b.targets[0].id+'/'+testData.actor+'/v2-'+b.key+'.txt'}};
      if(testData.mode==='conflict')return {error:{code:'PT409'},status:409};
      if(testData.mode==='denied')return {error:{code:'42501'},status:403};
      if(receipts.has(b.key))return {data:receipts.get(b.key)};
      const data={id:testData.rows[1].id};
      receipts.set(b.key,data);
      testData.commits++;
      if(testData.mode==='lost')return {error:{},status:503};
      if(testData.mode==='refresh')testData.failRead=true;
      return {data};
    };
    return window.testStart();
  });
  const waitFor=selector=>page.waitForSelector(host+selector,{visible:true});
  const savedCalls=op=>page.evaluate(op=>testData.calls.filter(c=>c.op===op),op);
  const launchCreate=async(assigned=false)=>{
    await click('.tools [data-do=new]');
    await page.$eval(host+'#editor [name=title]',el=>el.value='Retry fixture');
    if(assigned)await click('#editor [name=assignee]');
    await click('#editor [type=submit]');
  };
  const retryOnce=async(op,total)=>{
    await waitFor('[data-do=retrySave]');
    const count=(await savedCalls(op)).length;
    await click('[data-do=retrySave]');
    await page.waitForFunction(()=>!document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('dialog[open]'));
    const calls=await savedCalls(op);
    assert.equal(calls.length,count+1);
    assert.deepEqual(calls.at(-1),calls.at(-2));
    assert.equal(await page.evaluate(()=>testData.commits),total);
  };
  await waitFor('article.card');
  assert.equal((await state()).rows,2);
  assert.deepEqual((await savedCalls('read')).map(r=>r.limit),[100,100]);
  const dates=async(start,due)=>page.$eval(host+'#editor',(form,[start,due])=>{
    form.elements.start.value=start;
    form.elements.due.value=due;
    form.elements.start.dispatchEvent(new Event('input',{bubbles:true}));
    form.elements.due.dispatchEvent(new Event('change',{bubbles:true}));
  },[start,due]);
  await click('.tools [data-do=new]');
  await page.$eval(host+'#editor [name=title]',el=>el.value='Check schedule');
  await click('#editor [name=assignee]');
  await dates('2027-01-02','2026-12-31');
  await click('#editor [type=submit]');
  assert.ok(await page.$(host+'#editor'),'Invalid dates should keep the editor open before assignment review');
  assert.match(await page.$eval(host+'#taskDateError',el=>el.innerText),/due date.*start date/i);
  assert.equal((await savedCalls('prepare')).length+(await savedCalls('create')).length,0);
  assert.deepEqual(await page.$eval(host+'#editor',form=>[form.elements.title.value,form.querySelector('[name=assignee]').checked,form.elements.due.min]),['Check schedule',true,'2027-01-02']);
  await dates('2027-01-02','2027-01-02');
  assert.ok(await page.$eval(host+'#editor',form=>form.checkValidity()&&!form.querySelector('#taskDateError').textContent));
  await click('#editor [type=submit]');
  await click('[data-do=revise]');
  await dates('','2026-12-31');
  assert.ok(await page.$eval(host+'#editor',form=>form.checkValidity()&&!form.elements.due.min));
  await click('[data-do=close]');
  await click('[data-do=discard]');
  console.log('PASS reversed dates blocked before review, same-day and optional dates accepted without losing assignments');
  await launchCreate();
  await retryOnce('create',1);
  assert.ok(!(await savedCalls('create'))[0].people);
  await launchCreate(true);
  assert.equal((await savedCalls('confirm')).length,0);
  await click('[data-do=confirm]');
  await retryOnce('confirm',2);
  assert.equal((await savedCalls('prepare')).length,1);
  assert.deepEqual((await savedCalls('prepare'))[0].body.people,[await page.evaluate(()=>testData.actor)]);
  await click('article.card[data-id="44444444-4444-4444-8444-444444444444"]');
  await page.$eval(host+'#upload input',el=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File(['synthetic'],'test.txt',{type:'text/plain'}));
    el.files=transfer.files;
  });
  await click('#upload [type=submit]');
  await waitFor('[data-do=retrySave]');
  await click('[data-do=retrySave]');
  await waitFor('#comment');
  assert.equal(await page.evaluate(()=>testData.uploads),1);
  const links=await savedCalls('file-link');
  assert.equal(links.length,2);
  assert.deepEqual(links[0],links[1]);
  await page.$eval(host+'#comment textarea',el=>el.value='Synthetic update');
  await click('#comment [type=submit]');
  await waitFor('[data-do=checkSave]');
  await click('[data-do=checkSave]');
  await waitFor('.tools [data-do=new]');
  assert.equal((await savedCalls('comment')).length,1);
  assert.equal(await page.evaluate(()=>testData.commits),4);
  console.log('PASS paginated reads, duplicate-safe task, assignment and file retries, refresh-only comment check');
  // Errors below are expected. Keep asserting the exact instrumented failures.
  assert.equal(errors.length,0,errors.join('\n').slice(0,740));
  const expectFailure=async message=>{
    assert.equal(errors.length,1,errors.join('\n').slice(0,740));
    assert.equal(errors.shift().split('\n')[0],'Error: '+message);
  };
  await page.evaluate(()=>testData.mode='refresh');
  await launchCreate();
  await waitFor('[data-do=retry]');
  assert.match(await page.$eval(host+'#app',el=>el.innerText),/Saved\. Tasks could not reload/);
  await expectFailure('saved');
  const creates=(await savedCalls('create')).length;
  await click('[data-do=retry]');
  await waitFor('article.card');
  assert.equal((await savedCalls('create')).length,creates);
  await page.evaluate(()=>testData.mode='conflict');
  await click('article.card[data-id="44444444-4444-4444-8444-444444444444"]');
  await click('dialog [data-do=edit]');
  await click('#editor [type=submit]');
  await waitFor('#toast');
  assert.match(await page.$eval(host+'#toast',el=>el.textContent),/Task changed/);
  await expectFailure('409');
  assert.equal((await savedCalls('edit')).length,1);
  assert.equal(await exists('[data-do=retrySave],dialog[open]'),false);
  await page.evaluate(()=>testData.mode='denied');
  await launchCreate();
  await waitFor('[data-do=retry]');
  await expectFailure('403');
  assert.equal(await exists('a[href*="workspace=1"]'),!retired);
  assert.equal(await exists('article.card,[data-do=retrySave],#editor'),false);
  assert.equal(await page.evaluate(()=>testData.commits),5);
  console.log('PASS failed refresh never repeats a write, conflicts require review and denied access clears data');
  // Keyboard navigation never changes workflow state. Reordering is a personal preference.
  for(const [width,height,lang] of [[1062,804,'en'],[820,1100,'ar'],[390,844,'en'],[360,780,'ar']]){
    await page.setViewport({width,height,isMobile:width<1000,hasTouch:width<1000});
    await page.goto(origin+'/?view=tasks');
    await page.evaluate(lang=>{
      document.body.classList.remove('login-screen');
      document.documentElement.lang=currentLang=window.currentLang=lang;
      document.documentElement.dir=lang==='ar'?'rtl':'ltr';
      localStorage.removeItem('hr.tasks.layout.'+testData.actor);
      const {rows,writes}=testData;
      const base=rows[1];
      rows.splice(0);
      for(let i=0;i<10;i++)rows.push({...base,id:crypto.randomUUID(),title:'Card '+i,position:i,
        people:[],due_date:'2026-02-28',status:i===9?'in_progress':'todo',operate:i!==9,
        files:[{id:crypto.randomUUID(),name:'test.txt',by:testData.actor,time:base.created_at}]});
      const rpc=supabaseClient.rpc;
      supabaseClient.rpc=async(name,{b})=>{
        if(b.op==='prefs'){writes.push(structuredClone(b));return {data:{}}}
        if(b.op==='prepare'){testData.prepared=structuredClone(b.body);return {data:{ticket:crypto.randomUUID()}}}
        if(b.op==='confirm'){testData.confirmed=true;return {data:{id:base.id}}}
        const r=await rpc(name,{b});
        if(b.op==='read'){
          r.data.complete=false;
          r.data.prefs.light=lang==='ar';
          r.data.prefs.columns=[];
        }
        return r;
      };
      return testStart();
    },lang);
    await waitFor('#kanban .card');
    const focused=()=>page.evaluate(()=>{
      const root=document.querySelector('#hrTaskWorkspace').shadowRoot;
      const el=root.activeElement,col=el?.closest('.column');
      if(!col)return null;
      const rect=el.getBoundingClientRect(),board=root.querySelector('#kanban').getBoundingClientRect();
      return {title:el.querySelector('h3')?.textContent,lane:col.dataset.lane,outline:getComputedStyle(el).outlineStyle,
        visible:rect.left>=board.left-2&&rect.right<=board.right+2&&rect.bottom<=board.bottom+2&&
          rect.top>=col.querySelector('.lane').getBoundingClientRect().bottom-1};
    });
    const press=key=>page.keyboard.press(key);
    const forward=lang==='ar'?'ArrowLeft':'ArrowRight',backward=lang==='ar'?'ArrowRight':'ArrowLeft';
    assert.equal(await page.$$eval(host+'#kanban article[tabindex="0"]',els=>els.length),2);
    assert.ok(await page.$$eval(host+'#kanban .column',els=>els.every(c=>c.scrollWidth<=c.clientWidth+1)));
    assert.ok(await page.$$eval(host+'footer .badge',els=>els.every(b=>b.clientHeight<34)));
    const minimumContrast=await page.$eval(host+'#kanban .card',card=>{
      const rgb=color=>color.match(/[\d.]+/g).map(Number);
      const luminance=values=>values.slice(0,3).reduce((sum,x,i)=>{
        const c=x/255;
        return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      },0);
      return Math.min(...[...card.querySelectorAll('footer .badge,h3,.card-people')].map(el=>{
        const style=getComputedStyle(el),fg=luminance(rgb(style.color));
        const below=rgb(getComputedStyle(card).backgroundColor);
        const layers=rgb(style.backgroundColor),alpha=layers[3]??1;
        const bg=luminance(below.map((v,i)=>layers[i]*alpha+v*(1-alpha)));
        return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      }));
    });
    assert.ok(minimumContrast>=4.5,'Card text contrast '+minimumContrast+' at '+width);
    await page.focus(host+'#kanban');
    await press('ArrowDown');
    assert.equal((await focused()).title,'Card 0');
    await press('End');
    assert.deepEqual(await focused(),{lane:'todo',title:'Card 8',outline:'solid',visible:true});
    await press('Home');
    await press('ArrowDown');
    assert.equal((await focused()).title,'Card 1');
    await press('ArrowUp');
    await press(forward);
    assert.equal((await focused()).title,'Card 9');
    assert.equal((await focused()).visible,true,'First card cleared the sticky header at '+width);
    await press('Space');
    await waitFor('dialog[open]');
    assert.equal(await exists('#change'),false);
    await press('Escape');
    await press(forward);
    assert.equal((await focused()).lane,'review');
    await press(backward);
    await press(backward);
    assert.equal((await focused()).title,'Card 0');
    await press('Enter');
    await click('details.context-actions summary');
    await waitFor('#change');
    assert.equal(await exists('#change option[value=completed]'),false);
    assert.equal(await page.$eval(host+'#change [data-do=up]',el=>el.disabled),true);
    assert.equal(await page.$eval(host+'#change [type=submit]',el=>el.disabled),true);
    assert.equal(await page.evaluate(()=>testData.writes.length),0);
    assert.ok(await page.$eval(host+'#change',el=>el.scrollWidth<=el.clientWidth+1&&
      [...el.querySelectorAll('button,select')].every(b=>b.offsetHeight>=44&&b.offsetWidth>=44)));
    if(width<1000)await page.tap(host+'#change [data-do=down]');
    else{await page.focus(host+'#change [data-do=down]');await press('Enter')}
    await page.waitForFunction(()=>/2 (of|من) 9/.test(document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('#change output').textContent));
    assert.deepEqual(await page.evaluate(()=>testData.writes.map(w=>[w.op,Object.keys(w.prefs).includes('lanes')])),[['prefs',false]]);
    await press('Escape');
    await page.waitForFunction(()=>document.querySelector('#hrTaskWorkspace').shadowRoot.activeElement?.matches('article.card'));
    assert.equal((await focused()).title,'Card 0');
    assert.equal((await focused()).visible,true);
    await press('ArrowUp');
    assert.equal((await focused()).title,'Card 1');
    await page.select(picker,'list');
    await click('td [data-do=details]');
    await click('details.context-actions summary');
    await waitFor('#change');
    assert.match(await page.$eval(host+'#change output',e=>e.textContent),/2 (of|من) 9/);
    await press('Escape');
    // A sticky success toast used to intercept Continue for four seconds.
    await click('.tools [data-do=new]');
    await waitFor('#editor');
    await page.type(host+'#editor [name=title]','Template test');
    await click('#editor [name=assignee]');
    const fillList=items=>page.$eval(host+'#editor textarea[name=checklist]',(el,items)=>{
      el.value=items.join('\n');
      el.dispatchEvent(new Event('input',{bubbles:true}));
    },items);
    await fillList(Array(31).fill('Check'));
    await click('#editor [data-do=saveTemplate]');
    assert.match(await page.$eval(host+'#checklistError',el=>el.textContent),/30/);
    assert.equal(await page.evaluate(()=>testData.writes.some(w=>w.prefs?.template)),false);
    await fillList(Array(30).fill('Check'));
    assert.ok(await page.$eval(host+'#editor',form=>form.checkValidity()));
    await fillList(['[x] Inspect','','تسليم']);
    await dates('2026-12-30','2026-12-29');
    assert.match(await page.$eval(host+'#taskDateError',el=>el.innerText),lang==='ar'?/تاريخ الاستحقاق.*تاريخ البدء/:/due date.*start date/i);
    await dates('2026-12-29','2026-12-30');
    await page.click(host+'#editor [data-do=saveTemplate]');
    await waitFor('#templateStatus:not(:empty)');
    assert.match(await page.$eval(host+'#templateStatus',el=>el.textContent),lang==='ar'?/دون إسناد/:/without assignments/);
    assert.equal(await page.evaluate(()=>Object.hasOwn(testData.writes.at(-1).prefs.template,'people')),false);
    const next=host+'#editor [type=submit]';
    if(width<1000)await page.tap(next);
    else await page.click(next);
    await waitFor('[data-do=confirm]');
    await click('[data-do=revise]');
    await click('[data-do=close]');
    await click('[data-do=discard]');
    await click('.tools [data-do=new]');
    await click('#editor [data-do=template]');
    assert.equal(await page.$eval(host+'#editor textarea[name=checklist]',el=>el.value),'Inspect\nتسليم');
    await click('#editor [name=assignee]');
    await dates('2026-12-30','2026-12-29');
    await click('#editor [type=submit]');
    assert.ok(await page.$(host+'#editor [name=assignee]:checked'));
    await dates('2026-12-30','2026-12-31');
    await click('#editor [type=submit]');
    await click('[data-do=confirm]');
    await page.waitForFunction(()=>testData.confirmed);
    const draft=await page.evaluate(()=>testData.prepared);
    assert.deepEqual([draft.op,draft.start,draft.due],['create','2026-12-30','2026-12-31']);
    assert.deepEqual(draft.checklist,[{text:'Inspect',done:false},{text:'تسليم',done:false}]);
  }
  console.log('PASS checklist limits, saved template reuse and corrected assignment dates in both languages');
  console.log('PASS template confirmation leaves Continue usable by mouse and touch in English and Arabic');
  console.log('PASS focused card and dialog return, LTR/RTL keys, touch reorder, read-only and completion restrictions');
  assert.equal(errors.length,0,errors.join('\n').slice(0,740));
 }catch(e){console.error(errors.slice(-6));throw e}
 }finally{await browser.close()}
}
module.exports={offlinePage,origin};
if(require.main===module)run().catch(e=>{console.error(e.stack);process.exitCode=1});
