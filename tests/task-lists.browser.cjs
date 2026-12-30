'use strict';
// Exercise the production bundle against an offline, synthetic V1 + V2 response.
const assert=require('node:assert/strict'),puppeteer=require('puppeteer');
const {offlinePage,origin}=require('./task-workspace-parity.browser.cjs');
async function test(){
 const browser=await puppeteer.launch({headless:true,pipe:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
 for(const ar of [false,true]){
 const errors=[],p=await offlinePage(browser,errors);
 await p.setViewport({width:ar?360:1240,height:800});
 await p.goto(origin+'/?view=tasks');
 await p.evaluate(async ar=>{
  currentLang=window.currentLang=ar?'ar':'en';
  document.documentElement.dir=ar?'rtl':'ltr';
  const d=testData,other=crypto.randomUUID(),list=d.rows[0].task_list_id;
  d.extraPeople=[{id:other,name:ar?'اختبار':'Test colleague'}];
  const rpc=supabaseClient.rpc;
  d.lists=[{id:list,name:'V1 <Shared>',own:true,level:'owner',members:{},add:true}];
  d.calls=[];
  d.rows[0].own_watchers=[other];
  d.rows[1].task_list_id=list;
  // Simulate a missing entry in the host cache.
  db.fetchTaskLists=async()=>[];
  supabaseClient.rpc=async(name,args)=>{
   const b=args.b;
   if(b.op==='me')return rpc(name,args);
   if(b.op==='read'){
    const {data}=await rpc(name,args);
    data.prefs={layout:'list'};data.lists=d.lists;data.sharePeople=[other];
    data.listCards=[{id:'locked',title:'Locked',task_list_id:list,created_by:d.actor}];
    return {data:structuredClone(data)};
   }
   d.calls.push(b);
   if(b.op==='list-save'){
    const id=crypto.randomUUID();
    d.lists.push({id,name:b.name,own:true,level:'owner',add:true,members:b.members});
    return {data:{id}};
   }
   if(b.op==='watchers'||b.op==='create')return {data:{id:d.id}};
   throw Error('Unexpected write');
  };
  await testStart();
 },ar);
 const h='#hrTaskWorkspace >>> ',wait=s=>p.waitForSelector(h+s),click=s=>p.$eval(h+s,e=>e.click());
 const act=k=>click('[data-do='+k+']');
 const settle=()=>p.waitForFunction(()=>!document.querySelector('#hrTaskWorkspace').shadowRoot.querySelector('dialog[open],[aria-busy=true]'));
 await wait('[data-do=lists]');await act('lists');
 assert.equal(await p.$eval(h+'.list-row small',e=>e.innerText.endsWith('3')),true);
 await click('.list-row [data-do=listScope]');
 assert.equal((await p.$$(h+'[data-row]')).length,3);
 assert.equal(await p.$(h+'[data-row=locked] button'),null);
 await act('details');await act('watchers');
 assert.ok(await p.$(h+'#watchers [name=watcher]:checked'));
 await click('#watchers [name=watcher]');await click('#watchers button[type=submit]');await settle();
 assert.deepEqual(await p.evaluate(()=>testData.calls[0].watchers),[]);
 await act('lists');await act('sharing');
 await p.type(h+'[name=label]','New list');
 await p.select(h+'#sharing select','editor');
 await click('#sharing [type=submit]');await settle();
 assert.equal(await p.evaluate(()=>Object.values(testData.calls[1].members)[0]),'editor');
 await act('new');await p.type(h+'#editor [name=title]','New task');
 await click('.watch-box summary');await click('#editor [name=watcher]');
 assert.equal(await p.$(h+'[name=assignee]:checked'),null);
 assert.ok(await p.$eval(h+'dialog',e=>e.scrollWidth<=e.clientWidth+1));
 await click('#editor [type=submit]');await settle();
 assert.ok(await p.evaluate(()=>{const b=testData.calls[2];return b.op==='create'&&b.list===testData.lists[1].id&&b.watchers[0]===testData.extraPeople[0].id&&!b.people}));
 assert.deepEqual(errors,[]);await p.close();
 console.log('PASS list visibility, V1 links, role selection and independent watchers',ar?'Arabic phone':'English desktop');
 }
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
