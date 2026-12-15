import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import puppeteer from 'puppeteer';
import { groupDeals, stages, visibleStage, stageLabel, destinations } from '../src/crm-v2/pipeline.mjs';
import '../scripts/preview-crm-v2.mjs';

const root = resolve(import.meta.dirname,'..');
const path = file => resolve(root,'outputs/crm-v2',file);
const app = await readFile(resolve(root,'js/app.js'),'utf8');
const expected = ['LEAD','QUALIFICATION','DISCUSSION','WON','LOST'];
assert.deepEqual(stages,expected);
const snapshot = ['LEAD','CONTACTED','PITCH','PROPOSAL','PRESENTATION','NEGOTIATION','DISCUSSION','WON','LOST','FUTURE'];
const rows = snapshot.map(stage=>Object.freeze({stage}));
const {groups, review} = groupDeals(rows);
assert.deepEqual([...groups.values()].map(group=>group.length),[1,1,5,1,1]);
assert.equal(review[0].stage,'FUTURE');
assert.deepEqual(rows.map(d=>d.stage), snapshot);
assert.equal(visibleStage(' contacted '),'QUALIFICATION');
assert.deepEqual(destinations('WON'),[]);
assert.deepEqual(destinations('LOST'),[]);
assert.deepEqual(destinations('NEGOTIATION'),['QUALIFICATION','WON','LOST']);
assert.deepEqual(destinations('DISCUSSION'),['QUALIFICATION','WON','LOST']);
for (const raw of ['LEAD','QUALIFICATION','DISCUSSION','PITCH','PROPOSAL','NEGOTIATION']) assert.ok(destinations(raw).includes('LOST'));
for (const raw of ['PITCH','PROPOSAL','PRESENTATION','NEGOTIATION','DISCUSSION']) {
  assert.ok(destinations(raw).includes('QUALIFICATION'));
  assert.ok(!destinations(raw).includes('LEAD'));
}
const pipeline = {stages,visibleStage,stageLabel,destinations};
const block = (start,end) => {
  const i=app.indexOf(start), j=app.indexOf(end,i+1);
  assert(i>=0 && j>i);
  return app.slice(i,j);
};
const calls=[];
const fields = new Map();
const ctx={
  MogamCrmDashboard:{pipeline}, viewSessionEpoch:1, currentLang:'en', document:{getElementById(id){
    if(!fields.has(id)) fields.set(id,{classList:{add(){}},querySelector:()=>null});
    return fields.get(id);
  }}, escapeHTML:value=>value, taskDetailText:(en,ar)=>ctx.currentLang==='ar'?ar:en,
  showToast:()=>{}, t:key=>key, window:{
    requireFeature:()=>true, openCrmPresentationRequest:(kind,id,args)=>calls.push([kind,id,args?.advanceToNegotiation]),
    prepareCrmOrderModal:async(id,old)=>calls.push(['order',id,old]),
    hrDomainServices:{deals:{changeStage:async(id,target)=>{calls.push(['stage',id,target]);return {success:true};}}}
  }
};
runInNewContext(block('const crmWebPipeline =','window.saveDealWorkflowStage =')+
  block('window.dropDeal = async','window.closeLostReasonModal ='),ctx);
for (const raw of snapshot.slice(0,-1)) {
  ctx.renderDealLifecycle({stage:raw});
  const html=fields.get('dealLifecycleStepper').innerHTML;
  assert.equal(html.match(/<button /g).length,5);
  assert.equal(html.match(/aria-current="step"/g).length,1);
  assert.doesNotMatch(html,/Presentation|Negotiation|Pitch/i);
}
const move=ctx.window.requestCrmWebMove;
assert.equal((await move('1','LEAD','WON')).success,false);
assert.equal((await move('1','NEGOTIATION','DISCUSSION')).success,false);
assert.equal((await move('1','DISCUSSION','NEGOTIATION')).success,false);
assert.equal(calls.length,0);
assert.equal((await move('1','DISCUSSION','WON')).reason,'won_details_required');
assert.deepEqual(calls.pop(),['order','1','DISCUSSION']);
assert.equal((await move('1','LEAD','LOST')).reason,'lost_details_required');
assert.equal(fields.get('lostOldStage').value,'LEAD');
assert.equal((await move('1','QUALIFICATION','DISCUSSION')).success,true);
assert.deepEqual(calls,[['stage','1','DISCUSSION'],['QUOTE_PROPOSAL','1',true]]);
assert.equal((await move('1','DISCUSSION','SUBMIT_DOCUMENTS')).reason,'documents_opened');
assert.equal((await move('1','NEGOTIATION','WON')).reason,'won_details_required');
assert.equal((await move('1','NEGOTIATION','LOST')).reason,'lost_details_required');
assert.equal(fields.get('lostOldStage').value,'NEGOTIATION');
assert.deepEqual(calls,[['stage','1','DISCUSSION'],['QUOTE_PROPOSAL','1',true],['QUOTE_PROPOSAL','1',true],['order','1','NEGOTIATION']]);
ctx.window.requireFeature=()=>false;
assert.equal((await move('1','LEAD','QUALIFICATION')).reason,'feature_disabled');
assert.equal(calls.length,4);
ctx.window.requireFeature=()=>true;
ctx.window.hrDomainServices.deals.changeStage=async()=>({success:false});
assert.equal((await move('1','QUALIFICATION','DISCUSSION')).reason,'save_failed');
ctx.window.hrDomainServices.deals.changeStage=async()=>{ctx.viewSessionEpoch++;return {success:true};};
assert.equal((await move('1','QUALIFICATION','DISCUSSION')).reason,'session_changed');
assert.equal(calls.length,4);
console.log('PASS projection, lifecycle, document and closing workflows, permissions');

const browser=await puppeteer.launch({headless:true});
try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request',request=>request.url().startsWith('file:') ? request.continue() : request.abort());
  await page.setViewport({width:1440,height:900});
  await page.goto(pathToFileURL(path('CRM-V2.html')).href);
  await page.waitForSelector('#deal-card-0',{timeout:4000});
  const count=selector=>page.$$eval(selector,els=>els.length);
  const labels=()=>page.$$eval('.v2-lane h2',els=>els.map(el=>el.textContent));
  const snapshotUI=async(name)=>{
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:path(name+'.png')});
  };
  assert.deepEqual(await labels(),['Lead','Qualification','Discussion','Won','Lost']);
  assert.equal(await count('#crm-col-DISCUSSION article'),2);
  await snapshotUI('desktop');
  const textOf=selector=>page.$eval(selector,el=>el.innerText);
  assert.match(await textOf('#deal-card-0 .v2-creator'),/Deal created by Lina Zaid/);
  assert.match(await textOf('#deal-card-0 .v2-client-origin'),/Sara Ali/);
  assert.match(await textOf('#deal-card-0 .v2-owner'),/Omar Saad/);
  await page.evaluate(()=>{
    window.openedCards=[];
    window.originalOpen=window.openDealWorkflowModal;
    window.originalLost=window.openLostDealSummaryModal;
    window.originalEdit=window.showCRMDealModal;
    window.openDealWorkflowModal=id=>openedCards.push('view-'+id);
    window.openLostDealSummaryModal=deal=>openedCards.push('lost-'+deal.id);
    window.showCRMDealModal=id=>openedCards.push('edit-'+id);
  });
  await page.click('#deal-card-0',{offset:{x:6,y:6}});
  await page.click('#deal-card-0 .v2-creator bdi');
  await page.click('#deal-card-0 .v2-open bdi');
  await page.focus('#deal-card-0 .v2-open');
  await page.keyboard.press('Enter');
  await page.click('#deal-card-0 .v2-actions button svg');
  await page.evaluate(()=>{
    const card=document.getElementById('deal-card-0');
    const dataTransfer=new DataTransfer();
    card.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer}));
    card.click();
    if(openedCards.length!==5)throw Error('Click during drag');
    card.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer}));
    const selected=window.getSelection();
    selected.selectAllChildren(card.querySelector('.v2-creator'));
    if(selected.isCollapsed)throw Error('Selection unavailable');
    card.click();
    if(openedCards.length!==5)throw Error('Click while selecting text');
    selected.removeAllRanges();
  });
  await page.click('#deal-card-0 .v2-move svg');
  await page.keyboard.press('Escape');
  await page.click('#deal-card-4 .v2-info');
  await page.click('#deal-card-3 .v2-owner');
  await page.click('.v2-switch button:last-child');
  await page.click('#deal-card-2 .v2-label');
  assert.match(await textOf('#deal-card-2 .v2-creator'),/Omar Saad/);
  await page.click('.v2-switch button:first-child');
  assert.deepEqual(await page.evaluate(()=>openedCards),['view-0','view-0','view-0','view-0','edit-0','lost-4','view-3','view-2']);
  const view=async key=>{await page.click('[data-view-v2="'+key+'"]');await page.waitForSelector('[data-view-v2="'+key+'"][aria-pressed=true]');};
  const home=async()=>{await view('pipeline');await page.click('.v2-switch button:first-child');};
  await view('insights');
  assert.equal(await page.$eval('.v2-ring strong',el=>el.textContent),'67%');
  assert.equal(await count('.v2-team tbody tr'),3);
  assert.equal(await count('[data-inspect-stage]'),5);
  await snapshotUI('insights');
  await page.select('[data-period]','30');
  assert.equal(await page.$eval('.v2-ring strong',el=>el.textContent),'100%');
  await page.click('[data-inspect-stage="WON"]');
  assert.equal(await count('.v2-list article'),1);
  assert.ok(await page.$('#deal-card-3'));
  await page.click('.v2-drill button');
  await page.select('[data-period]','');
  await page.click('[data-inspect-owner="1"]');
  assert.equal(await count('.v2-list article'),3);
  await view('followups');
  await page.waitForSelector('[data-reminder="new"]');
  assert.equal(await count('[data-followup]'),6);
  assert.ok(await page.$('[data-followup="7"][data-urgency="late"]'));
  assert.ok(await page.$('[data-followup="2"][data-urgency="today"]'));
  await snapshotUI('followups');
  assert.match(await textOf('[data-followup="2"] .v2-creator'),/Omar Saad/);
  await page.click('[data-followup="2"] .v2-deadline');
  assert.equal(await page.evaluate(()=>openedCards.at(-1)),'view-2');
  assert.equal(await page.evaluate(()=>openedCards.length),9);
  await page.evaluate(()=>{
    window.openDealWorkflowModal=originalOpen;
    window.openLostDealSummaryModal=originalLost;
    window.showCRMDealModal=originalEdit;
  });
  await page.click('[data-due="today"]');
  assert.equal(await count('[data-followup]'),1);
  await page.click('.v2-queue-work button');
  await page.waitForSelector('#editor[open]');
  await page.click('#close');
  await page.click('[data-due="undated"]');
  assert.equal(await count('[data-followup]'),1);
  await page.click('[data-reminder="new"]');
  await page.waitForSelector('.v2-remind[open]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.v2-remind',{hidden:true});
  assert.equal(await page.evaluate(()=>reminders.length),0);
  await page.click('[data-reminder="new"]');
  await page.select('.v2-remind select','meeting');
  await page.$eval('.v2-remind form',form=>{form.requestSubmit();form.requestSubmit();});
  await page.waitForSelector('.v2-success',{timeout:3000});
  assert.deepEqual(await page.evaluate(()=>[reminders.length,reminders[0].user_id,reminders[0].description,
    reminders[0].title,deals[6].closing_date]),[1,'1','CRM V2 · 6','CRM · Meeting',null]);
  await view('insights');
  await view('followups');
  await page.waitForSelector('[data-followup="6"][data-urgency="week"] [data-reminder="done"]');
  await page.click('[data-reminder="done"]');
  await page.waitForSelector('[data-followup="6"][data-urgency="undated"]');
  assert.equal(await page.evaluate(()=>reminders[0].status),'completed');
  await page.evaluate(()=>{
    const from=window.supabaseClient.from;
    window.supabaseClient.from=table=>{
      const query=from(table);
      query.order=async()=>({data:[],error:{message:'offline'}});
      window.supabaseClient.from=from;
      return query;
    };
  });
  await page.click('[data-followup="6"] [data-reminder="new"]');
  await page.click('.v2-save');
  await page.waitForSelector('.v2-remind [role=alert]',{timeout:3000});
  assert.equal(await page.evaluate(()=>reminders.length),1,'Failed preflight must not write a reminder');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.v2-remind',{hidden:true});
  await page.evaluate(()=>{
    const read=db.fetchReminders,create=db.createReminder;
    db.createReminder=async row=>{
      const result=await create(row);
      db.fetchReminders=async()=>{db.fetchReminders=read;return [];};
      return result;
    };
  });
  await page.click('[data-followup="6"] [data-reminder="new"]');
  await page.click('.v2-save');
  await page.waitForSelector('.v2-remind [role=alert]',{timeout:3000});
  assert.equal(await page.$eval('.v2-save',el=>el.textContent),'Check Schedule');
  await page.click('.v2-save');
  await page.waitForSelector('[data-followup="6"] [data-reminder="done"]',{timeout:3000});
  assert.equal(await page.evaluate(()=>reminders.filter(r=>r.status==='pending').length),1);
  await page.click('[data-reminder="done"]');
  await page.waitForSelector('[data-followup="6"][data-urgency="undated"]');
  await home();
  await page.evaluate(()=>{pages.delete('schedule');pages.delete('tasks');});
  await view('followups');
  assert.equal(await count('[data-reminder], .v2-queue-work button'),0);
  assert.ok(await page.$('[data-followup="2"][data-urgency="later"]'));
  assert.equal(await page.$eval('.crm-v2 + section.tw-grid',el=>getComputedStyle(el).display),'none');
  await page.evaluate(()=>{pages.add('schedule');pages.add('tasks');});
  await home();
  assert.notEqual(await page.$eval('.crm-v2 + section.tw-grid',el=>getComputedStyle(el).display),'none');
  await page.click('#theme');
  await snapshotUI('light');
  await view('insights');
  await snapshotUI('insights-light');
  await home();
  await page.click('#theme');
  await page.click('#locale');
  await page.setViewport({width:390,height:844});
  assert.deepEqual(await labels(),['عميل محتمل','التأهيل','المناقشة','مكتسبة','مفقودة']);
  await snapshotUI('mobile-ar');
  await view('insights');
  await snapshotUI('insights-ar');
  await view('followups');
  await page.waitForSelector('[data-reminder="new"]');
  await snapshotUI('followups-ar');
  await page.click('[data-reminder="new"]');
  await snapshotUI('reminder-ar');
  assert.ok(await page.$eval('.v2-save',button=>button.getBoundingClientRect().height>=40));
  await page.keyboard.press('Escape');
  await home();
  assert.match(await textOf('#deal-card-0 .v2-creator'),/لينا زيد/);
  await page.type('.v2-search input','الافق');
  await page.waitForFunction(()=>document.querySelectorAll('.v2-card').length===1);
  assert.equal(await count('#deal-card-1'),1);
  await page.click('.v2-controls button[title]');
  await page.click('#locale');
  await page.click('.v2-switch button:last-child');
  await page.waitForSelector('.v2-list');
  assert.equal(await count('.v2-list article'),9);
  await page.select('[data-action-filter]','documents');
  assert.equal(await count('.v2-list article'),1);
  assert.equal(await count('#deal-card-2 .v2-docs'),1);
  await page.select('[data-action-filter]','closing');
  assert.equal(await count('.v2-list article'),2);
  assert.equal(await count('#deal-card-2 option[value=WON]'),1);
  assert.equal(await count('#deal-card-5 option[value=WON]'),1);
  await page.select('[data-action-filter]','');
  await page.select('[data-owner-filter]','1');
  assert.equal(await count('.v2-list article'),3);
  await page.click('.v2-controls button[title]');
  await page.click('.v2-controls > button[aria-pressed]');
  assert.equal(await count('.v2-list article'),1);
  await page.click('.v2-controls button[title]');
  await page.click('.v2-switch button:first-child');
  await page.select('#deal-card-0 select','QUALIFICATION');
  await page.waitForSelector('#crm-col-QUALIFICATION #deal-card-0');
  await page.click('#deal-card-2 .v2-docs');
  await page.click('#save');
  await page.waitForSelector('#deal-card-2 option[value=WON]');
  assert.equal(await count('#crm-col-DISCUSSION #deal-card-2'),1);
  await page.select('#deal-card-2 select','WON');
  await page.click('#close');
  assert.equal(await count('#crm-col-DISCUSSION #deal-card-2'),1);
  await page.select('#deal-card-2 select','LOST');
  await page.click('#save');
  await page.waitForSelector('#crm-col-LOST #deal-card-2');
  await page.evaluate(()=>{
    window.requestCrmWebMove=async()=>({success:false,reason:'save_failed'});
  });
  await page.select('#deal-card-0 select','LEAD');
  await page.waitForSelector('.crm-v2 [role=alert]');
  assert.equal(await count('#crm-col-QUALIFICATION #deal-card-0'),1);
  await page.evaluate(()=>{
    window.MogamCrmDashboard.mount(document.getElementById('crm-react-root'),{
      lang:'en',canViewFinancials:false,canInteractCrm:false,profile:{id:'readonly'},
      deals:[{id:'readonly',stage:'PITCH',title:'Historical',amount:1234567,created_by:'former',
        created_by_employee:{full_name:'Inactive Employee',display_name_ar:'موظف سابق'}}]
    });
  });
  await page.waitForSelector('#crm-col-DISCUSSION #deal-card-readonly');
  assert.match(await textOf('#deal-card-readonly .v2-creator'),/Inactive Employee/);
  await page.click('#deal-card-readonly .v2-info');
  assert.equal(await count('#editor[open]'),0);
  assert.equal(await count('.v2-actions select, .v2-tools button, .v2-docs, .v2-actions button'),0);
  await page.type('.v2-search input','موظف سابق');
  assert.equal(await count('#deal-card-readonly'),1);
  await page.click('.v2-controls button[title]');
  assert.doesNotMatch(await page.$eval('#crm-react-root',el=>el.innerText),/SAR|1,234,567/);
  await view('insights');
  assert.equal(await count('.v2-distribution bdi'),0);
  assert.equal(await count('.v2-team thead th'),6);
  assert.doesNotMatch(await page.$eval('#crm-react-root',el=>el.innerText),/SAR|1,234,567/);
  await view('followups');
  assert.equal(await count('[data-followup]'),0);
  await home();
  await page.evaluate(()=>{
    window.XLSX={utils:{json_to_sheet:rows=>{window.exported=rows;return {};},book_new:()=>({}),book_append_sheet:()=>{}},writeFile:()=>{}};
    window.MogamCrmDashboard.mount(document.getElementById('crm-react-root'),{
      lang:'en',canViewFinancials:false,canInteractCrm:true,canChangeStage:false,canExportCrmDeals:true,profile:{id:'restricted'},
      deals:[{id:'export',stage:'NEGOTIATION',title:'Export',amount:1234567,created_at:new Date().toISOString()}]
    });
  });
  await page.waitForSelector('#deal-card-export');
  assert.match(await textOf('#deal-card-export .v2-creator'),/Unknown/);
  console.log('PASS creator attribution, card and list clicks, keyboard activation, separate controls and restricted access');
  assert.equal(await count('.v2-move'),0);
  await view('followups');
  assert.equal(await count('[data-followup]'),1);
  assert.equal(await count('[data-reminder]'),0);
  await home();
  console.log('PASS sales drill-down, calendar filters, personal reminders, task links, financial and schedule gates');
  await page.click('.v2-download');
  await page.waitForSelector('.v2-export[open]');
  await page.click('.v2-export button[type=submit]');
  assert.deepEqual(await page.evaluate(()=>[window.exported[0].Status,window.exported[0]['Amount (SAR)']]),['Discussion','']);
  await page.evaluate(()=>window.MogamCrmDashboard.unmount());
  assert.equal(await page.evaluate(()=>typeof window.setCrmDealStageLocally),'undefined');
  await page.addScriptTag({content:await readFile(resolve(root,'js/crm-dashboard.bundle.js'),'utf8')});
  await page.evaluate(()=>window.MogamCrmDashboard.mount(document.getElementById('crm-react-root'),{
    lang:'en',deals:[{id:'mobile',stage:'NEGOTIATION',title:'Mobile'}]
  }));
  await page.waitForSelector('#crm-col-PRESENTATION #deal-card-mobile',{timeout:4000});
  assert.equal(await count('.crm-v2'),0);
  assert.deepEqual(errors,[]);
  console.log('PASS RTL, LTR, small screen, search, list, ownership, overdue, moves, cancel, failure, read-only, export, unmount, mobile fallback');
} finally {await browser.close();}
