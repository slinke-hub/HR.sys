// Run after the Vercel build. All fixtures and requests are local.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {parseInvoice} from '../src/invoice.mjs';
import {ledger,report} from '../src/invoice-ledger.mjs';
import X from 'xlsx';

const receipt = 'Invoice date 15/12/2026\nItem: Balloons\nSubtotal 100.00\nVAT 15.00\nGrand Total SAR 115.00\nCash 200.00';
assert.deepEqual(parseInvoice(receipt),{date:'2026-12-15',item:'Balloons',expense:'115.00',department:''});
assert.equal(parseInvoice('الإجمالي قبل الضريبة ١٠٠\nإجمالي الفاتورة ١٬١٥٠٫٧٥ ر.س').expense,'1150.75');
assert.equal(parseInvoice('31/02/2026\nTotal VAT 15.00\nSub-total 50.00').date,'');
for (const text of ['Subtotal 13.00','Total VAT 15.00','Grand Total 13.10\nGrand total 14.00','VAT 15\nChange 50.00']) assert.equal(parseInvoice(text).expense,'');
assert.equal(parseInvoice('التاريخ ١٥ ديسمبر ٢٠٢٦\nالمبلغ المستحق ٣٥٠٫٥٠').date,'2026-12-15');
assert.equal(parseInvoice('إجمالي ضريبة 45.00\nالاجمالي شامل الضريبة\n٣٤٥٫٠٠ ر.س').expense,'345.00');
assert.equal(parseInvoice('Total due: SAR 1,250.00\nCash 1500.00').expense,'1250.00');
assert.equal(parseInvoice('2 Coloured paper A4 50.00').item,'Coloured paper A4');
const departmentOptions=[['Art','آرت'],['Party','بارتي'],['Coffee Corner','ركن القهوة']];
for(const [code,label] of [...departmentOptions,['Art','الفن'],['Party','الحفلات']]){
  assert.equal(parseInvoice('القسم: '+label).department,code);
}
const entries = [
  {id:'1',kind:'funds',day:'2026-12-01',item:'First advance',amount:1000},
  {id:'2',kind:'invoice',day:'2026-12-02',item:'Drawing supplies',department:'Art',amount:49.99},
  {id:'3',kind:'funds',day:'2026-12-04',item:'Advance',amount:100},
  {id:'4',kind:'invoice',day:'2026-12-04',item:'Espresso beans',department:'Coffee Corner',amount:120.01},
  {id:'5',kind:'invoice',day:'2026-12-05',item:'Party decorations',department:'Party',amount:45},
  {id:'6',kind:'invoice',day:'2026-12-06',item:'Acrylic paints',department:'Art',amount:995}
].map((r,i)=>({...r,status:'approved',source:r.kind==='invoice'?'cash':null,posted:r.day,revision:1,code:90+i,owner:String(i),employee:'Example User'}));
const scoped=ledger({manager:true,entries:[{...entries[1],owner:'self'},{...entries[1],owner:'peer'}],
  custody:{role:'custodian',wallets:[{holder:null},{holder:'self'}],counts:[{holder:'peer'}],
    records:[{sender:'peer',recipient:'third'}],closed:[{week:'private'}]}},'self');
assert.equal(scoped.manager,false);
assert.deepEqual(scoped.rows.map(r=>r.owner),['self']);
assert.deepEqual(scoped.custody.wallets,[{holder:'self'}]);
assert.deepEqual([...scoped.custody.counts,...scoped.custody.records,...scoped.custody.closed],[]);
const data=ledger({manager:true,entries});
assert.equal(data.remaining,-11000);
const en=s=>s;
const rows = (wb,i)=>X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[i]],{header:1});
const read = wb=>X.read(X.write(wb,{type:'buffer',bookType:'xlsx'}));
const wb=read(report(X,data,'2026-12-04','2026-12-05',en));
assert.equal(rows(wb,0).length,4);
assert.deepEqual(rows(wb,0)[1].slice(6),[120.01,120.01,1100,930]);
assert.equal(rows(wb,0).at(-1)[7],165.01);
assert.equal(rows(wb,1)[1][4],950.01);
assert.equal(rows(wb,1).at(-1)[4],885);
const own=ledger({manager:false,entries:[{...entries[1],item:'=SUM(5,1)'}]});
const privateReport=read(report(X,own,'2026-12-02','2026-12-02',en));
assert.equal(privateReport.SheetNames.length,1);
assert.equal(privateReport.Sheets.Invoices.B2.t,'s');
assert.equal(rows(privateReport,0)[0].length,8);
assert.equal(report(X,own,'2027-01-01','2027-01-02',en),null);

const mixed=ledger({manager:true,entries:[
  entries[0],
  {...entries[1],posted:null,status:'pending'},
  {...entries[3],source:'personal',posted:'2026-12-09',status:'reimbursed'},
  {...entries[4],source:'card',posted:null},
  {...entries[5],source:'personal',status:'approved',posted:null},
  {...entries[4],status:'void',reversed:'2026-12-12'}
]});
assert.equal(mixed.spent,12001);
assert.equal(mixed.approved,116001);
assert.equal(mixed.cards,4500);
assert.equal(mixed.pending,4999);
assert.equal(mixed.reimbursements,99500);
assert.equal(mixed.remaining,87999);
const paidLater=read(report(X,mixed,'2026-12-09','2026-12-09',en));
assert.equal(rows(paidLater,1)[1][4],955);
assert.equal(rows(paidLater,1).at(-1)[4],834.99);
assert.equal(rows(read(report(X,mixed,'2026-12-12','2026-12-12',en)),1).at(-1)[4],879.99);

assert.equal(mixed.reserved,4999);
assert.equal(mixed.available,83000);
assert.equal(rows(paidLater,2).at(-1)[1],830);
const live=amount=>ledger({manager:true,entries:[entries[0],{...entries[1],amount,status:'pending',posted:null}]});
assert.equal(live(700).level,'healthy');
assert.equal(live(700.01).level,'low');
assert.equal(live(900).level,'low');
assert.equal(live(900.01).level,'critical');
assert.equal(live(1200).available,-20000);
const root=resolve(import.meta.dirname,'../www-vercel');
const html=await readFile(resolve(root,'index.html'),'utf8');
assert.ok(html.indexOf('js/expenses.js?')>0 && html.indexOf('js/expenses.js?')<html.indexOf('js/app.js?'));
assert.ok(!html.includes('data-view="expenses"') && html.includes('data-view="expenses_beta"'));
const styles=html.match(/<link [^>]*href="css\/[^"]+"[^>]*>/g).join('\n');
const scripts=['vendor/xlsx.full.min','vendor/tesseract/tesseract.min','document-ocr','expenses'].map(s=>'<script src="/js/'+s+'.js"></script>').join('');
const server=createServer(async(req,res)=>{
  const url=req.url.split('?')[0];
  if(url==='/') res.setHeader('Content-Security-Policy',html.match(/Content-Security-Policy" content="([^"]+)/)[1]);
  if(url==='/') return res.end('<!doctype html><html data-theme="dark"><head><meta charset="utf-8">'+styles+'</head><body style="display:block;overflow:auto;padding:12px;background:var(--bg-app)"><div id="viewContainer" class="view-container"><div id="expenseInvoices"></div></div>'+scripts+'</body></html>');
  const path=resolve(root,'.'+url);
  try {
    if(!path.startsWith(root+sep)) throw Error();
    const buf=await readFile(path);
    res.setHeader('Content-Type',url.endsWith('.css')?'text/css':url.endsWith('.js')?'application/javascript':'application/octet-stream');
    res.end(buf);
  } catch {res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
let browser;
try {
  browser=await puppeteer.launch({headless:true});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(6000);
  const origin='http://127.0.0.1:'+server.address().port;
  await page.setRequestInterception(true);
  page.on('request',req=>req.url().startsWith(origin)||/^(data|blob):/.test(req.url())?req.continue():req.abort());
  await page.setViewport({width:1220,height:940});
  await page.goto(origin);
  await page.evaluate(entries=>{
    window.records=entries;
    window.pendingReceipt={...records.pop(),amount:350,status:'pending',posted:null};
    Object.assign(records[4],{status:'approved',source:'personal',posted:null});
    Object.assign(records[1],{status:'approved',source:'card',posted:null});
    window.ops=[];
    window.demo=(manager,lang)=>ExpensesV2.mount(document.querySelector('#expenseInvoices'),{
      channel:()=>({on(event,opts,callback){window.nudge=callback;return this;},subscribe(cb){window.signalStatus=cb;cb('SUBSCRIBED');}}),
      removeChannel(){window.nudge=null;},
      rpc:async(name,args)=>{
      if(name==='expense_overview') return {data:{manager,entries:manager?records:records.slice(1,2)}};
      ops.push([name,args]);
      return {data:'saved'};
    }},lang,'synthetic');
    window.addReceipt=async(clear)=>{
      const c=document.createElement('canvas'); c.width=1000;c.height=630;
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle='black';ctx.font='44px Arial';
      if(clear==='partial') {
        ['Invoice date 15/12/2026','Grand Total SAR 245.00'].forEach((s,i)=>ctx.fillText(s,45,95+90*i));
      } else if(clear==='arabic') {
        ctx.direction='rtl';ctx.font='46px Arial';
        ['فاتورة ضريبية','التاريخ 15/12/2026','الصنف: مستلزمات الحفلات','المبلغ المستحق 350.00'].forEach((s,i)=>ctx.fillText(s,930,100+95*i));
      } else if(clear==='table') {
        ctx.fillStyle='#777';ctx.font='31px Arial';
        ['STORE RECEIPT','Date: 15 Dec 2026','Qty  Description    Price','2     Coloured paper A4    50.00','Subtotal     SAR 100.00','VAT 15%     SAR 15.00','Total Amount (incl. VAT)   SAR 115.00'].forEach((s,i)=>ctx.fillText(s,45,70+75*i));
      } else if(clear) ['Invoice date 15/12/2026','Item: Balloons','Subtotal 100.00','VAT 15.00','Grand Total SAR 115.00'].forEach((s,i)=>ctx.fillText(s,45,100+95*i));
      const blob=await new Promise(done=>c.toBlob(done));
      const transfer=new DataTransfer();
      transfer.items.add(new File([blob],'demo.png',{type:'image/png'}));
      const input=document.querySelector('[type=file]');
      input.files=transfer.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    };
    demo(true,'en');
  },entries);
  const wait=s=>page.waitForSelector(s,{visible:true});
  await wait('article');
  assert.equal(await page.$$eval('article',els=>els.length),3);
  assert.ok(await page.$$eval('.ex-filters label',els=>els.every(el=>el.clientHeight<50 && el.scrollWidth<=el.clientWidth+1)));
  await page.waitForSelector('[data-mode="live"]');
  await page.evaluate(()=>{records.push(pendingReceipt);nudge();});
  await page.waitForFunction(()=>document.querySelector('.ex-totals').textContent.includes('629.99'));
  await wait('.ex-change');
  assert.match(await page.$eval('.ex-change',e=>e.textContent),/New cash reservation/);
  if(process.env.EXPENSE_QA) await page.screenshot({path:process.env.EXPENSE_QA+'.png'});
  await page.evaluate(()=>signalStatus('CHANNEL_ERROR'));
  await wait('[data-mode="periodic"]');
  await page.evaluate(()=>{records[5].amount=995;signalStatus('SUBSCRIBED');});
  await wait('[data-level=critical]');
  await wait('.ex-low');
  await page.click('button[aria-label="Edit invoice"]');
  await wait('dialog input');
  assert.equal(await page.$eval('dialog [name=amount]',el=>el.value),'995');
  await page.type('dialog [name=item]',' QA');
  await page.evaluate(()=>{records[5].amount=800;nudge();});
  await wait('[data-level=low]');
  assert.match(await page.$eval('dialog [name=item]',el=>el.value),/ QA$/);
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===1);
  await page.click('article button[aria-label="Delete"]');
  await wait('dialog [type=submit]');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===2);
  for(const kind of ['table','partial','arabic']){
    await page.evaluate(k=>addReceipt(k),kind);
    await page.waitForSelector('dialog form,dialog .ex-blue',{timeout:50000});
    const title=await page.$eval('dialog h2',el=>el.textContent);
    if(!await page.$('dialog form')) await page.click('dialog .ex-blue');
    await wait('dialog form');
    const fields=await page.$$eval('dialog input',a=>a.map(i=>i.value));
    console.log(kind,title,fields);
    if(kind==='table') assert.deepEqual(fields,['2026-12-15','Coloured paper A4','115.00']);
    if(kind==='partial') assert.deepEqual(fields,['2026-12-15','','245.00']);
    if(kind==='arabic') assert.deepEqual(fields,['2026-12-15','مستلزمات الحفلات','350.00']);
    assert.equal(title,'New invoice');
    await page.keyboard.press('Escape');
  }
  await page.evaluate(()=>addReceipt(true));
  await page.waitForSelector('dialog form,dialog.ex-error,dialog .ex-blue',{timeout:45000});
  if(!await page.$('dialog form')) await page.click('dialog .ex-blue');
  await wait('dialog form');
  const scanned=await page.$$eval('dialog input',a=>a.map(i=>i.value));
  console.log('Synthetic image OCR',scanned,errors);
  assert.deepEqual(scanned,['2026-12-15','Balloons','115.00']);
  await page.select('dialog [name=department]','Party');
  await page.select('dialog [name=source]','cash');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===3);
  assert.ok(await page.evaluate(()=>ops[2][1].payload.image.length>200));
  await page.evaluate(()=>addReceipt(false));
  await page.waitForSelector('dialog[aria-label="Invoice needs manual entry"]',{timeout:45000});
  await page.click('dialog .ex-blue');
  await wait('dialog form img');
  await page.keyboard.press('Escape');
  // Capture the final binary files and the isolated print frame without opening
  // the operating system's printer chooser in a headless run.
  await page.evaluate(()=>{
    const create=URL.createObjectURL.bind(URL);
    const blobs=new Map();
    URL.createObjectURL=file=>{const url=create(file);blobs.set(url,file);return url;};
    HTMLAnchorElement.prototype.click=function(){
      const reader=new FileReader();
      reader.onload=()=>{window.exported={name:this.download,bytes:reader.result.split(',')[1]};};
      reader.readAsDataURL(blobs.get(this.href));
    };
    const append=document.body.append.bind(document.body);
    document.body.append=(...nodes)=>{
      append(...nodes);
      for(const frame of nodes) if(frame.tagName==='IFRAME'){
        frame.contentWindow.print=()=>{
          window.exported={printed:Array.from(frame.contentDocument.images,i=>i.naturalWidth)};
          frame.contentWindow.dispatchEvent(new Event('afterprint'));
        };
      }
    };
  });
  async function exportFile(format,from,to,suffix=''){
    await page.evaluate(()=>{window.exported=null;document.querySelector('.ex-actions button').click();});
    await wait('dialog .ex-report');
    await page.evaluate((from,to)=>{
      document.querySelector('dialog input[name=from]').value=from;
      document.querySelector('dialog input[name=to]').value=to;
    },from,to);
    await page.click('dialog [value="'+format+'"]');
    await page.waitForFunction(()=>window.exported||document.querySelector('dialog [role=alert]'),{timeout:25000});
    const result=await page.evaluate(()=>window.exported||document.querySelector('dialog [role=alert]').textContent);
    if(typeof result==='string') throw Error(result);
    if(format==='print') return result.printed;
    assert.equal(result.name,'Expenses_'+from+'_'+to+'.'+format);
    const bytes=Buffer.from(result.bytes,'base64');
    if(process.env.EXPENSE_QA) await writeFile(process.env.EXPENSE_QA+suffix+'.'+format,bytes);
    return bytes;
  }
  const excel=await exportFile('xlsx','2026-12-04','2026-12-05');
  const formatted=X.read(excel,{cellStyles:true});
  assert.equal(formatted.SheetNames.length,3);
  assert.equal(rows(formatted,0).length,4);
  assert.deepEqual(rows(formatted,0).slice(1,3).map(r=>r[2]),['Coffee Corner','Party']);
  assert.equal(formatted.Sheets.Invoices.G2.v,120.01);
  assert.equal(formatted.Sheets.Invoices.G2.t,'n');
  assert.equal(formatted.Sheets.Invoices.A2.w,'2026-12-04');
  const archive=X.CFB.read(excel,{type:'buffer'});
  const xml=file=>Buffer.from(X.CFB.find(archive,'/xl/'+file).content).toString();
  assert.match(xml('styles.xml'),/<b\/>/);
  assert.match(xml('styles.xml'),/style="thin"/);
  assert.equal((xml('worksheets/sheet1.xml').match(/<c r="/g)||[]).length,40);
  assert.notEqual(formatted.Sheets.Invoices.F2.s.fgColor.rgb,formatted.Sheets.Invoices.F3.s.fgColor.rgb);
  if(process.env.EXPENSE_QA) await exportFile('xlsx','2026-12-01','2026-12-06');
  const pdf=await exportFile('pdf','2026-12-01','2026-12-06');
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert.deepEqual(await exportFile('print','2026-12-01','2026-12-06'),[2380,2380]);
  console.log('PASS: styled Excel, PDF and print dispatch');
  await page.evaluate(()=>document.querySelectorAll('.ex-actions button')[1].click());
  await wait('dialog form');
  await page.type('[name=item]','Manual');
  await page.type('[name=amount]','7.80');
  await page.select('[name=department]','Art');
  await page.select('dialog [name=source]','personal');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===4);
  assert.equal(await page.evaluate(()=>ops[3][1].payload.item),'Manual');
  assert.equal(await page.evaluate(()=>ops[3][1].payload.source),'personal');
  await page.click('article .ex-link');
  await wait('dialog footer button.ex-blue');
  await page.click('dialog footer button.ex-blue');
  await wait('dialog [type=submit]');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===5);
  assert.equal(await page.evaluate(()=>ops[4][1].operation),'approve');
  await page.evaluate(()=>document.querySelectorAll('article .ex-link')[1].click());
  await wait('dialog footer button.ex-blue');
  await page.click('dialog footer button.ex-blue');
  await wait('dialog [name=note]');
  await page.type('dialog [name=note]','Test paid');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===6);
  assert.equal(await page.evaluate(()=>ops[5][1].operation),'reimburse');
  assert.equal(await page.evaluate(()=>ops[5][1].payload.note),'Test paid');
  for (const [index,action] of [[0,'reject'],[1,'void']]) {
    await page.evaluate(i=>document.querySelectorAll('article .ex-link')[i].click(),index);
    await wait('dialog footer button');
    await page.click('dialog footer button');
    await wait('dialog [name=note]');
    await page.type('dialog [name=note]','Test reason');
    await page.click('dialog [type=submit]');
    await page.waitForFunction(n=>ops.length===n,{},7+index);
    assert.equal(await page.evaluate(()=>ops.at(-1)[1].operation),action);
  }
  await page.setViewport({width:390,height:850});
  await page.evaluate(()=>{document.documentElement.dir='rtl';demo(true,'ar');});
  await wait('.ex-cash');
  assert.ok(await page.$eval('.ex-page',el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(await page.$$eval('.ex-options select[aria-label="القسم"] option',opts=>opts.slice(1).map(o=>[o.value,o.textContent])),departmentOptions);
  const arBook=X.read(await exportFile('xlsx','2026-12-01','2026-12-06','-departments-ar'),{cellStyles:true});
  const arSheet=arBook.Sheets[arBook.SheetNames[0]];
  assert.deepEqual(['C2','C3','C4'].map(ref=>arSheet[ref].v),['آرت','ركن القهوة','بارتي']);
  assert.deepEqual(['C2','C3','C4'].map(ref=>arSheet[ref].s.fgColor.rgb.slice(-6)),['EDE6FF','FBE3F0','FFE8D3']);
  if(process.env.EXPENSE_QA) {
    await exportFile('pdf','2026-12-01','2026-12-06','-departments-ar');
    await page.screenshot({path:process.env.EXPENSE_QA+'-cash-ar.png'});
  }
  await page.evaluate(()=>demo(false,'ar'));
  await wait('.ex-private');
  if(process.env.EXPENSE_QA) await page.screenshot({path:process.env.EXPENSE_QA+'-ar.png'});
  assert.ok(await page.evaluate(()=>!document.querySelector('.ex-balance,article [aria-label="حذف"],article [aria-label="تعديل الفاتورة"]') && document.querySelector('.ex-page').scrollWidth<=document.querySelector('.ex-page').clientWidth+1));
  const employeeBook=X.read(await exportFile('xlsx','2026-12-01','2026-12-06','-ar'));
  assert.equal(employeeBook.SheetNames.length,1);
  assert.equal(rows(employeeBook,0)[0].length,8);
  const arabic=await exportFile('pdf','2026-12-01','2026-12-06','-ar');
  assert.ok(arabic.length>10000);
  for(const manager of [false,true]){
    for(const lang of ['ar','en']){
      await page.evaluate((m,l)=>{document.documentElement.dir=l==='ar'?'rtl':'ltr';demo(m,l);},manager,lang);
      await wait('.ex-options');
      for(const width of [320,390,540,736,800,980,1100,1440]){
        await page.setViewport({width,height:900});
        for(const active of [false,true]){
          if(active) await page.type('.ex-search input','a');
          const metrics=await page.evaluate(()=>{
            const filters=document.querySelector('.ex-filters');
            const dates=[...filters.querySelectorAll('[type=date]')].map(el=>el.getBoundingClientRect().width);
            return {dates,overflow:filters.scrollWidth-filters.clientWidth};
          });
          assert.ok(metrics.overflow<=1 && Math.min(...metrics.dates)>=142,JSON.stringify({manager,lang,width,active,metrics}));
          if(active) await page.click('.ex-tools button:first-child');
        }
      }
      if(!manager && lang==='en' && process.env.EXPENSE_QA) await page.screenshot({path:process.env.EXPENSE_QA+'-employee.png'});
    }
  }
  await page.evaluate(()=>{
    const sample=records[1];
    for(let i=0;i<48;i++) records.push({...sample,id:'mock'+i,item:'أوراق طباعة ملونة · Paper and packaging supplies '+i});
    demo(true,'ar');
  });
  await wait('.ex-cash');
  const longPdf=await exportFile('pdf','2026-12-01','2026-12-06','-multi');
  assert.ok((longPdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>3);
  // Role-specific V3 controls, modal payloads and exported transfer values.
  await page.evaluate(()=>{
    window.mockCash=(role,lang='en')=>{
      const manager=role==='management',mine='self';
      const wallet={holder:mine,code:9001,received:10000,distributed:6000,reserved:0,spent:0,available:4000};
      const reserve={holder:null,received:10000,distributed:10000,reserved:0,spent:0,available:0};
      const target=(code,flow)=>({person:'Example Employee',account:'id'+code,code,flow});
      const record={id:'test',fromName:'Pending Manager',sender:'other',recipient:mine,fromCode:9010,toCode:9001,flow:'issue',amount:1000,day:'2026-12-02',status:'pending'};
      const custody={role,week:'2026-11-29',end:'2026-12-05',due:true,version:12,blocked:0,linked:[],frozen:[],
        records:role==='custodian'?[record,{...record,id:'old',fromName:'Confirmed Manager',sender:'former',fromCode:9011,status:'accepted'}]:[record],counts:[{holder:mine,confirmed:true,balance:4000,code:9001,counted:4000}],closed:[],
        targets:role==='management'?[target(9002,'issue')]:role==='custodian'?[target(9003,'allocate'),target(9004,'allocate'),target(9005,'allocate'),target(9010,'deposit')]:[target(9001,'return')],
        wallets:manager?[reserve,wallet]:[wallet]};
      document.documentElement.dir=lang==='ar'?'rtl':'ltr';
      ExpensesV2.mount(document.querySelector('#expenseInvoices'),{rpc:async(name,args)=>{
        if(name==='expense_overview')return {data:{manager,entries:manager?records.slice(0,5):[],custody}};
        window.lastOp=args;return {data:'ok'};
      }},lang,mine);
    };
    mockCash('management');
  });
  const submitCash=async(op)=>{
    await page.click('.ec-form button[type=submit]');
    await page.waitForFunction(op=>window.lastOp?.operation===op&&!document.querySelector('dialog'),{},op);
    return page.evaluate(()=>{const payload=lastOp.payload;window.lastOp=null;return payload;});
  };
  await wait('.ec-wallet');
  await page.click('.ec-targets button');
  await wait('.ec-form');
  await page.type('.ec-form [name=amount]','10000');
  const sent=await submitCash('send');
  assert.deepEqual([sent.flow,sent.recipient,sent.amount,sent.fresh],['issue','id9002','10000','true']);
  await page.click('.ec-week button.ex-blue');
  await page.type('.ec-form [name=amount]','0');
  assert.equal((await submitCash('close')).version,12);
  const v3=X.read(await exportFile('xlsx','2026-11-29','2026-12-05','-v3'));
  assert.equal(v3.Sheets['Cash handovers'].G2.v,1000);
  assert.equal(v3.Sheets['Weekly closing'].F2.v,4000);
  const weeklyPdf=await exportFile('pdf','2026-11-29','2026-12-05','-v3');
  assert.ok(weeklyPdf.length>10000);
  await page.evaluate(()=>mockCash('custodian'));
  await wait('.ec-targets');
  assert.equal(await page.$$eval('.ec-targets button.ex-blue',nodes=>nodes.length),3);
  assert.equal(await page.$('.ec-week button.ex-blue'),null);
  assert.deepEqual(await page.$$eval('.ec-stats span',items=>items.map(i=>i.innerText)),['Received','Handed out','Remaining']);
  assert.equal(await page.$('.ex-balance, .ex-team'),null);
  assert.equal(await page.$$eval('.ec-week button',items=>items.length),1);
  assert.match(await page.$eval('.ec-request',n=>n.innerText),/Pending Manager/);
  assert.equal(await page.$eval('.ec-issuers bdi',n=>n.textContent),'Confirmed Manager · MQ-9011');
  assert.equal(await page.$$eval('.ec-issuers bdi',items=>items.length),1);
  if(process.env.EXPENSE_QA) await page.screenshot({path:process.env.EXPENSE_QA+'-custody.png'});
  await page.click('.ec-targets button');
  await page.type('.ec-form [name=amount]','500');
  assert.equal((await submitCash('send')).flow,'allocate');
  await page.evaluate(()=>mockCash('recipient'));
  await wait('.ec-request');
  assert.equal(await page.$('.ex-balance'),null);
  await page.click('.ec-request .ex-blue');
  await page.click('.ec-form input[type=checkbox]');
  assert.equal((await submitCash('accept')).id,'test');
  await page.click('.ec-request .ex-red');
  await page.type('.ec-form [name=note]','Count mismatch');
  assert.equal((await submitCash('decline')).note,'Count mismatch');
  await page.click('.ec-targets button');
  await page.type('.ec-form [name=amount]','100');
  assert.equal((await submitCash('send')).flow,'return');
  for(const role of ['recipient','management','custodian']){
    for(const lang of ['ar','en']){
      await page.evaluate((r,l)=>mockCash(r,l),role,lang);
      await wait('.ec-wallet');
      for(const width of [320,390,768,1440]){
        await page.setViewport({width,height:880});
        assert.ok(await page.$eval('.ec-panel',n=>n.scrollWidth<=n.clientWidth+1),role+' '+lang+' '+width);
        if(width===390&&lang==='ar'&&role==='recipient'&&process.env.EXPENSE_QA)await page.screenshot({path:process.env.EXPENSE_QA+'-recipient.png'});
      }
    }
  }
  console.log('PASS: management, confirmations, returns, weekly reports and bilingual custody layouts');
  assert.deepEqual(errors,[]);
  console.log('PASS: invoice parsing, Excel, reservations, change events, reconnect, draft retention, real OCR, dialogs and Arabic mobile');
} finally {
  await browser?.close();
  server.close();
}
