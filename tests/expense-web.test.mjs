// Run after the Vercel build. All fixtures and requests are local.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {parseInvoice} from '../src/invoice.mjs';
import {ledger,report} from '../src/invoice-ledger.mjs';
import X from 'xlsx';

const receipt = 'Invoice date 15/12/2026\nItem: Balloons\nSubtotal 100.00\nVAT 15.00\nGrand Total SAR 115.00\nCash 200.00';
assert.deepEqual(parseInvoice(receipt),{date:'2026-12-15',item:'Balloons',expense:'115.00',department:''});
assert.equal(parseInvoice('الإجمالي قبل الضريبة ١٠٠\nإجمالي الفاتورة ١٬١٥٠٫٧٥ ر.س').expense,'1150.75');
assert.equal(parseInvoice('31/02/2026\nTotal VAT 15.00\nSub-total 50.00').date,'');
for (const text of ['Subtotal 13.00','Total VAT 15.00','Grand Total 13.10\nGrand total 14.00','VAT 15\nChange 50.00']) assert.equal(parseInvoice(text).expense,'');
const entries = [
  {id:'1',kind:'funds',day:'2026-12-01',item:'First advance',amount:1000},
  {id:'2',kind:'invoice',day:'2026-12-02',item:'Drawing supplies',department:'Art',amount:49.99},
  {id:'3',kind:'funds',day:'2026-12-04',item:'Advance',amount:100},
  {id:'4',kind:'invoice',day:'2026-12-04',item:'Espresso beans',department:'Coffee Corner',amount:120.01},
  {id:'5',kind:'invoice',day:'2026-12-05',item:'Party decorations',department:'Party',amount:45},
  {id:'6',kind:'invoice',day:'2026-12-06',item:'Acrylic paints',department:'Art',amount:995}
].map((r,i)=>({...r,revision:1,code:90+i,owner:String(i),employee:'Example User'}));
const data=ledger({manager:true,entries});
assert.equal(data.remaining,-11000);
const en=s=>s;
const rows = (wb,i)=>X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[i]],{header:1});
const read = wb=>X.read(X.write(wb,{type:'buffer',bookType:'xlsx'}));
const wb=read(report(X,data,'2026-12-04','2026-12-05',en));
assert.equal(rows(wb,0).length,4);
assert.deepEqual(rows(wb,0)[1].slice(4),[1100,120.01,930]);
assert.equal(rows(wb,0).at(-1)[5],165.01);
assert.equal(rows(wb,1)[1][4],950.01);
assert.equal(rows(wb,1).at(-1)[4],885);
const own=ledger({manager:false,entries:[{...entries[1],item:'=SUM(5,1)'}]});
const privateReport=read(report(X,own,'2026-12-02','2026-12-02',en));
assert.equal(privateReport.SheetNames.length,1);
assert.equal(privateReport.Sheets.Invoices.B2.t,'s');
assert.equal(rows(privateReport,0)[0].length,5);
assert.equal(report(X,own,'2027-01-01','2027-01-02',en),null);

const root=resolve(import.meta.dirname,'../www-vercel');
const html=await readFile(resolve(root,'index.html'),'utf8');
assert.ok(html.indexOf('js/expenses.js?')>0 && html.indexOf('js/expenses.js?')<html.indexOf('js/app.js?'));
const styles=html.match(/<link [^>]*href="css\/[^"]+"[^>]*>/g).join('\n');
const scripts=['vendor/xlsx.full.min','vendor/tesseract/tesseract.min','document-ocr','expenses'].map(s=>'<script src="/js/'+s+'.js"></script>').join('');
const server=createServer(async(req,res)=>{
  const url=req.url.split('?')[0];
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
    window.ops=[];
    window.demo=(manager,lang)=>ExpensesV2.mount(document.querySelector('#expenseInvoices'),{rpc:async(name,args)=>{
      if(name==='expense_ledger') return {data:{manager,entries:manager?records:records.slice(1,2)}};
      ops.push([name,args]);
      return {data:'saved'};
    }},lang,'synthetic');
    window.addReceipt=async(clear)=>{
      const c=document.createElement('canvas'); c.width=1000;c.height=630;
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle='black';ctx.font='44px Arial';
      if(clear) ['Invoice date 15/12/2026','Item: Balloons','Subtotal 100.00','VAT 15.00','Grand Total SAR 115.00'].forEach((s,i)=>ctx.fillText(s,45,100+95*i));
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
  assert.equal(await page.$$eval('article',els=>els.length),4);
  if(process.env.EXPENSE_QA) await page.screenshot({path:process.env.EXPENSE_QA+'.png'});
  await page.click('button[aria-label="Edit invoice"]');
  await wait('dialog input');
  assert.equal(await page.$eval('dialog [name=amount]',el=>el.value),'995');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===1);
  await page.click('article button[aria-label="Delete"]');
  await wait('dialog [type=submit]');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===2);
  await page.evaluate(()=>addReceipt(true));
  await page.waitForSelector('dialog form,dialog.ex-error,dialog .ex-blue',{timeout:45000});
  if(!await page.$('dialog form')) await page.click('dialog .ex-blue');
  await wait('dialog form');
  const scanned=await page.$$eval('dialog input',a=>a.map(i=>i.value));
  console.log('Synthetic image OCR',scanned,errors);
  assert.deepEqual(scanned,['2026-12-15','Balloons','115.00']);
  await page.select('dialog [name=department]','Party');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===3);
  assert.ok(await page.evaluate(()=>ops[2][1].payload.image.length>200));
  await page.evaluate(()=>addReceipt(false));
  await page.waitForSelector('dialog[aria-label="Invoice needs manual entry"]',{timeout:45000});
  await page.click('dialog .ex-blue');
  await wait('dialog form img');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>document.querySelector('.ex-actions button').click());
  await wait('dialog form');
  await page.evaluate(()=>{
    window.XLSX.writeFile=(book,name)=>{window.exported=[name,book.SheetNames.length];};
    document.querySelector('dialog input[name=from]').value='2026-12-04';
    document.querySelector('dialog input[name=to]').value='2026-12-05';
  });
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>window.exported);
  assert.deepEqual(await page.evaluate(()=>window.exported),['Expenses_2026-12-04_2026-12-05.xlsx',2]);
  await page.evaluate(()=>document.querySelectorAll('.ex-actions button')[1].click());
  await wait('dialog form');
  await page.type('[name=item]','Manual');
  await page.type('[name=amount]','7.80');
  await page.select('[name=department]','Art');
  await page.click('dialog [type=submit]');
  await page.waitForFunction(()=>ops.length===4);
  assert.equal(await page.evaluate(()=>ops[3][1].payload.item),'Manual');
  await page.setViewport({width:390,height:850});
  await page.evaluate(()=>{document.documentElement.dir='rtl';demo(false,'ar');});
  await wait('.ex-private');
  if(process.env.EXPENSE_QA) await page.screenshot({path:process.env.EXPENSE_QA+'-ar.png'});
  assert.ok(await page.evaluate(()=>!document.querySelector('.ex-balance') && document.querySelector('.ex-page').scrollWidth<=document.querySelector('.ex-page').clientWidth+1));
  assert.deepEqual(errors,[]);
  console.log('PASS: invoice parsing, Excel, shared balance, permissions UI, real OCR, dialogs and Arabic mobile');
} finally {
  await browser?.close();
  server.close();
}
