const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const {root,loadShell} = require('./web-shell-fixture.cjs');

async function setup(page, role, lang, width, mode='') {
    await page.setViewport({width,height:width<500?880:1010});
    await page.evaluate(async(role,lang,mode)=>{
        resetLeaveSession();
        document.getElementById('toast-container')?.replaceChildren();
        const ar = lang==='ar';
        currentUser = {id:'me',email:'d@example.test'};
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
        const me = {id:'me',role,emp_index:1,full_name:'Dana Ali',display_name_ar:'دانا علي',annual_leave_allowance:24,sick_leave_allowance:10,department_id:'ops'};
        const direct = {id:'report',emp_index:2,manager_id:'me',full_name:'Amal Said',display_name_ar:'أمل سعيد',annual_leave_allowance:21};
        const peer = {id:'peer',emp_index:3,full_name:'Peer Example',display_name_ar:'زميل'};
        currentUserProfile = me;
        updateTranslations();
        updateTopbarProfile(me);
        window.appUserPermissions=['dashboard','requests','leave'];
        window.appUserDisabledFeatures=mode==='blocked'?['request_edit','request_approval']:[];
        await updateSidebarVisibility();
        const month = getRiyadhDateISO().slice(0,7);
        window.testMonth = month;
        window.calls = {leaves:[],generic:[],reviews:[],directory:[],scopes:[]};
        const item = (id,employee_id,leave_type,start,end,status='APPROVED')=>({
            id,employee_id,leave_type,status,start_date:month+'-'+start,end_date:month+'-'+end,
            created_at:month+'-01T21:15:00Z'
        });
        const leaves = [
            item('a','me','Annual Leave','03','05'),item('b','me','Sick Leave','08','08','REJECTED'),
            item('other','peer','Annual Leave','20','20','PENDING'),
            item('team','report','Annual Leave','10','12','PENDING'),
            item('hr','report','Sick Leave','18','18','PENDING')];
        const requests=[{...item('g','me','Annual/Vacation','15','16','PENDING'),request_type:'Leave Request',number_of_days:9}];
        const statuses = [
            {request_id:'done',source_table:'requests',request_type:'IT Support',request_status:'APPROVED',created_at:leaves[0].created_at},
            {request_id:'new',source_table:'requests',request_type:'Leave Request',request_details:'Annual/Vacation',request_status:'PENDING',current_stage:'HR_MANAGER',current_approver_name:'Layla',created_at:leaves[0].created_at},
            {request_id:'rejected',source_table:'leave_requests',request_type:'Sick Leave',request_status:'REJECTED',rejection_reason:'Missing attachment',created_at:leaves[0].created_at}
        ];
        Object.assign(db,{
            getUserProfile:async()=>me,
            fetchEmployeeDirectory:async(id,scope)=>{calls.directory.push(scope);return [me,direct,peer];},
            fetchLeaveLedger:async ids=>{calls.scopes.push(ids);return mode==='offline'?null:{leaves,requests};},
            fetchLeaveStages:async ids=>ids.map(id=>({
                source_table:id==='g'?'requests':'leave_requests',source_id:id,status:'PENDING',current_step:1,
                employee_id:id==='g'?'me':id==='other'?'peer':'report',
                steps:[{step_order:1,stage_key:id==='team'?'SUPERVISOR_MANAGER':'HR_MANAGER',status:'PENDING',approver_id:id==='team'?'me':'hr'}]
            })),
            fetchDepartments:async()=>[{id:'ops',name:'Operations'}],
            fetchLeaveAllowances:async()=>[me,direct,peer],
            fetchMyRequestStatuses:async()=>mode==='offline'?null:statuses,
            decideRequestApproval:async(...args)=>{calls.reviews.push(args);return {success:true};},
            submitLeaveRequest:async(...args)=>{calls.leaves.push(args);return {success:true};},
            createRequest:async(...args)=>{calls.generic.push(args);return {success:true};}
        });
        await renderView('leave',true);
        if (!document.querySelector(mode==='offline'?'.lv-empty':'#leaveWorkspace')) throw Error(document.querySelector('#viewContainer').innerText.slice(0,250));
    },role,lang,mode);
}
async function check(page,selector,name) {
    await page.waitForSelector(selector,{visible:true});
    await page.evaluate(()=>document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).forEach(a=>a.finish()));
    if(process.env.LEAVE_SCREENSHOTS){
        fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
        await page.screenshot({path:path.join(root,'outputs','leave-'+name+'.png')});
    }
    const issues=await page.$eval(selector,root=>[root,...root.querySelectorAll('input,button,select,.card,table,.lv-entry,.modal-content')]
        .filter(n=>n.getClientRects().length && (n.getBoundingClientRect().right>innerWidth+1 || n.getBoundingClientRect().left< -1 ||
        (!n.matches('input,select') && n.scrollWidth>n.clientWidth+2))).map(n=>[n.id||n.className,n.scrollWidth,n.clientWidth]));
    assert.deepEqual(issues,[],name+' '+JSON.stringify(issues));
}
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        page.setDefaultTimeout(5000);
        await page.emulateTimezone('America/New_York');
        const errors=[];
        page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
        await loadShell(page);
        assert.equal((await page.$$('#requestModal')).length,1);
        const calls=()=>page.evaluate(()=>calls);
        const text=selector=>page.$eval(selector,n=>n.textContent.trim());
        const open=async()=>{
            await page.click('#leaveWorkspace > header .btn-primary');
            await page.waitForSelector('#requestModal.active',{visible:true});
        };
        const submit=()=>page.click('#requestModal [type=submit]');
        await setup(page,'MANAGER','en',1366);
        await check(page,'#leaveWorkspace','team-en');
        assert.deepEqual((await calls()).scopes,[['report','me']]);
        assert.doesNotMatch(await text('#leaveList'),/Peer Example/);
        assert.match(await text('.lv-balance strong'),/^19 /);
        assert.equal((await page.$$('#leaveList button.btn-primary')).length,1);
        await page.click('.lv-planner > .lv-heading .btn-primary');
        assert.equal((await page.$$('#leaveList article')).length,1);
        await page.evaluate(async()=>{
            window.showPromptModal=async()=> '   ';
            document.querySelector('#leaveList button.btn-secondary').click();
        });
        assert.equal((await calls()).reviews.length,0);
        await page.evaluate(async()=>{
            window.showPromptModal=async()=> ' Please reschedule ';
            const b=document.querySelector('#leaveList button.btn-secondary');
            await Promise.all([leavePlanner.decide(b,'REJECTED'),leavePlanner.decide(b,'APPROVED')]);
        });
        assert.deepEqual((await calls()).reviews,[['leave_requests','team','REJECTED','Please reschedule']]);
        await page.evaluate(async()=>{
            const node=document.querySelector('[data-key="leave_requests:hr"]');
            await leavePlanner.decide(node,'APPROVED');
        });
        assert.equal((await calls()).reviews.length,1);
        await setup(page,'EMPLOYEE','ar',390);
        await check(page,'#leaveWorkspace','employee-ar');
        assert.deepEqual((await calls()).directory,[]);
        assert.deepEqual((await calls()).scopes,[['me']]);
        await page.$eval('#leaveCalendar',grid=>grid.scrollIntoView({block:'start',behavior:'instant'}));
        await page.click('#leaveCalendar [data-day$="-03"]');
        await check(page,'#leaveWorkspace','calendar-ar');
        assert.equal((await page.$$('#leaveList article')).length,1);
        await open();
        await check(page,'#requestModal','form-ar');
        assert.equal(await page.$eval('#requestNumberOfDays',el=>el.value),'1');
        await page.$eval('#requestLeaveEnd',el=>{el.value=testMonth+'-02';syncRequestLeaveDatesToDays();});
        assert.equal(await page.$eval('#requestNumberOfDays',el=>el.value),'');
        await page.$eval('#requestLeaveEnd',el=>{el.value=testMonth+'-06';syncRequestLeaveDatesToDays();});
        await page.type('#leaveReason','Holiday');
        await submit();
        await page.waitForFunction(()=>calls.leaves.length===1 && !document.querySelector('#requestModal.active'));
        assert.equal((await calls()).leaves[0][1].leave_type,'Annual Leave');
        assert.equal((await calls()).leaves[0][1].reason,'Holiday');
        await open();
        await page.select('#requestLeaveType','Short Leave');
        await page.$eval('#requestShortLeaveReason',el=>el.selectedIndex=1);
        await submit();
        await page.waitForFunction(()=>calls.leaves.length===2);
        assert.equal((await calls()).leaves[1][1].start_date,await page.evaluate(()=>getRiyadhDateISO()));
        await page.evaluate(()=>renderView('requests'));
        await check(page,'#myRequests','requests-ar');
        assert.match(await text('#myRequests article'),/طلب إجازة/);
        assert.match(await text('#myRequests article'),/Layla/);
        await page.select('#myRequestState','rejected');
        assert.equal((await page.$$('#myRequests article:not([hidden])')).length,1);
        await page.click('#myRequests header .btn-primary');
        await page.$eval('#requestModal form',form=>{
            document.getElementById('requestLeaveStart').value='2026-03-07';
            document.getElementById('requestLeaveEnd').value='2026-03-09';
            syncRequestLeaveDatesToDays();
            document.getElementById('requestNumberOfDays').value='80';
            form.requestSubmit();form.requestSubmit();
        });
        await page.waitForFunction(()=>calls.generic.length===1);
        assert.deepEqual((await calls()).generic[0].slice(0,5),['me','Leave Request','Annual/Vacation',null,3]);
        await page.evaluate(()=>showNewRequestModal(true));
        await page.select('#requestType','Loan Request');
        await page.type('#requestLoanAmount','100');
        await page.type('#requestLoanReason','Example reason');
        await check(page,'#requestModal','loan-ar');
        assert.deepEqual(await page.$$eval('#requestModal :invalid',items=>items.map(el=>[el.id,el.validationMessage])),[]);
        assert.equal(await page.$eval('#toast-container',el=>getComputedStyle(el).pointerEvents),'none');
        await submit();
        await page.waitForFunction(()=>calls.generic.length===2);
        assert.deepEqual((await calls()).generic[1],['me','Loan Request',null,100,null,null,null,null,'Example reason']);
        await setup(page,'SUPERVISOR','en',320,'blocked');
        await check(page,'#leaveWorkspace','small');
        assert.equal(await page.$('#leaveWorkspace .btn-primary'),null);
        await setup(page,'ADMIN','en',1280);
        await page.evaluate(()=>renderView('leave_calculator'));
        await check(page,'.lv-report','report-en');
        assert.equal(await text('.lv-report tbody tr td:nth-child(6)'),'19');
        await page.type('.lv-report input','Amal');
        assert.equal((await page.$$('.lv-report tr:not([hidden])')).length,2);
        const csv=await page.evaluate(async()=>{
            const save = HTMLAnchorElement.prototype.click;
            const create = URL.createObjectURL;
            let file;
            HTMLAnchorElement.prototype.click=()=>{};
            URL.createObjectURL=blob=>{file=blob;return 'blob:synthetic';};
            try {downloadLeaveReport();return await file.text();}
            finally {HTMLAnchorElement.prototype.click=save;URL.createObjectURL=create;}
        });
        assert.match(csv,/Amal Said/);
        assert.doesNotMatch(csv,/Dana Ali/);
        await setup(page,'EMPLOYEE','en',768,'offline');
        assert.equal(await page.$('.lv-balance'),null);
        await page.evaluate(()=>renderView('requests'));
        assert.ok(await page.$('.lv-empty[role=alert]'));
        assert.equal(await page.evaluate(()=>Boolean(viewHTMLCache.leave || viewHTMLCache.requests)),false);
        assert.deepEqual(errors,[]);
        console.log('Leave calendar, permissions, approval routing, submission, request tracking and HR report passed.');
    } finally {await browser.close();}
})().catch(e=>{ console.error(e);process.exitCode=1; });
