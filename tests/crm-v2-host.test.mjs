// Run the shipped web forms and their real handlers with isolated fake persistence.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';
import { compileCrmWeb } from '../scripts/build-crm-web.mjs';

const root = resolve(import.meta.dirname, '..');
const load = name => readFile(resolve(root,name),'utf8');
const [html, app, assets] = await Promise.all([load('index.html'), load('js/app.js'), compileCrmWeb()]);
function section(source,start,end) {
  const i = source.indexOf(start), j = source.indexOf(end,i+1);
  assert.ok(i >= 0 && j > i, 'Missing integration boundary ' + start);
  return source.slice(i,j);
}
const forms = section(html,'<div class="modal" id="crmPresentationChoiceModal"','<div class="modal" id="editOrderModal"');
const handlers = section(app,'function canonicalDealLifecycleStage(', 'function dealLifecycleLabel(')
  + section(app,'const CRM_PRESENTATION_FILE_ACCEPT =','window.showEditOrderModal =');
const browser = await puppeteer.launch({headless:true});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  await page.setOfflineMode(true);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<!doctype html><html lang="en" dir="ltr"><body><div id="crm-react-root"></div>'+forms+'</body></html>');
  for(const file of ['variables','components','crm-tailwind']) await page.addStyleTag({content:await load('css/'+file+'.css')});
  await page.addStyleTag({content:assets.css.text});
  await page.addScriptTag({content:assets.js.text});
  await page.addScriptTag({content:await load('js/data.js')});
  await page.evaluate(()=>{
    const noop=()=>{};
    const deal = stage=>({id:stage,stage,crm_clients:{name:stage+' test'},title:'Training'});
    const deals=[...['DISCUSSION','NEGOTIATION','QUALIFICATION'].map(deal),{...deal('QUALIFICATION'),id:'drag'}];
    const context = {
      currentUser:{id:'fixture'}, currentLang:'en', viewSessionEpoch:1,
      crmWebPipeline:window.MogamCrmDashboard.pipeline, hrRuntimeMode:'staging',
      canCurrentUserViewBusinessFinancials:()=>false, ensureBusinessFinancialAccess:async()=>false,
      updateTranslations:()=>document.querySelectorAll('#presentationProposalSection [data-i18n]').forEach(el=>{
        el.textContent=i18n[currentLang][el.dataset.i18n];
      }), applyBusinessFinancialVisibility:noop, dealEmployeeName:u=>u.full_name,
      requireFeature:()=>true, canCurrentUserUseFeature:()=>true, escapeHTML:String, t:x=>i18n[currentLang][x]||x, taskDetailText:en=>en,
      showToast:(message,type)=>window.events.push([type,message]), events:[], writes:[], isMq08Profile:()=>false,
      dealLifecycleLabel:key=>key,
      db:{
        updateDealStage:async(id,stage)=>{window.savedMove=[id,stage];return {success:true};},
        fetchDeals:async()=>deals, fetchProjectAssignmentEmployees:async()=>[{id:'a',full_name:'Test employee'}],
        markDealLost:async(id,reason)=>{writes.push(['lost',id,reason]);return new Promise(done=>{window.finishLoss=done;});},
        replaceDealPresentationAttachments:async(id,actor,entries,options)=>{
          if(options.enterDiscussion) {
            writes.push(['enter',id,actor,entries.map(e=>e.category),options.preserveExisting]);
            return new Promise(done=>{window.finishUpload=result=>done({...result,discussionSubmitted:true});});
          }
          writes.push(['upload',id,actor,entries.map(e=>e.category),options.preserveExisting]);
          return new Promise(done=>{window.finishUpload=done;});
        },
        startCrmQuoteProposalAndAdvance:async id=>{writes.push(['submit',id]);return {success:true};},
        createProjectFromWonDealV2:async(order,id)=>{
          writes.push(['order',id,order.assigned_people,'project_amount' in order]);return {success:true,data:'project'};
        },
        triggerWebhooks:async()=>{writes.push(['webhook']);throw new Error('offline');}
      }
    };
    Object.assign(window,context);
    window.payload={profile:currentUser,lang:'en',deals,canInteractCrm:true,canEditDeal:false,canChangeStage:true};
    window.MogamCrmDashboard.mount(document.querySelector('#crm-react-root'),payload);
  });
  await page.addScriptTag({content:handlers});
  await page.evaluate(()=>{
    const original = window.requestCrmWebMove;
    window.requestCrmWebMove = async (...args)=>{
      try { return await original(...args); } catch(error) { window.testError = error.message; throw error; }
    };
  });
  await page.waitForSelector('#deal-card-DISCUSSION');
  assert.equal(await page.$('[data-crm-new-deal]'),null);
  const move=(id,target)=>page.select('#deal-card-'+id+' select',target);
  const writes=()=>page.evaluate(()=>window.writes);
  const submit=selector=>page.$eval(selector,form=>form.requestSubmit());
  await move('QUALIFICATION','DISCUSSION');
  await page.waitForSelector('#crmPresentationRequestModal.show');
  assert.equal(await page.evaluate(()=>window.savedMove),undefined);
  assert.equal(await page.$eval('#presentationRequestDealId',e=>e.value),'QUALIFICATION');
  assert.match(await page.$eval('#crmPresentationRequestHelp',e=>e.textContent),/quotation to move to Discussion/);
  assert.match(await page.$eval('#presentationProposalSection .form-label',e=>e.textContent),/optional/);
  assert.doesNotMatch(await page.$eval('#presentationProposalSection',e=>e.textContent),/\*/);
  assert.equal(await page.$('#skipCrmDocuments'),null);
  await page.click('#crmPresentationRequestModal .modal-header button');
  await page.waitForSelector('#crm-col-QUALIFICATION #deal-card-QUALIFICATION');
  assert.equal(await page.$('.modal.show'),null);
  assert.deepEqual(await writes(),[]);
  await page.setViewport({width:360,height:740});
  await page.evaluate(()=>{
    document.documentElement.dir='rtl';
    window.currentLang='ar';
    window.taskDetailText=(en,ar)=>ar;
    const dataTransfer=new DataTransfer();
    const drag=(selector,type)=>document.querySelector(selector).dispatchEvent(
      new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer}));
    drag('#deal-card-drag','dragstart');
    drag('#crm-col-DISCUSSION','drop');
  });
  await page.waitForSelector('#crmPresentationRequestModal.show');
  assert.equal(await page.$eval('#presentationRequestDealId',e=>e.value),'drag');
  assert.equal(await page.$eval('#crmPresentationRequestHelp',e=>e.textContent),'ارفع عرض السعر للانتقال إلى المناقشة. ملف المقترح اختياري.');
  assert.match(await page.$eval('#presentationProposalSection .form-label',e=>e.textContent),/اختياري/);
  assert.doesNotMatch(await page.$eval('#presentationProposalSection',e=>e.textContent),/\*/);
  assert.ok(await page.$eval('#sendPresentationApprovalBtn',el=>el.scrollWidth<=el.clientWidth));
  assert.equal(await page.$('#skipCrmDocuments'),null);
  await page.click('#crmPresentationRequestModal .modal-header button');
  await page.waitForSelector('#crm-col-QUALIFICATION #deal-card-drag');
  await page.evaluate(()=>{document.documentElement.dir='ltr';window.currentLang='en';window.taskDetailText=en=>en;});
  await page.setViewport({width:1024,height:768});
  assert.deepEqual(await writes(),[]);
  console.log('PASS Discussion opens the optional upload prompt from the menu and RTL drag-and-drop, and closing keeps Qualification');

  await move('NEGOTIATION','LOST');
  await page.waitForSelector('#lostReasonModal.show');
  await page.type('#lostReasonText','    ');
  await submit('#lostReasonModal form');
  assert.deepEqual(await writes(),[]);
  await page.type('#lostReasonText','Budget');
  await submit('#lostReasonModal form');
  await submit('#lostReasonModal form');
  assert.deepEqual(await writes(),[['lost','NEGOTIATION','Budget']]);
  assert.ok(await page.$('#crm-col-DISCUSSION #deal-card-NEGOTIATION'));
  await page.evaluate(()=>finishLoss({success:false}));
  assert.ok(await page.$('#lostReasonModal.show'));
  assert.equal(await page.$eval('#lostReasonText',el=>el.value.trim()),'Budget');
  await submit('#lostReasonModal form');
  await page.evaluate(()=>finishLoss({success:true}));
  await page.waitForSelector('#crm-col-LOST #deal-card-NEGOTIATION');
  assert.equal(await page.$('#lostReasonModal.show'),null);
  console.log('PASS loss reason validation, duplicate prevention, failure recovery and successful close');

  await page.click('#deal-card-DISCUSSION .v2-docs');
  await page.waitForSelector('#crmPresentationRequestModal.show');
  assert.doesNotMatch(await page.$eval('#crmPresentationRequestHelp',e=>e.textContent),/Negotiation|Presentation/);
  assert.equal(await page.$eval('#crmPresentationRequestHelp',e=>e.textContent),'You can submit the quotation on its own.');
  await page.evaluate(()=>closeCrmPresentationRequestModal());
  assert.equal((await writes()).length,2);
  await move('DISCUSSION','WON');
  await page.waitForSelector('#crmOrderModal.show');
  assert.deepEqual(await page.$$eval('.modal.show',els=>els.map(e=>e.id)),['crmOrderModal']);
  assert.equal(await page.$eval('#orderDealId',e=>e.value),'DISCUSSION');
  await page.evaluate(()=>closeCRMOrderModal());
  assert.ok(await page.$('#crm-col-DISCUSSION #deal-card-DISCUSSION'));
  assert.equal((await writes()).length,2);
  console.log('PASS Won opens only Order Confirmation and cancel writes nothing');

  await page.click('#deal-card-DISCUSSION .v2-docs');
  await page.waitForSelector('#crmPresentationRequestModal.show');
  assert.equal(await page.$('#crmOrderModal.show'),null);
  await page.evaluate(()=>{
    const files = new DataTransfer();
    files.items.add(new File(['sample'],'quote.pdf',{type:'application/pdf'}));
    document.querySelector('#presentationQuoteFile').files=files.files;
    const files2 = new DataTransfer();
    files2.items.add(new File(['sample'],'fixture.jpg',{type:'image/jpeg'}));
    document.querySelector('[data-proposal-file]').files=files2.files;
    document.querySelector('[data-proposal-description]').value='Proposal';
  });
  await submit('#crmPresentationRequestForm');
  await submit('#crmPresentationRequestForm');
  await page.waitForFunction(()=>!!window.finishUpload);
  assert.ok(await page.$('#sendPresentationApprovalBtn:disabled'));
  await page.evaluate(()=>{closeCrmPresentationRequestModal();openCrmPresentationRequest('QUOTE_PROPOSAL','other');});
  assert.ok(await page.$('#crmPresentationRequestModal.show'));
  await page.evaluate(()=>finishUpload({success:true}));
  await page.waitForSelector('#crmPresentationRequestModal.show',{hidden:true});
  assert.equal(await page.$('#crmOrderModal.show'),null);
  assert.ok(await page.$('#crm-col-DISCUSSION #deal-card-DISCUSSION'));
  await page.waitForSelector('#deal-card-DISCUSSION option[value=WON]');
  assert.deepEqual((await writes()).slice(2),[['upload','DISCUSSION','fixture',['QUOTATION','PROPOSAL'],true],['submit','DISCUSSION']]);
  console.log('PASS quote and proposal submission preserves files, stable intent during upload, Discussion grouping');

  for (const [id,withPdf] of [['QUALIFICATION',false],['drag',true]]) {
    await move(id,'DISCUSSION');
    await page.waitForSelector('#crmPresentationRequestModal.show');
    assert.equal(await page.$('#presentationProposalSection [required]'),null);
    assert.ok(await page.$('#presentationQuoteFile:required'));
    const start=(await writes()).length;
    await submit('#crmPresentationRequestForm');
    assert.equal((await writes()).length,start);
    await page.evaluate(attachPdf=>{
      window.finishUpload=null;
      addProposalImageRow(false);
      const put=(el,name)=>{
        const files=new DataTransfer();
        files.items.add(new File(['test'],name,{type:'application/pdf'}));
        el.files=files.files;
        el.dispatchEvent(new Event('change',{bubbles:true}));
      };
      put(document.querySelector('#presentationQuoteFile'),'quote.pdf');
      if (attachPdf) put(document.querySelectorAll('[data-proposal-file]')[1],'proposal.pdf');
    },withPdf);
    assert.ok(await page.$eval('#crmPresentationRequestForm',e=>e.checkValidity()));
    await submit('#crmPresentationRequestForm');
    await page.waitForFunction(()=>!!window.finishUpload);
    assert.ok(await page.$('#crm-col-QUALIFICATION #deal-card-'+id));
    if(!withPdf){
      await page.evaluate(()=>finishUpload({success:false,error:new Error('Upload failed')}));
      await page.waitForSelector('#sendPresentationApprovalBtn:enabled');
      assert.ok(await page.$('#crm-col-QUALIFICATION #deal-card-'+id));
      await page.evaluate(()=>{window.finishUpload=null});
      await submit('#crmPresentationRequestForm');
      await page.waitForFunction(()=>!!window.finishUpload);
    }
    await page.evaluate(()=>finishUpload({success:true}));
    await page.waitForSelector('#crmPresentationRequestModal.show',{hidden:true});
    const categories=withPdf?['QUOTATION','PROPOSAL']:['QUOTATION'];
    assert.deepEqual((await writes()).slice(start),Array(withPdf?1:2).fill(['enter',id,'fixture',categories,true]));
    assert.ok(await page.$('#crm-col-DISCUSSION #deal-card-'+id));
  }
  console.log('PASS quotation alone, blank proposal rows, and optional PDF without description');

  async function win(id) {
    await move(id,'WON');
    assert.equal(await page.evaluate(()=>window.testError),undefined);
    await page.waitForSelector('#crmOrderModal.show');
    await page.evaluate(()=>{
      document.getElementById('orderEventDate').value='2027-01-02';
      document.getElementById('orderEventStartTime').value='12:00';
      document.getElementById('orderProjectAssignees').value='a';
      document.querySelector('[name=orderInstallationType]').checked=true;
      window.syncCrmOrderScheduleDefaults();
    });
    await submit('#crmOrderModal form');
    await page.waitForSelector('#crm-col-WON #deal-card-'+id);
  }
  await win('DISCUSSION');
  assert.deepEqual((await writes()).slice(-1),[['order','DISCUSSION',['a'],false]]);
  await page.evaluate(()=>{
    window.hrRuntimeMode='production'; // offline stub, no network
    window.MogamCrmDashboard.mount(document.querySelector('#crm-react-root'),{...payload,deals:payload.deals.slice()});
  });
  await page.waitForSelector('#crm-col-DISCUSSION #deal-card-NEGOTIATION');
  await win('NEGOTIATION');
  assert.deepEqual((await writes()).slice(-2),[['order','NEGOTIATION',['a'],false],['webhook']]);
  assert.ok(await page.evaluate(()=>events.some(([kind,message])=>kind==='warning'&&message.startsWith('Project saved'))));
  assert.deepEqual(errors,[]);
  console.log('PASS order creation, financial redaction, no staging webhook, committed order survives follow-up failure');
  await page.evaluate(()=>{
    const deal = {id:'sample',title:'Example',stage:'LEAD',amount:998877,
      created_by:'retired',created_by_employee:{full_name:'Sam & Lee',display_name_ar:'سامي'},
      crm_clients:{name:'Test client',created_by_employee:{full_name:'Different creator'}}};
    window.payload={...payload,deals:[deal,{...deal,id:'lost',stage:'LOST',lost_reason:'Example loss'}]};
    window.db.fetchDeals=async()=>payload.deals;
    window.db.fetchUsers=async()=>[];
    window.db.fetchDealWorkflow=async()=>({});
    Object.assign(window,{
      activeDealWorkflowContext:null,activeLostDealId:null,canCurrentUserUseCRM:async()=>true,
      dealLifecycleLabel:key=>key,renderCrmClientCreatorBadge:()=> 'Different creator',
      canCurrentUserDeleteCrmDeals:()=>false,renderDealLifecycle:()=>{},renderDealWorkflowContents:()=>{},
      resetDealAttachmentUploadForm:()=>{},updateDealWorkflowStageSaveState:()=>{}
    });
    MogamCrmDashboard.mount(document.querySelector('#crm-react-root'),payload);
  });
  await page.addScriptTag({content:section(app,'window.openLostDealSummaryModal =','window.deleteCrmDeal =')
    +section(app,'window.openDealWorkflowModal =','window.closeDealImagePreview =')});
  await page.waitForSelector('#deal-card-sample');
  await page.click('#deal-card-sample .v2-info');
  await page.waitForSelector('#dealWorkflowModal.show');
  const summary=await page.$eval('#dealWorkflowSummary',el=>el.textContent);
  assert.match(summary,/Deal created bySam & Lee/);
  assert.match(summary,/Different creator/);
  assert.doesNotMatch(summary,/998,?877/);
  await page.evaluate(()=>window.closeDealWorkflowModal());
  await page.click('#deal-card-lost .v2-creator');
  await page.waitForSelector('#crmLostDealSummaryModal.show');
  assert.equal(await page.$eval('#crmLostDealCreator',el=>el.textContent),'Deal created by · Sam & Lee');
  assert.equal(await page.$eval('#crmLostDealReason',el=>el.textContent),'Example loss');
  assert.deepEqual(errors,[]);
  console.log('PASS live deal and lost summary handlers with an inactive creator and separate client creator');

  // Exercise the actual five-step details control, including both closing forms.
  await page.evaluate(()=>{
    document.querySelector('#crmLostDealSummaryModal').classList.remove('show');
    window.stageWrites=[];
    db.updateDealStage=async(id,stage)=>{stageWrites.push([id,stage]);return {success:true};};
  });
  await page.addScriptTag({content:section(app,'const crmWebPipeline =','function dealEmployeeName(')});
  const openDetails=async raw=>{
    await page.evaluate(async stage=>{payload.deals[0].stage=stage;await openDealWorkflowModal('sample');},raw);
    await page.waitForSelector('#dealWorkflowModal.show');
  };
  const step=n=>'#dealLifecycleStepper button:nth-child('+n+')';
  const choose=async n=>{
    await page.click(step(n));
    await page.waitForSelector('#dealWorkflowStageSave:enabled');
    await page.click('#dealWorkflowStageSave');
  };
  await openDetails('LEAD');
  assert.ok(await page.$(step(4)+':disabled'));
  await choose(2);
  assert.deepEqual(await page.evaluate(()=>stageWrites),[['sample','QUALIFICATION']]);
  for (const source of ['LEAD','QUALIFICATION','DISCUSSION','NEGOTIATION','PITCH','PROPOSAL']){
    await openDetails(source);
    await choose(5);
    await page.waitForSelector('#lostReasonModal.show');
    assert.equal(await page.$eval('#lostOldStage',e=>e.value),source);
    assert.equal(await page.$('#dealWorkflowModal.show'),null);
    await page.evaluate(()=>closeLostReasonModal());
  }
  await openDetails('QUALIFICATION');
  await choose(3);
  await page.waitForSelector('#dealWorkflowModal.show',{hidden:true});
  await page.waitForSelector('#crmPresentationRequestModal.show');
  assert.equal(await page.$eval('#presentationRequestDealId',e=>e.value),'sample');
  assert.ok(await page.$('#presentationQuoteFile'));
  assert.ok(await page.$('#presentationProposalSection:not([hidden]) [data-proposal-file]'));
  assert.equal(await page.$('#skipCrmDocuments'),null);
  await page.click('#crmPresentationRequestModal .modal-header button');
  assert.equal(await page.$('.modal.show'),null);
  await openDetails('DISCUSSION');
  await choose(4);
  await page.waitForSelector('#crmOrderModal.show');
  assert.deepEqual(await page.$$eval('.modal.show',els=>els.map(e=>e.id)),['crmOrderModal']);
  assert.equal(await page.$eval('#orderDealId',e=>e.value),'sample');
  await page.evaluate(()=>closeCRMOrderModal());
  await openDetails('NEGOTIATION');
  await page.click(step(4));
  await page.click(step(3));
  assert.ok(await page.$('#dealWorkflowStageSave:disabled'));
  await choose(4);
  await page.waitForSelector('#crmOrderModal.show');
  assert.equal(await page.$eval('#orderDealId',e=>e.value),'sample');
  await page.evaluate(()=>closeCRMOrderModal());
  const back='#crmMoveBackDialog';
  const confirmBack=()=>page.click(back+' [value=confirm]');
  await page.evaluate(()=>{
    window.moves=[];
    db.getDealFileIdsForMove=async()=>['a','b'];
    db.moveDealBack=async(id,stage,ids)=>{
      moves.push([id,stage,ids]);
      if (window.failBack) return {success:false,error:{message:'Deal files changed'}};
      return {success:true,data:{removed_files:ids.length}};
    };
  });
  await openDetails('NEGOTIATION');
  await choose(2);
  await page.waitForSelector(back+'[open]');
  assert.match(await page.$eval('#crmMoveBackTitle',e=>e.textContent),/Qualification/);
  assert.match(await page.$eval('#crmMoveBackWarning',e=>e.textContent),/\(2\)/);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#dealWorkflowStageSave:enabled');
  assert.deepEqual(await page.evaluate(()=>moves),[]);
  await page.click('#dealWorkflowStageSave');
  await page.waitForSelector(back+'[open]');
  await confirmBack();
  // The card can already be in Qualification after cancelling the document dialog.
  await page.waitForSelector('#dealWorkflowModal.show',{hidden:true});
  await page.waitForSelector('#crm-col-QUALIFICATION #deal-card-sample');
  assert.equal(await page.$('#dealWorkflowModal.show'),null);
  assert.deepEqual(await page.evaluate(()=>moves),[['sample','NEGOTIATION',['a','b']]]);
  await page.setViewport({width:360,height:740});
  await page.evaluate(()=>{
    window.currentLang='ar';
    document.documentElement.dir='rtl';
    window.taskDetailText=(en,ar)=>ar;
    const dataTransfer=new DataTransfer();
    const drag=(selector,type)=>document.querySelector(selector).dispatchEvent(
      new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer}));
    drag('#deal-card-sample','dragstart');
    drag('#crm-col-LEAD','drop');
  });
  await page.waitForSelector(back+'[open]');
  assert.match(await page.$eval('#crmMoveBackTitle',e=>e.textContent),/عميل محتمل/);
  assert.ok(await page.$eval(back,e=>e.scrollWidth<=e.clientWidth && e.offsetWidth<=innerWidth));
  await page.click(back+' [value=cancel]');
  await page.evaluate(()=>{window.currentLang='en';document.documentElement.dir='ltr';window.taskDetailText=en=>en;});
  await page.setViewport({width:1024,height:768});
  await page.waitForSelector('#deal-card-sample select:enabled');
  assert.equal(await page.evaluate(()=>moves.length),1);
  await page.evaluate(()=>{window.failBack=true;});
  await move('sample','LEAD');
  await page.waitForSelector(back+'[open]');
  await confirmBack();
  await page.waitForSelector('.v2-notice[role=alert]');
  assert.ok(await page.$('#crm-col-QUALIFICATION #deal-card-sample'));
  await page.evaluate(()=>{window.failBack=false;db.getDealFileIdsForMove=async()=>[];});
  await move('sample','LEAD');
  await page.waitForSelector(back+'[open]');
  assert.match(await page.$eval('#crmMoveBackWarning',e=>e.textContent),/no uploaded files/);
  await confirmBack();
  await page.waitForSelector('#crm-col-LEAD #deal-card-sample');
  assert.deepEqual(await page.evaluate(()=>moves.at(-1)),['sample','QUALIFICATION',[]]);
  console.log('PASS previous stage confirmation, cancel, stale files, empty deal and successful removal');
  await openDetails('WON');
  assert.equal(await page.$('#dealLifecycleStepper button:enabled'),null);
  assert.deepEqual(await page.evaluate(()=>stageWrites),[['sample','QUALIFICATION']]);
  assert.deepEqual(errors,[]);
  console.log('PASS deal details, Lead, all open loss paths, document and order routing, Won stays closed');
} finally {await browser.close();}
