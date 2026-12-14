const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const page = await browser.newPage();
        await loadShell(page);
        await page.setViewport({width: 375, height: 760});
        const results = await page.evaluate(async () => {
            currentUser = {id:'viewer'};
            currentUserRole = 'EMPLOYEE';
            currentUserProfile = {...currentUser,role:'EMPLOYEE',is_active:true};
            currentLang = window.currentLang = 'en';
            currentView = 'clients';
            document.body.classList.remove('login-screen');
            window.appUserPermissions = ['tasks','clients','crm'];
            db.fetchClients = async () => [
                {id:'a', name:'أَحمد', phone:'+966 50-123-4567', company:'North', email:'sales@example.org'},
                {id:'b', name:'Mia', company:'South', lead_source:'Referral'}
            ];
            const el = id => document.getElementById(id);
            el('viewContainer').innerHTML = await renderClients();
            const matches = ['احمد north','٠٥٠١٢٣٤٥٦٧','EXAMPLE.ORG','referral','nobody',''].map(value => {
                const input = el('clientSearch');
                input.value = value;
                input.dispatchEvent(new Event('input'));
                return [...document.querySelectorAll('#clientDirectoryPanel tbody tr:not([hidden])')].map(x => x.id || 'empty');
            });
            currentView = 'tasks';
            db.resolveStorageReferences = db.fetchTaskAttachments = async () => [];
            const states = [];
            const task = {id:'abc', title:'Private', task_list_id:'list', created_by:'owner', status:'todo'};
            window.taskListsCache = [{id:'list',owner_id:'owner'}];
            const footer = document.querySelector('#taskSidePanel .side-panel-footer');
            for (const member of [{assignee_id:'viewer'}, {assignee_ids:['viewer']}, {watchers:['viewer']}, {},
                {watchers:['viewer'],archived_at:'2026-01-01'}]) {
                await prepareTeamworkTaskDetail({...task,...member});
                states.push(footer.style.display !== 'none');
            }
            const heading = el('taskUpdatesHeading').querySelector('button').textContent;
            currentLang = window.currentLang = 'ar';
            await prepareTeamworkTaskDetail({...task,watchers:['viewer']});
            const arabic = el('taskUpdatesHeading').querySelector('button').textContent;
            const posts = [];
            db.addTaskComment = async (...args) => {posts.push(args.slice(0,3));return {success:true};};
            el('detailsTaskId').value = task.id;
            el('taskCommentInput').value = 'Assigned';
            await handleTaskCommentSubmit({preventDefault(){}});
            db.watchedTaskUpdates = async (id,content) => {
                if (!content) return [];
                posts.push([id,content]);
                return [{content,profiles:{full_name:'Tester'}}];
            };
            await openUpdatesDialog('task','watched','Test');
            const send = async text => {
                el('updatesText').value = text;
                await el('updatesDialog').postUpdate(el('updatesText').form);
            };
            await send('<b>Test</b>');
            const safe = !document.querySelector('#updatesDialog b, #updatesDialog .deal-comment-reply-form') &&
                document.querySelector('#updatesDialog section').textContent.includes('<b>Test</b>');
            el('updatesDialog').close();
            window.appUserDisabledFeatures = ['crm_stage_change'];
            db.getDealCollaboration = async id => ({can_comment:id==='allowed',comments:[]});
            db.addCrmDealComment = async (...args) => {posts.push(args);return {success:true};};
            await openDealWorkflowModal('denied');
            const denied = getComputedStyle(el('updatesText').form).display === 'none';
            await send('Denied');
            el('updatesDialog').close();
            await openDealWorkflowModal('allowed');
            await send('Deal');
            el('updatesDialog').close();
            activeDealWorkflowContext = {deal:{id:'main'},workflow:{collaboration:{can_comment:true}}};
            el('workflowDealId').value = 'main';
            el('dealCommentInput').value = 'Reply';
            await submitCrmDealComment({currentTarget:el('dealCommentForm'),preventDefault(){}}, 'parent');
            return { matches, states, heading, arabic, posts, safe, denied };
        });
        assert.deepEqual(results, {
            matches:[['client-row-a'],['client-row-a'],['client-row-a'],['client-row-b'],['empty'],['client-row-a','client-row-b']],
            states:[true,true,true,false,false], heading:"What's New", arabic:'ما الجديد؟',
            posts:[['abc','viewer','Assigned'],['watched','<b>Test</b>'],['allowed','Deal',null],['main','Reply','parent']],
            safe:true,denied:true
        });
        console.log('PASS bilingual search, assignment, watcher, archive, gated deal and reply checks');
    } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
