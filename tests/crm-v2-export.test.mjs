// Exercise the web toolbar with all production styles and the bundled Excel writer.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';
import { compileCrmWeb } from '../scripts/build-crm-web.mjs';
import { dayOf, shiftDay } from '../src/crm-v2/sales.mjs';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'outputs/crm-v2');
await mkdir(out,{recursive:true});
const read = name => readFile(resolve(root,name),'utf8');
const styles = Array.from((await read('index.html')).matchAll(/href="(css\/[^"?]+\.css)/g), m=>m[1]);
assert.ok(styles.includes('css/variables.css') && styles.includes('css/workspace.css'));
const assets = await compileCrmWeb();
const browser = await puppeteer.launch({headless:true});
try {
  const page = await browser.newPage();
  await page.setOfflineMode(true);
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html data-theme="dark"><body><main class="main-content"><div id="viewContainer" class="view-container"><div id="crm-react-root" class="crm-react-root"></div></div></main></body></html>');
  for (const file of styles) await page.addStyleTag({content:await read(file)});
  await page.addStyleTag({content:assets.css.text});
  await page.addScriptTag({content:await read('js/vendor/xlsx.full.min.js')});
  await page.addScriptTag({content:assets.js.text});
  const today = dayOf(new Date());
  await page.evaluate(today=>{
    window.showCRMDealModal=()=>window.newDeals++;
    window.newDeals=0;
    window.files=[];
    // Keep workbooks in memory and read the actual serialized .xlsx back.
    XLSX.writeFile=(book,name)=>{
      const bytes=XLSX.write(book,{type:'array',bookType:'xlsx'});
      const copy=XLSX.read(bytes,{type:'array'});
      files.push({name,rows:XLSX.utils.sheet_to_json(copy.Sheets[copy.SheetNames[0]],{defval:''})});
    };
    const dates=[today,'2024-02-28T20:59:59Z','2024-02-28T21:00:00Z','2024-02-29T20:59:59Z','2024-02-29T21:00:00Z',null];
    window.render=(lang,canExportCrmDeals=true)=>{
      document.documentElement.dir=lang==='ar'?'rtl':'ltr';
      MogamCrmDashboard.mount(document.getElementById('crm-react-root'), {
        lang,canExportCrmDeals,canInteractCrm:true,canEditDeal:true,canViewFinancials:false,
        profile:{id:'viewer'},deals:dates.map((created_at,id)=>({
          id:'d'+id,title:'Sample '+id,stage:'NEGOTIATION',created_at,amount:9876543
        }))
      });
    };
    render('en');
  },today);
  const primary='[data-crm-new-deal]';
  await page.waitForSelector(primary,{visible:true});
  const header=async(name)=>{
    const el=await page.$('.v2-heading');
    await el.screenshot({path:resolve(out,name+'.png')});
    return page.$eval('[data-crm-new-deal]',button=>{
      const s=getComputedStyle(button);
      return [s.backgroundColor,s.color,getComputedStyle(button.querySelector('svg')).color,button.clientHeight];
    });
  };
  const open=async()=>{
    await page.click('.v2-download');
    await page.waitForSelector('.v2-export[open]',{visible:true});
  };
  const submit='.v2-export button[type=submit]';
  const choose=key=>page.click('[data-interval="'+key+'"]');
  const range=()=>page.$$eval('.v2-export input[type=date]',els=>els.map(el=>el.value));
  const setDay=async(field,value)=>{
    await page.$eval('.v2-export [name='+field+']',(el,val)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,val);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    },value);
  };
  const disabled=()=>page.$eval(submit,btn=>btn.disabled);
  const saved=()=>page.evaluate(()=>files.at(-1));
  const contrast=([bg,fg,icon])=>{
    assert.equal(fg,icon);
    const luminance=color=>color.match(/\d+/g).slice(0,3).map(n=>n/255)
      .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
      .reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
    const [a,b]=[luminance(bg),luminance(fg)].sort((x,y)=>x-y);
    assert.ok((b+.05)/(a+.05)>=4.5,'Insufficient contrast '+bg+' '+fg);
  };
  for(const [width,theme,lang] of [[1280,'dark','en'],[390,'light','en'],[360,'dark','ar'],[1024,'light','ar']]){
    await page.setViewport({width,height:760});
    await page.evaluate((theme,lang)=>{document.documentElement.dataset.theme=theme;render(lang);},theme,lang);
    await page.waitForSelector('.crm-v2:lang('+lang+')');
    const name='toolbar-'+theme+'-'+lang;
    const colors=await header(name);
    console.log(name,colors);
    contrast(colors);
    assert.ok(await page.$eval('.v2-tools',el=>el.scrollWidth<=el.clientWidth+1));
    await page.click(primary);
    await open();
    await choose('all');
    await page.screenshot({path:resolve(out,'interval-'+theme+'-'+lang+'.png')});
    assert.ok(await page.$eval('.v2-export',el=>el.scrollWidth<=el.clientWidth+1));
    contrast(await page.$eval(submit,b=>[getComputedStyle(b).backgroundColor,getComputedStyle(b).color,getComputedStyle(b.querySelector('svg')).color]));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.v2-export',{hidden:true});
    assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('v2-download')),true);
  }
  assert.equal(await page.evaluate(()=>newDeals),4);
  await open();
  const first=today.slice(0,7)+'-01', last=shiftDay(first,-1);
  for(const [key,from,to] of [['month',first,today],['today',today,today],['week',shiftDay(today,-6),today],
    ['recent',shiftDay(today,-29),today],['previous',last.slice(0,7)+'-01',last],['all','2024-02-28',today]]){
    await choose(key);
    assert.deepEqual(await range(),[from,to]);
  }
  await setDay('from','2024-02-29');
  await setDay('to','2024-02-28');
  assert.ok(await disabled());
  await setDay('to',shiftDay(today,1));
  assert.ok(await disabled());
  await setDay('to','');
  assert.ok(await disabled());
  await setDay('to','2024-02-29');
  assert.equal(await disabled(),false);
  await page.click(submit);
  const arabic=await saved();
  assert.equal(arabic.name,'crm-deals-2024-02-29-to-2024-02-29.xlsx');
  assert.deepEqual(arabic.rows.map(row=>row['معرّف الصفقة']),['d2','d3']);
  assert.ok(arabic.rows.every(row=>row['الحالة']==='المناقشة' && row['المبلغ (ر.س)']===''));
  await page.evaluate(()=>render('en'));
  await page.waitForSelector('.crm-v2:lang(en)');
  await page.type('.v2-search input','Sample 2');
  await open();
  await choose('today');
  assert.ok(await disabled());
  await choose('all');
  assert.equal(await page.$eval('.v2-export-count strong',el=>el.innerText),'1');
  await page.click(submit);
  assert.deepEqual((await saved()).rows.map(row=>row['Deal ID']),['d2']);
  await open();
  await choose('all');
  await page.click('.v2-export-filter input');
  await page.click(submit);
  assert.equal((await saved()).rows.length,5);
  await open();
  await page.evaluate(()=>render('en',false));
  await page.waitForSelector('.v2-export',{hidden:true});
  assert.equal(await page.$('.v2-download'),null);
  assert.equal(await page.evaluate(()=>files.length),3);
  assert.deepEqual(errors,[]);
  console.log('PASS rendered toolbar, Excel round trip, Arabic and English, custom dates, Riyadh boundaries, filters, permissions');
} finally {await browser.close();}
