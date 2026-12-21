const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({headless:true});
    try {
        for (const [lang,width] of [['en',1360],['ar',390]]) {
            const page = await browser.newPage();
            await page.setViewport({width,height:860});
            await loadShell(page);
            await page.evaluate(lang => {
                currentUser = {id:'peer'};
                currentUserRole = 'EMPLOYEE';
                currentUserProfile = {id:'peer',role:'EMPLOYEE',department_id:'dept',is_active:true,full_name:'Test Viewer'};
                currentLang = window.currentLang = lang;
                currentView = 'tasks';
                document.documentElement.lang=lang;
                document.documentElement.dir=lang==='ar'?'rtl':'ltr';
                document.body.classList.remove('login-screen');
                window.appUserPermissions=['tasks'];
                window.taskV2SelectedProject='all';
                window.sample={id:'example',title:'Team task',task_list_id:'list',status:'in_progress',
                    created_by:'former',assignee_id:'one',assignee_ids:['two','two'],supervisor_id:'supervisor',
                    watchers:['watcher'],can_open_task:false,card_people:[
                        {id:'one',full_name:'First Employee',display_name_ar:'الموظف الأول'},
                        {id:'two',full_name:'Other Employee',display_name_ar:'الموظف الثاني'},
                        {id:'former',full_name:'Previous <Creator>',display_name_ar:'منشئ المهمة'}
                    ]};
                const empty=async()=>[];
                Object.assign(db,{fetchUsers:async()=>[currentUserProfile],fetchTasks:async()=>[sample],
                    fetchTaskLists:async()=>[{id:'list',name:'Team',department_id:'dept',owner_id:'manager'}],
                    fetchMyDepartmentSupervisors:empty,fetchDepartments:empty,fetchTaskWatcherDirectory:empty,
                    fetchTaskListDepartmentDirectory:empty,fetchProjects:empty,fetchTaskEmployeeAccessGrants:empty,
                    watchedTaskUpdates:empty,fetchTaskComments:async()=>{throw Error('Unexpected discussion request');}});
            },lang);
            for (const mode of ['focus','list','board']) {
                const result=await page.evaluate(async mode=>{
                    window.taskV2Mode=mode;
                    const container=document.getElementById('viewContainer');
                    container.innerHTML=await renderTasksV2();
                    const board=mode==='board';
                    const card=container.querySelector(board?'.task-pipeline-card':'.task-v2-row');
                    const assigned=card.querySelector(board?'.task-assignee-full-name':'.task-focus-assignee strong');
                    const creator=card.querySelector(board?'.task-creator-full-name':'.task-focus-creator strong');
                    const before=[assigned.textContent,creator.textContent];
                    await window.openTaskDetailsModal('example');
                    const restricted=!canJoinTaskDiscussion(window.taskCache.example) &&
                        !canOpenTaskDetails(window.taskCache.example) &&
                        !document.getElementById('taskSidePanel').classList.contains('active');
                    const shown=[assigned,creator].every(el=>el.getBoundingClientRect().width>0 &&
                        el.scrollWidth<=el.clientWidth+2 && getComputedStyle(el).visibility!=='hidden');
                    patchCachedTaskNodes({...window.taskCache.example,assignee_id:'two',assignee_ids:['two']});
                    return {before,restricted,shown,after:assigned.textContent,
                        picker:window.taskAssigneeOptionsCache, injected:!!creator.querySelector('*')};
                },mode);
                assert.deepEqual(result.before,lang==='ar'?['الموظف الأول، الموظف الثاني','منشئ المهمة']:
                    ['First Employee, Other Employee','Previous <Creator>']);
                assert.equal(result.after,lang==='ar'?'الموظف الثاني':'Other Employee');
                assert.ok(result.restricted && !result.injected);
                assert.ok(result.shown,lang+' '+mode+' names must fit');
                assert.doesNotMatch(result.picker,/former|Previous/);
            }
            assert.deepEqual(await page.evaluate(()=>{
                const allowed={...sample,can_open_task:true};
                const archived={...allowed,archived_at:'2026-12-01'};
                return [canOpenTaskDetails(allowed),canJoinTaskDiscussion(allowed),
                    canJoinTaskDiscussion(archived),canJoinTaskDiscussion({...sample,created_by:'peer'}),
                    canEditTaskRecord({...sample,created_by:'peer'}),canChangeTaskStageRecord({...sample,assignee_id:'peer'})];
            }),[true,true,false,false,false,false]);
            const deletion = await page.evaluate(async () => {
                const task = {...sample,assignee_id:'peer',assignee_ids:['peer'],can_open_task:true,
                    transfer_removal_id:'handoff', task_list_id:null};
                const calls = [];
                Object.assign(db,{
                    fetchTasks:async()=>[task], fetchTaskComments:async()=>[],
                    resolveStorageReferences:async()=>[], fetchTaskAttachments:async()=>[],
                    deleteTask:async()=>{throw Error('Unexpected permanent deletion');},
                    removeTransferredTask:async(...args)=>{calls.push(args);return {success:true};}
                });
                window.scheduleTaskWorkspaceRefresh=()=>{};
                window.showToast=()=>{};
                window.taskV2Mode='list';
                document.getElementById('viewContainer').innerHTML=await renderTasksV2();
                const enabled=!!document.querySelector('.task-v2-row .task-pipeline-delete:enabled');
                const blocked=[{transfer_removal_id:null},{assignee_id:'other'},{can_open_task:false},
                    {assignee_ids:['peer','other']},{archived_at:'2026-12-01'},{status:'completed'}]
                    .every(change=>!canDeleteTaskRecord({...task,...change},null));
                window.appUserDisabledFeatures=['task_delete'];
                const disabled=!canDeleteTaskRecord(task,null);
                window.appUserDisabledFeatures=[];
                await window.openTaskDetailsModal(task.id);
                const button=document.querySelector('#taskSidePanel .task-transfer-delete');
                button.click();
                const pending=document.getElementById('confirmModal').classList.contains('show') && calls.length===0;
                window.closeConfirmModal();
                button.click();
                await document.getElementById('confirmModalBtn').onclick();
                return {enabled,blocked,disabled,pending,calls,removed:!window.taskCache.example};
            });
            assert.deepEqual(deletion,{enabled:true,blocked:true,disabled:true,pending:true,
                calls:[['example','handoff']],removed:true});
            const bulk = await page.evaluate(async () => {
                const base = {...sample,assignee_id:'peer',assignee_ids:['peer'],can_open_task:true,
                    task_list_id:null,transfer_removal_id:'individual'};
                const calls = [];
                const tasks = Array.from({length:46},(_,i)=>({...base,id:'b'+i,title:'Batch <title> '+i,
                    transfer_removal_id:'ref'+i,can_bulk_remove_transfer:true}));
                const container = document.getElementById('viewContainer');
                const absent = !container.querySelector('.task-transfer-bulk');
                db.fetchTasks = async()=>[...tasks,base,{...tasks[0],id:'shared',assignee_ids:['peer','other']}];
                db.removeTransferredTasks = async items=>{calls.push(items);return {success:true};};
                window.taskV2Mode = 'focus';
                container.innerHTML = await renderTasksV2();
                const button = container.querySelector('.task-transfer-bulk');
                const open = () => {
                    button.click();
                    return document.getElementById('transferSelection');
                };
                const closed = dialog=>new Promise(resolve=>dialog.addEventListener('close',()=>resolve(),{once:true}));
                const dialog = open();
                const boxes = dialog.querySelectorAll('.transfer-list input');
                const layout = dialog.open && dialog.scrollWidth<=dialog.clientWidth+1 &&
                    dialog.getBoundingClientRect().width<=innerWidth && !dialog.querySelector('title');
                const next = dialog.querySelector('[data-next]');
                const start = next.disabled && boxes.length===46;
                boxes[0].click();
                boxes[2].click();
                next.click();
                const review = dialog.querySelectorAll('.transfer-list label:not([hidden])').length===2 &&
                    next.textContent.includes('(2)') && !calls.length;
                dialog.querySelector('[data-back]').click();
                const restored = boxes[0].checked && boxes[2].checked && !boxes[1].checked;
                const canceled = closed(dialog);
                dialog.querySelector('[data-cancel]').click();
                await canceled;
                const stale = open();
                stale.querySelector('[data-all]').click();
                stale.querySelector('[data-next]').click();
                const failed = closed(stale);
                window.taskCache.b3.transfer_removal_id = 'changed';
                stale.querySelector('[data-next]').click();
                await failed;
                const safe = !calls.length && !!window.taskCache.b0;
                window.taskCache.b3.transfer_removal_id = 'ref3';
                const full = open();
                full.querySelector('[data-all]').click();
                const confirm = full.querySelector('[data-next]');
                confirm.click();
                const finished = closed(full);
                confirm.click();
                confirm.click();
                await finished;
                const complete = calls.length===1 && calls[0].length===46 && tasks.every(t=>
                    calls[0].some(i=>i.task_id===t.id && i.handoff_id===t.transfer_removal_id) && !window.taskCache[t.id]);
                const untouched = !!window.taskCache.example && !!window.taskCache.shared;
                return {absent,layout,start,review,restored,safe,complete,untouched};
            });
            assert.deepEqual(bulk,{absent:true,layout:true,start:true,review:true,restored:true,
                safe:true,complete:true,untouched:true});
            await page.close();
        }
        console.log('Task card creator, assignees, refresh and coworker privacy passed in all views and both languages.');
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
