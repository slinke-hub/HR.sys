const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const {loadShell} = require('./web-shell-fixture.cjs');

test('loan edits submit only the visible fields and approved requests restart through confirmation', async t => {
    const browser = await puppeteer.launch({headless:true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await loadShell(page);
    await page.evaluate(() => {
        currentView = 'requests';
        currentUserRole = 'ADMIN';
        currentUser = {id:'actor'};
        currentUserProfile = {id:'actor',role:'ADMIN',department_id:'team'};
        window.appUserPermissions = ['requests'];
        window.appUserDisabledFeatures = [];
        const request = {id:'loan',employee_id:'worker',status:'APPROVED',created_at:'2026-01-01',
            request_type:'Loan Request',loan_amount:235,leave_type:'Annual/Vacation'};
        const workflow = {id:'wf',source_table:'requests',source_id:'loan',employee_id:'worker',
            status:'APPROVED',completed_at:'2026-01-04T12:00:00Z',current_step:1,
            steps:[{step_order:1,status:'APPROVED',approver_id:'reviewer',stage_key:'SUPERVISOR_MANAGER'}]};
        window.fixtureWorkflow = workflow;
        Object.assign(db,{
            fetchAllProfiles:async()=>[{id:'worker',full_name:'Example',department_id:'team'}],
            fetchRequestDirectory:async()=>[{employee_id:'worker',department_id:'team'}],
            fetchLeaveRequests:async()=>[],fetchExpenses:async()=>[],fetchGenericRequests:async()=>[request],
            fetchRequestApprovalWorkflows:async()=>[workflow],
            updateEmployeeRequest:async(table,id,data)=>{ window.sent = data; return {success:true}; },
            returnApprovedRequest:async(...args)=>{window.restarts.push(args); return {success:true}; }
        });
        window.restarts = [];
        renderView = async()=>{ viewContainer.innerHTML = await renderEmployeeRequestsWithApprovalHistory(); };
        document.body.classList.remove('login-screen');
    });
    for (const [lang,width] of [['en',1260],['ar',375]]) {
        await page.setViewport({width,height:820});
        await page.evaluate(async language=>{
            currentLang = language;
            document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
            await renderView();
            document.querySelector('.request-edit-button').click();
        },lang);
        const state = () => page.evaluate(()=>[...document.querySelectorAll('#employeeRequestEditForm input, #employeeRequestEditForm select')]
            .filter(e=>!e.disabled || e.getClientRects().length).map(e=>e.id.replace('employeeRequestEdit','')));
        assert.deepEqual(await state(),['Type','Amount']);
        await page.select('#employeeRequestEditType','Leave Request');
        assert.deepEqual(await state(),['Type','LeaveType','Start','End','Days']);
        await page.evaluate(()=>{
            employeeRequestEditStart.value='2026-01-02';
            employeeRequestEditEnd.value='2026-01-04';
            syncEmployeeRequestEditDays();
        });
        assert.equal(await page.$eval('#employeeRequestEditDays',el=>el.value),'3');
        await page.select('#employeeRequestEditType','Loan Request');
        assert.deepEqual(await state(),['Type','Amount']);
        await page.$eval('#employeeRequestEditForm', f=>f.requestSubmit());
        assert.deepEqual(await page.evaluate(()=>window.sent),{request_type:'Loan Request',loan_amount:'235'});
    }
    const access = await page.evaluate(async()=>{
        const available = async role=>{
            currentUserRole = role;
            await renderView();
            return !!document.querySelector('.request-return-approval-button');
        };
        const admin = await available('ADMIN');
        const unrelated = await available('MANAGER');
        fixtureWorkflow.steps[0].approver_id = 'actor';
        const supervisor = await available('SUPERVISOR');
        window.appUserDisabledFeatures=['request_approval'];
        const blocked = await available('MANAGER');
        window.appUserDisabledFeatures=[];
        fixtureWorkflow.status='PENDING';
        const pending = await available('MANAGER');
        fixtureWorkflow.status='APPROVED';
        const assigned = await available('MANAGER');
        window.showConfirmModal = (_,message,action)=>{window.confirmRestart=action;};
        document.querySelector('.request-return-approval-button').click();
        const before = restarts.length;
        await Promise.all([confirmRestart(),confirmRestart()]);
        return {admin,unrelated,supervisor,blocked,pending,assigned,before,restarts};
    });
    assert.deepEqual(access,{admin:true,unrelated:false,supervisor:false,blocked:false,pending:false,assigned:true,
        before:0,restarts:[['requests','loan','2026-01-04T12:00:00Z']]});
});
