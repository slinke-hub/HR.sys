'use strict';
const puppeteer=require('puppeteer'),assert=require('node:assert/strict');
const {offlinePage,origin}=require('./task-workspace-parity.browser.cjs');

async function run(){
 const browser=await puppeteer.launch({headless:true,pipe:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
 const errors=[];
 try{
  for(const ar of [false,true]){
   const p=await offlinePage(browser,errors),h='#hrTaskWorkspace >>> ';
   p.setDefaultTimeout(8000);
   await p.setViewport(ar?{width:390,height:844}:{width:1380,height:900});
   await p.goto(origin+'/?view=tasks',{timeout:20000});
   const ids=await p.evaluate(async ar=>{
     document.body.classList.remove('login-screen');
     document.documentElement.lang=currentLang=window.currentLang=ar?'ar':'en';
     document.documentElement.dir=ar?'rtl':'ltr';
     const d=testData,base=d.rows[1],rows=d.rows;
     localStorage.removeItem('hr.tasks.layout.'+d.actor);
     d.ar=ar;
     const date=n=>'2026-03-'+String(n).padStart(2,'0')+'T12:00:00Z';
     const make=(title,n,status='todo')=>({...base,id:crypto.randomUUID(),title,status,created_at:date(n),position:n,events:[]});
     const edited=make('A edited',1),newest=make('Z last created',4),arrived=make('Y moved',2,'in_progress'),other=make('B other',3,'in_progress');
     edited.updated_at=date(28);
     edited.events.push({event:'COMMENT_ADDED',time:date(28)});
     arrived.events.push({event:'TASK_STATUS_CHANGED',to:'in_progress',time:date(5)});
     rows.splice(0,rows.length,edited,newest,arrived,other);
     const rpc=supabaseClient.rpc;
     let prefs={order:{[other.id]:0,[arrived.id]:1}},day=6;
     supabaseClient.rpc=async(name,args)=>{
       const b=args.b;
       if(b?.op==='prefs'){prefs=structuredClone(b.prefs);return {data:{}}}
       if(b?.op==='create'){
         const row=make(b.title,day++,b.status);
         rows.push(row);d.created=row.id;
         return {data:{id:row.id}}
       }
       if(b?.op==='move'){
         const row=rows.find(r=>r.id===b.targets[0].id);
         row.status=b.status;
         row.events.push({event:'TASK_STATUS_CHANGED',to:b.status,time:date(day++)});
         return {data:{id:row.id}}
       }
       const r=await rpc(name,args);
       if(b?.op==='read')Object.assign(r.data.prefs,prefs);
       return r
     };
     await testStart();
     return rows.map(r=>r.id)
   },ar);
   const [edited,newest,arrived,other]=ids;
   const lane=id=>'.column[data-lane="'+id+'"] article.card';
   const order=async(sel,expected)=>{
     await p.waitForSelector(h+sel+'[data-id="'+expected[0]+'"]');
     assert.deepEqual(await p.$$eval(h+sel,items=>items.map(i=>i.dataset.id)),expected);
   };
   const click=async sel=>{await p.waitForSelector(h+sel);await p.$eval(h+sel,e=>e.click())};
   const view=async name=>p.select(h+'[data-change=view]',name);
   const drag=async (id,to)=>p.evaluate(({id,to})=>{
     const root=document.querySelector('#hrTaskWorkspace').shadowRoot,dt=new DataTransfer();
     const fire=(target,type)=>target.dispatchEvent(new DragEvent(type,{dataTransfer:dt,clientY:3000,composed:true,bubbles:true,cancelable:true}));
     fire(root.querySelector('article.card[data-id="'+id+'"]'),'dragstart');
     fire(root.querySelector('.column[data-lane="'+to+'"]'),'drop');
   },{id,to});
   await order(lane('todo'),[newest,edited]);
   await order(lane('in_progress'),[arrived,other]);
   await drag(edited,'in_progress');
   await order(lane('in_progress'),[edited,arrived,other]);
   await drag(edited,'in_progress');
   await order(lane('in_progress'),[arrived,other,edited]);
   await view('list');
   const list='tbody [data-change=pick]';
   await order(list,[edited,arrived,newest,other]);
   await click('thead [data-do=sort][data-id=title]');
   await order(list,[edited,other,arrived,newest]);
   await p.select(h+'select[data-change=status][data-id="'+newest+'"]','in_progress');
   await order(list,[newest,edited,arrived,other]);
   await view('board');
   await order(lane('in_progress'),[newest,arrived,other,edited]);
   await click('.tools [data-do=new]');
   await p.type(h+'#editor [name=title]','ZZ fresh');
   await click('#editor [type=submit]');
   await p.waitForFunction(()=>testData.created);
   const created=await p.evaluate(()=>testData.created);
   await order(lane('todo'),[created]);
   await view('list');
   await order(list,[created,newest,edited,arrived,other]);
   await click('[data-do=advanced]');
   await p.waitForSelector(h+'.simple-row[data-row]');
   assert.deepEqual(await p.$$eval(h+'.simple-row[data-row]',rows=>rows.map(r=>r.dataset.row)),[created,newest,edited,arrived,other]);
   await p.close();
   console.log('PASS newest-first creation, stage changes, saved manual order, list and board',ar?'Arabic mobile':'English desktop');
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
