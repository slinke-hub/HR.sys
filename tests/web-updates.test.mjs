import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import puppeteer from 'puppeteer';
import {buildWebRelease} from '../scripts/build-web-release.mjs';
import {config} from '../vercel.mjs';

const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
async function fixture(label) {
  const root = await mkdtemp(join(tmpdir(),'hr-web-release-'));
  try {
    await mkdir(join(root,'js'));
    const html = '<!doctype html><meta name="referrer" content="strict-origin-when-cross-origin">' +
      '<script defer src="runtime-config.js"></script><script defer src="js/app.js?v=unchanged"></script>' +
      '<body><textarea></textarea><dialog>Test</dialog></body>';
    await writeFile(join(root,'index.html'),html);
    await writeFile(join(root,'sw.js'),worker);
    await writeFile(join(root,'runtime-config.js'),'/* fixture */');
    await writeFile(join(root,'js/app.js'),'window.label=' + JSON.stringify(label) +
      '; if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js?v=2026100801");');
    const release = await buildWebRelease(root);
    const files = new Map();
    for (const file of ['index.html','js/web-updates.js','sw.js','js/app.js','runtime-config.js','release.json']) {
      files.set('/'+file,await readFile(join(root,file),'utf8'));
    }
    files.set('/',files.get('/index.html'));
    return {release,files};
  } finally { await rm(root,{recursive:true,force:true}); }
}
const first=await fixture('first'), next=await fixture('next');

test('content changes rotate shell, worker and script URLs even without manual bumps', async()=>{
  assert.equal((await fixture('first')).release,first.release);
  assert.notEqual(first.release,next.release);
  const script = site=>site.files.get('/').match(/js\/app\.js[^"]+/)[0].replaceAll('&amp;','&');
  assert.notEqual(script(first),script(next));
  for (const site of [first,next]) {
    assert.ok(site.files.get('/sw.js').includes(script(site)));
    assert.ok(site.files.get('/sw.js').includes(site.release));
    assert.equal(JSON.parse(site.files.get('/release.json')).release,site.release);
  }
  for (const path of ['/','/index.html','/release.json','/sw.js']) {
    assert.ok(config.routes.some(r=>new RegExp(r.src).test(path) && r.headers['Cache-Control']?.includes('no-store')));
  }
});

test('real browser upgrades in place, preserves work, and restores the matching offline shell',async t=>{
  let site=first, releaseRequests=0, hold;
  const server=createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path==='/upload') {hold=()=>res.end('ok');return;}
    if(path==='/release.json') releaseRequests++;
    const mime = path.endsWith('.js')?'application/javascript':path.endsWith('.json')?'application/json':
      path.endsWith('.css')?'text/css':'text/html';
    res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});
    res.end(site.files.get(path)||'');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const browser=await puppeteer.launch({headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  const url='http://127.0.0.1:'+server.address().port+'/?view=tasks';
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  // Let load and controllerchange finish their initial release checks before going online again.
  await page.waitForNetworkIdle({concurrency:0,idleTime:500});
  await page.evaluate(async()=>{
    await caches.open('unrelated-cache');
    sessionStorage.setItem('synthetic','retained');
    document.querySelector('textarea').value='unfinished';
    document.querySelector('textarea').dispatchEvent(new Event('input',{bubbles:true}));
    const now=Date.now;
    Date.now=()=>now()+20000;
  });
  site=next;
  const wake=()=>page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await wake();
  await page.waitForFunction(async release=>(await caches.keys()).some(k=>k.endsWith(release)),{},next.release);
  await page.waitForFunction(async()=>!(await caches.keys()).some(k=>k.endsWith('web-'+document.querySelector('meta[name=hr-release]').content)));
  assert.equal(await page.$eval('textarea',el=>el.value),'unfinished');
  await page.evaluate(()=>{
    document.querySelector('textarea').remove();
    document.querySelector('dialog').showModal();
  });
  const checked = async()=>{
    const before=releaseRequests;
    await wake();
    await page.waitForFunction(()=>new Promise(resolve=>setTimeout(()=>resolve(true),200)));
    assert.ok(releaseRequests>before);
    assert.equal(await page.evaluate(()=>window.label),'first');
  };
  await checked();
  await page.evaluate(()=>{
    document.querySelector('dialog').close();
    window.upload=fetch('/upload',{method:'POST',body:'synthetic'});
  });
  await checked();
  assert.ok(hold);
  hold();
  await page.evaluate(()=>window.upload.then(()=>true));
  await page.waitForFunction(()=>window.label==='next',{timeout:18000});
  assert.equal(page.url(),url);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('synthetic')),'retained');
  assert.ok(await page.evaluate(async()=>(await caches.keys()).includes('unrelated-cache')));
  assert.ok(await page.evaluate(async()=>!(await caches.match('/release.json'))));
  await page.setOfflineMode(true);
  await page.reload();
  await page.waitForFunction(()=>window.label==='next');
  const offlineCount=releaseRequests;
  await wake();
  assert.equal(releaseRequests,offlineCount);
  assert.deepEqual(errors,[]);
});

test('without a worker, resume checks the live HTML and rejects a partial deployment',async t=>{
  const browser=await puppeteer.launch({headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.evaluateOnNewDocument(()=>{
    Object.defineProperty(navigator,'serviceWorker',{value:undefined});
    const now=Date.now;
    let offset=0;
    Date.now=()=>now()+offset;
    window.advance=()=>{offset+=20000;};
  });
  // Use an isolated origin with a synthetic app that does not attempt registration.
  await page.setRequestInterception(true);
  let site=first, marker=first, navigations=0, checks=0;
  page.on('request',request=>{
    const path=new URL(request.url()).pathname;
    if (request.isNavigationRequest()) navigations++;
    if (path==='/release.json') checks++;
    const response=(path==='/release.json'?marker:site).files.get(path);
    request.respond({status:response?200:404,contentType:path.endsWith('.js')?'application/javascript':
      path.endsWith('.json')?'application/json':'text/html',body:path==='/js/app.js'?response.split(';')[0]:response||''});
  });
  const url='http://update.test/?view=dashboard';
  await page.goto(url,{waitUntil:'networkidle0'});
  assert.equal(checks,1);
  marker=next;
  const resume=()=>page.evaluate(()=>{advance();window.dispatchEvent(new Event('focus'));});
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/index.html')),resume()]);
  await page.waitForNetworkIdle();
  assert.equal(navigations,1);
  assert.equal(await page.evaluate(()=>window.label),'first');
  site=next;
  await Promise.all([page.waitForNavigation(),resume()]);
  assert.equal(await page.evaluate(()=>window.label),'next');
  await page.waitForNetworkIdle();
  assert.equal(navigations,2);
});
