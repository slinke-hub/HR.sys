'use strict';
const puppeteer=require('puppeteer'),assert=require('node:assert/strict');
const {offlinePage,origin}=require('./task-workspace-parity.browser.cjs');

async function run(){
 const browser=await puppeteer.launch({headless:true,pipe:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
 const errors=[];
 try{
  for(const ar of [false,true]){
   const p=await offlinePage(browser,errors),h='#hrTaskWorkspace >>> ';
   p.setDefaultTimeout(6500);
   await p.setViewport(ar?{width:360,height:800}:{width:1380,height:900});
   await p.goto(origin+'/?view=tasks',{timeout:20000});
   await p.evaluate(ar=>{
     document.body.classList.remove('login-screen');
     document.documentElement.lang=currentLang=window.currentLang=ar?'ar':'en';
     document.documentElement.dir=ar?'rtl':'ltr';
     const d=testData;
     d.ar=ar;d.calls=[];
     localStorage.removeItem('hr.tasks.layout.'+d.actor);
     for(const row of d.rows)row.web_links=[];
     d.rows.push({...d.rows[1],id:crypto.randomUUID(),manage:false,operate:false,web_links:['https://readonly.test/']});
     d.rows.push({...d.rows[1],id:crypto.randomUUID(),manage:false,edit_list:true});
     const rpc=supabaseClient.rpc;
     supabaseClient.rpc=async(name,args)=>{
       const b=args.b;
       if(b?.op==='prefs')return {data:{}};
       if(['create','edit','list-edit','links'].includes(b?.op)){
         d.calls.push(structuredClone(b));
         const row=b.op==='create'?{...d.rows[1],id:crypto.randomUUID(),title:b.title}:d.rows.find(t=>t.id===(b.id||b.targets[0].id));
         row.web_links=b.web_links;
         if(b.op==='create')d.rows.push(row);
         return {data:{id:row.id}}
       }
       return rpc(name,args)
     };
     Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async v=>{d.copied=v}}});
     return testStart()
   },ar);
   const click=async sel=>{await p.waitForSelector(h+sel);await p.$eval(h+sel,e=>e.click())};
   const closed=()=>p.waitForSelector(h+'#popup[open]',{hidden:true});
   const put=async value=>p.$eval(h+'.tm-link-rows>div:last-child input',(input,text)=>{
     input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}))
   },value);
   const card=async i=>click('article.card[data-id="'+await p.evaluate(i=>testData.rows[i].id,i)+'"]');
   const url='https://example.test/report?a=1&b=2',second='https://www.example.test/';
   await click('.tools [data-do=new]');
   await p.type(h+'#editor [name=title]','Test links');
   await click('.tm-link-add');
   for(const value of ['javascript:alert(1)','file:///docs','https://user@example.test','https://x.test/ x']){
     await put(value);
     assert.equal(await p.$eval(h+'#editor',f=>f.checkValidity()),false);
   }
   await put(url);
   await click('.tm-link-add');
   await put(url);
   assert.equal(await p.$eval(h+'#editor',f=>f.checkValidity()),false);
   await put('www.example.test');
   await click('#editor [type=submit]');await closed();
   assert.deepEqual(await p.evaluate(()=>testData.calls[0].web_links),[url,second]);
   await card(4);
   assert.deepEqual(await p.$$eval(h+'.tm-shared-links a',a=>a.map(x=>x.href)),[url,second]);
   await click('.tm-shared-links .task-copy-link');
   assert.equal(await p.evaluate(()=>testData.copied),url);
   await click('[data-do=edit]');
   await click('.tm-link-rows button');
   await click('#editor [type=submit]');await closed();
   assert.deepEqual(await p.evaluate(()=>testData.calls[1].web_links),[second]);
   await card(1);await click('[data-do=manageLinks]');await put(url);
   await click('#taskLinks [type=submit]');
   await p.waitForSelector(h+'.tm-shared-links a');
   const write=await p.evaluate(()=>testData.calls[2]);
   assert.equal(write.op,'links');assert.deepEqual(write.web_links,[url]);
   assert.ok(write.version&&!write.status&&!write.title);
   assert.ok(await p.$eval(h+'.tm-shared-links',e=>e.scrollWidth<=e.clientWidth+1));
   await click('[data-do=manageLinks]');await put('https://unsaved.test');
   await click('[data-do=linksBack]');await click('[data-do=close]');await closed();
   assert.equal(await p.evaluate(()=>testData.calls.length),3);
   await card(2);
   assert.ok(await p.$(h+'.tm-shared-links a'));
   assert.equal(await p.$(h+'[data-do=manageLinks]'),null);
   await click('[data-do=close]');await closed();
   await card(3);await click('[data-do=listEdit]');await click('.tm-link-add');await put(url);
   await click('#listEdit [type=submit]');await closed();
   assert.deepEqual(await p.evaluate(()=>testData.calls[3].web_links),[url]);
   await card(0);await click('[data-action=edit]');
   await p.waitForSelector('#editTaskModal.active .tm-link-add');
   await p.click('#editTaskModal .tm-link-add');await p.keyboard.type(url);
   await p.evaluate(()=>window.handleEditTaskSubmit({preventDefault(){}}));
   assert.deepEqual(await p.evaluate(()=>testData.legacyEdit.p_patch),{web_links:[url]});
   await p.close();
   console.log('PASS shared links in create, edit, details, list and legacy editors',ar?'Arabic mobile':'English desktop');
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
