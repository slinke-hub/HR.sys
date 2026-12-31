'use strict';
const puppeteer=require('puppeteer'),assert=require('node:assert/strict');
const {offlinePage,origin}=require('./task-workspace-parity.browser.cjs');

async function run(){
 const browser=await puppeteer.launch({headless:true,pipe:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
 const errors=[];
 try{
  for(const ar of [false,true]){
   const p=await offlinePage(browser,errors),h='#hrTaskWorkspace >>> ';
   p.setDefaultTimeout(6000);
   await p.setViewport(ar?{width:390,height:844}:{width:1380,height:900});
   await p.goto(origin+'/?view=tasks',{timeout:20000});
   await p.evaluate(ar=>{
     document.body.classList.remove('login-screen');
     document.documentElement.lang=currentLang=window.currentLang=ar?'ar':'en';
     document.documentElement.dir=ar?'rtl':'ltr';
     const d=testData,row=d.rows[1];d.ar=ar;
     row.status='in_progress';
     row.description='Review (https://example.test/a_(b)?a=1&b=2). مرفق www.example.test، javascript:alert(1) <img src=x> https://fake@example.test';
     row.comments=[{text:'See https://example.test/report!',by:d.actor,time:'2026-03-03T13:00:00Z'}];
     d.moves=[];
     const rpc=supabaseClient.rpc;
     supabaseClient.rpc=async(name,args)=>{
       const b=args.b;
       if(b?.op==='prefs')return {data:{}};
       if(b?.op==='move'){d.moves.push(b);row.status=b.status;return {data:{id:row.id}}}
       return rpc(name,args)
     };
     Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async v=>{if(d.deny)throw Error('Denied');d.copied=v}}});
     return testStart()
   },ar);
   const card='article.card[data-id^="44444444"]',select='select[data-change=status][data-id^="44444444"]';
   const click=async sel=>{await p.waitForSelector(h+sel);await p.$eval(h+sel,e=>e.click())};
   const prompt=async()=>{
     await p.waitForSelector(h+'#completion',{visible:true});
     assert.equal(await p.$eval(h+'#completion [type=submit]',e=>e.disabled),true);
     assert.equal(await p.evaluate(()=>testData.moves.length),0);
   };
   const cancel=async()=>{
     await click('#completion [data-do=close]');
     await p.waitForSelector(h+'#popup[open]',{hidden:true});
     assert.deepEqual(await p.evaluate(()=>[testData.moves.length,testData.rows[1].status]),[0,'in_progress']);
   };
   await p.waitForSelector(h+'[data-change=view]');
   await p.select(h+'[data-change=view]','board');
   await p.waitForSelector(h+card);
   await p.evaluate(card=>{
     const root=document.querySelector('#hrTaskWorkspace').shadowRoot,dt=new DataTransfer();
     const fire=(target,type)=>target.dispatchEvent(new DragEvent(type,{dataTransfer:dt,composed:true,bubbles:true,cancelable:true}));
     fire(root.querySelector(card),'dragstart');
     fire(root.querySelector('.column[data-lane=completed]'),'drop');
   },card);
   await prompt();
   await p.keyboard.type('   ');
   await prompt();
   await p.keyboard.press('Escape');
   await p.waitForSelector(h+'#popup[open]',{hidden:true});
   await click(card);
   const links=await p.$$eval(h+'.task-instructions a',aa=>aa.map(a=>[a.href,a.target,a.rel]));
   const href='https://example.test/a_(b)?a=1&b=2';
   assert.deepEqual(links,[href,'https://www.example.test/'].map(url=>[url,'_blank','noopener noreferrer']));
   assert.equal(await p.$(h+'.task-instructions img'),null);
   await click('.task-instructions .task-copy-link');
   assert.equal(await p.evaluate(()=>{testData.deny=true;return testData.copied}),href);
   await click('.comment-body .task-copy-link');
   assert.deepEqual(await p.$eval(h+'.comment-body input',e=>[e.value,e.readOnly,e.selectionEnd===e.value.length]),['https://example.test/report',true,true]);
   await p.select(h+'#change select[name=lane]','completed');
   await click('#change [type=submit]');
   await prompt();
   await cancel();
   await click(card);
   await click('[data-do=finishNow]');
   await prompt();
   await cancel();
   await p.select(h+'[data-change=view]','list');
   await p.waitForSelector(h+select);
   await p.select(h+select,'completed');
   await prompt();
   await cancel();
   assert.equal(await p.$eval(h+select,e=>e.value),'in_progress');
   await p.select(h+select,'completed');
   await prompt();
   const note=ar?'تمت المراجعة':'Reviewed the plan';
   await p.keyboard.sendCharacter('  '+note+'  ');
   const address='https://example.test/result?one=1&two=2';
   await click('.tm-completion-link button:first-child');
   await p.keyboard.sendCharacter('javascript:alert(1)');
   await click('.tm-completion-link button:last-child');
   assert.equal(await p.$eval(h+'#completion [type=submit]',e=>e.disabled),true);
   await p.$eval(h+'.tm-completion-link input',(e,url)=>{e.value=url;e.dispatchEvent(new Event('input',{bubbles:true}))},address);
   await click('.tm-completion-link button:last-child');
   assert.equal(await p.$eval(h+'#completion textarea',e=>e.value),note+'\n'+address);
   await click('#completion [type=submit]');
   await p.waitForFunction(()=>testData.moves.length);
   const moves=await p.evaluate(()=>testData.moves);
   assert.equal(moves.length,1);
   assert.equal(moves[0].status,'completed');
   assert.equal(moves[0].targets.length,1);
   assert.equal(moves[0].targets[0].summary,note+'\n'+address);
   assert.match(moves[0].targets[0].id,/^44444444/);
   await p.close();
   console.log('PASS drag, details, list, cancel, summary and safe links',ar?'Arabic phone':'English desktop');
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
