const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const {root,loadShell} = require('./web-shell-fixture.cjs');

async function setup(page,role='ADMIN',lang='en',width=1280,title='') {
    await page.setViewport({width,height:width<500?880:960});
    await page.evaluate(async(role,lang,title)=>{
        document.getElementById('toast-container')?.replaceChildren();
        const ar = lang==='ar';
        currentUser = {id:'me',email:'test@example.test'};
        currentUserRole = role;
        currentLang = window.currentLang = lang;
        const html = document.documentElement;
        html.lang = lang;
        html.dir = ar?'rtl':'ltr';
        html.dataset.theme = ar?'dark':'light';
        if(innerWidth<500) html.dataset.platform='android';
        else delete html.dataset.platform;
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display='flex';
        document.querySelector('.sidebar').style.display='';
        currentUserProfile = {id:'me',role,emp_index:1,full_name:'Dana Ali',display_name_ar:'دانا علي',job_title:title};
        updateTranslations();
        updateTopbarProfile(currentUserProfile);
        window.appUserPermissions=['dashboard','documents','schedule'];
        window.appUserDisabledFeatures=[];
        await updateSidebarVisibility();
        const day=n=>getRiyadhDateISO(new Date(Date.now()+n*86400000));
        const record=(n,employee_id,owner_name,doc_name,days,decision)=>({
            employee_id,owner_name,doc_name,id:'doc'+n,document_id:'DOC-10'+n,
            expiration_date:day(days),owner_email:'private@example.test',responsible_name:'HR',
            employee_document_reviews:[{id:'review'+n,decision,submitted_by:employee_id}]
        });
        window.records=[
            record(1,'me',ar?'دانا علي':'Dana Ali','Iqaman',30,'approved'),
            record(2,'direct',ar?'أمل سعيد':'Amal Said','Passport',7,'pending'),
            record(3,'peer','Omar Ali','License',-3,'returned'),
            record(4,'direct',ar?'أمل سعيد':'Amal Said','Subscription',0,'pending'),
            record(5,'me',ar?'دانا علي':'Dana Ali','Passport',31,'pending')
        ];
        records[0].last_notification_error='Do not show raw errors';
        window.dCalls={read:[],review:[],remind:[],files:[],upload:[],email:[]};
        const contracts=[
            {id:'c1',employee_id:'direct',end_date:day(23)},
            {id:'c2',employee_id:'me',end_date:null},
            {id:'c3',employee_id:'me',is_archived:true,end_date:day(1)}
        ];
        Object.assign(db,{
            fetchEmployeeDirectory:async()=>[
                currentUserProfile,{id:'peer',full_name:'Omar Ali'},{id:'direct',full_name:ar?'أمل سعيد':'Amal Said',manager_id:'me'}],
            fetchDocumentRegister:async(source,ids)=>{
                dCalls.read.push([source,ids]);
                return source==='documents'?records:source==='contracts'?contracts:[];
            },
            reviewEmployeeDocument:async(...args)=>{
                dCalls.review.push(args);
                records.find(r=>r.id===args[0]).employee_document_reviews[0].decision=args[2];
                return true;
            },
            createReminder:async args=>{dCalls.remind.push(args);return {success:true};},
            uploadEmployeeDocument:async(...args)=>{dCalls.upload.push(args);return {success:true,data:{id:'test'}};},
            notifyEmployeeDocumentExpiry:async id=>{dCalls.email.push(id);return {success:true,data:{emailsSent:0,failures:0}};},
            fetchEmployeeDocumentFile:async(...args)=>{dCalls.files.push(args);return {success:false};}
        });
        history.replaceState(history.state,'','/?view=documents');
        await renderView('documents',true);
    },role,lang,title);
    assert.ok(await page.$('#dcFind'),await page.evaluate(()=>document.body.innerText.slice(-380)));
    assert.equal(await page.evaluate(()=>window.viewHTMLCache.documents),undefined);
}
async function capture(page,name) {
    if(process.env.DOCUMENTS_SCREENSHOTS) {
        fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
        await page.screenshot({path:path.join(root,'outputs','documents-'+name+'.png')});
    }
    assert.equal(await page.$eval('#docCenter',el=>el.scrollWidth<=el.clientWidth+1),true);
}
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        const errors=[];
        page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
        await loadShell(page);
        const list=()=>page.$eval('#dcResults',e=>e.innerText);
        const counts=()=>page.$$eval('.dc-stats strong',els=>els.map(e=>+e.innerText));
        const calls=()=>page.evaluate(()=>dCalls);
        await setup(page);
        assert.deepEqual(await counts(),[7,2,3,1,1]);
        assert.equal((await calls()).files.length,0);
        assert.doesNotMatch(await list(),/private@example|Do not show/);
        await capture(page,'admin-en');
        await page.evaluate(()=>openDocumentsByExpiryStatus('expiring','contract'));
        await page.waitForSelector('#dcType');
        assert.equal(await page.$eval('#dcType',e=>e.value),'contract');
        assert.match(await list(),/Employment contract/);
        assert.doesNotMatch(await list(),/Passport|Iqama/);
        await page.evaluate(()=>documentCenter.clear());
        await page.click('[data-expiry=expiring]');
        assert.match(page.url(),/documentStatus=expiring/);
        await page.select('#dcType','passport');
        assert.match(await list(),/Amal Said/);
        assert.doesNotMatch(await list(),/Dana/);
        await page.evaluate(()=>{
            XLSX.writeFile=book=>{
                const output=XLSX.read(XLSX.write(book,{type:'array',bookType:'xlsx'}),{type:'array'});
                window.exported=XLSX.utils.sheet_to_json(output.Sheets.Documents);
            };
            documentCenter.exportReport();
        });
        assert.equal(await page.$$eval('#dcReportRows input',els=>els.length),1);
        assert.equal(await page.$eval('#dcReportSave',el=>el.disabled),true);
        await page.click('#dcReportAll');
        await page.click('#dcReportSave');
        await page.waitForSelector('#dcReport',{hidden:true});
        assert.equal(await page.evaluate(()=>exported.length),1);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(exported)),/private@example/);
        await page.click('.dc-list button');
        await page.evaluate(()=>documentCenter.decide('returned'));
        assert.equal((await calls()).review.length,0);
        await page.type('#dcNote','Check the renewal date');
        await page.evaluate(()=>Promise.all([documentCenter.decide('returned'),documentCenter.decide('returned')]));
        assert.deepEqual((await calls()).review,[['doc2','review2','returned','Check the renewal date']]);
        await setup(page,'MANAGER','ar',390);
        assert.deepEqual((await calls()).read[0],['documents',['me','direct']]);
        assert.deepEqual(await counts(),[6,1,3,1,1]);
        assert.doesNotMatch(await list(),/Omar/);
        await capture(page,'manager-ar');
        await page.click('#docCenter [onclick="documentCenter.exportReport()"]');
        assert.equal(await page.$$eval('#dcReportRows input',els=>els.length),6);
        assert.doesNotMatch(await page.$eval('#dcReportRows',e=>e.innerText),/Omar/);
        await page.type('#dcReportFind','DOC-102');
        await page.click('#dcReportAll');
        await page.$eval('#dcReportFind',el=>{el.value='';el.dispatchEvent(new Event('input'));});
        assert.equal(await page.$eval('#dcReportAll',el=>el.indeterminate),true);
        await page.click('#dcReportClear');
        assert.equal(await page.$eval('#dcReportSave',el=>el.disabled),true);
        await page.click('#dcReportRows input');
        await page.type('#dcReportFind','DOC-102');
        await page.click('#dcReportRows input');
        await page.$eval('#dcReportFind',el=>{el.value='';el.dispatchEvent(new Event('input'));});
        assert.ok(await page.$eval('#dcReport',el=>el.scrollWidth<=el.clientWidth+1));
        assert.ok(await page.$eval('#dcReportSave',el=>getComputedStyle(el).color!==getComputedStyle(el).backgroundColor));
        await capture(page,'report-ar');
        await page.click('#dcReportSave');
        await page.waitForSelector('#dcReport',{hidden:true});
        assert.equal(await page.evaluate(()=>exported.length),2);
        assert.match(await page.evaluate(()=>JSON.stringify(exported)),/DOC-102/);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(exported)),/DOC-105/);
        assert.equal((await calls()).files.length,0);
        await page.select('#dcType','passport');
        await page.$eval('.dc-list button',el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.click('.dc-list button');
        await capture(page,'review-ar');
        await page.evaluate(()=>documentCenter.decide('approved'));
        assert.equal((await calls()).review[0][2],'approved');
        await setup(page,'EMPLOYEE','en',390);
        assert.deepEqual(await counts(),[3,0,1,1,1]);
        assert.deepEqual((await calls()).read[0],['documents',['me']]);
        assert.equal(await page.evaluate(()=>getEmployeeDocumentRecord('doc2')),null);
        await page.$eval('.dc-list button',el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.click('.dc-list button');
        assert.equal(await page.$('#dcNote'),null);
        assert.match(await page.$eval('#docAction',e=>e.innerText),/Delivery issue/);
        await page.evaluate(()=>Promise.all([documentCenter.remind(),documentCenter.remind()]));
        assert.equal((await calls()).remind.length,1);
        assert.match((await calls()).remind[0].due_date,/T06:00:00.000Z$/);
        assert.equal(await page.$('#dcWhen'),null);
        await page.evaluate(()=>documentCenter.action(1));
        assert.equal(await page.$eval('#employeeDocumentNotified',e=>e.value),'Delivery issue');
        assert.equal(await page.$eval('#dcReplace',el=>el.hidden),true);
        await page.evaluate(()=>closeEmployeeDocumentModal());
        await page.evaluate(()=>{
            window.edits=[];
            db.replaceEmployeeDocument=async(...args)=>{edits.push(args);return {success:true};};
            db.updateEmployeeDocument=async(...args)=>{edits.push(args);return {success:true};};
            window.putFile=(content)=>{
                const dt=new DataTransfer();
                dt.items.add(new File([content],'new.pdf',{type:'application/pdf'}));
                const el=document.getElementById('dcFile');
                el.files=dt.files;
                el.dispatchEvent(new Event('change'));
            };
            editEmployeeDocument('doc1');
            putFile('invalid');
        });
        await page.evaluate(()=>handleEmployeeDocumentEdit({preventDefault(){}}));
        assert.equal(await page.evaluate(()=>edits.length),0);
        await page.evaluate(()=>putFile('%PDF-1.4'));
        await page.$eval('#dcKeep',el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.evaluate(()=>document.getElementById('toast-container')?.replaceChildren());
        await capture(page,'replace-en');
        await page.click('#dcKeep');
        assert.equal(await page.$eval('#dcFile',el=>el.files.length),0);
        await page.evaluate(()=>putFile('%PDF-1.4'));
        await page.click('#employeeDocumentSaveButton');
        await page.waitForSelector('#employeeDocumentModal.show',{hidden:true});
        await page.waitForSelector('#dcFind');
        assert.deepEqual(await page.evaluate(()=>[edits.length,...edits[0].slice(0,2),...edits[0].slice(3)]),
            [1,'doc1','review1','application/pdf','data:application/pdf;base64,JVBERi0xLjQ=']);
        await page.evaluate(()=>editEmployeeDocument('doc1'));
        assert.equal(await page.$eval('#dcFile',el=>el.files.length),0);
        await page.click('#employeeDocumentSaveButton');
        await page.waitForSelector('#employeeDocumentModal.show',{hidden:true});
        await page.waitForSelector('#dcFind');
        assert.equal(await page.evaluate(()=>edits[1].length),2);
        await page.evaluate(async()=>{
            const realOpen=window.open;
            window.open=()=>({close(){window.fileClosed=true;}});
            await openLegacyEmployeeDocumentFile('doc2');
            await openLegacyEmployeeDocumentFile('doc1');
            window.open=realOpen;
        });
        assert.deepEqual((await calls()).files,[['doc1','me']]);
        await page.evaluate(async()=>{
            documentCenter.upload();
            document.getElementById('empOwnerName').value='Dana';
            document.getElementById('empDocName').value='Passport';
            document.getElementById('empExpiryDate').value=getRiyadhDateISO();
            window.tryFile=async(content)=>{
                const data=new DataTransfer();
                data.items.add(new File([content],'test.pdf',{type:'application/pdf'}));
                document.getElementById('empDocFile').files=data.files;
                await handleEmployeeDocSave({preventDefault(){}});
            };
            await tryFile('invalid');
        });
        assert.equal((await calls()).upload.length,0);
        await page.evaluate(()=>tryFile('%PDF-1.4'));
        await page.waitForSelector('#dcFind');
        assert.equal((await calls()).upload.length,1);
        assert.deepEqual((await calls()).email,['test']);
        await page.evaluate(async()=>{
            db.fetchDocumentRegister=async()=>null;
            await documentCenter.reload();
        });
        assert.match(await page.$eval('#docCenter',e=>e.innerText),/Uploads unavailable/);
        await page.evaluate(async()=>{
            db.fetchDocumentRegister=async source=>source==='documents'?new Promise(resolve=>{window.finish=resolve;}):[];
            const pending=renderDocuments();
            await Promise.resolve();
            clearSessionViewState();
            finish(records);
            await pending;
        });
        assert.equal(await page.$('#docAction,#docCenter'),null);
        assert.equal(await page.$eval('#employeeDocumentRecordId',e=>e.value),'');
        assert.deepEqual(errors,[]);
        console.log('Document scope, expiry, review, export, schedule, file access, uploads, RTL and session tests passed');
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
