// Included only in the hosted web bundle. All actions use the existing HR.sys
// session, task loaders, permission predicates and confirmation dialogs.
const taskWorkspaceHost = (() => {
    let running, pending, selection, watched = [];
    const key = () => 'hr.task.workspace.' + currentUser.id;
    function selected() {
        if (!currentUser?.id || isMq20Profile() || !hasExplicitPageGrant('tasks')) return false;
        // A workspace preference never grants access. Scope it to this user and tab.
        const url = new URL(location.href);
        const mode = url.searchParams.get('workspace');
        if (url.searchParams.get('view') === 'tasks' && ['1','2'].includes(mode)) {
            selection = { user: currentUser.id, mode };
            try { sessionStorage.setItem(key(),mode); } catch {}
            url.searchParams.delete('workspace');
            history.replaceState(history.state,'',url);
        }
        if (selection?.user === currentUser.id) return selection.mode === '2';
        // Only an explicit fallback choice overrides the default in this tab.
        try { return sessionStorage.getItem(key()) !== '1'; } catch { return true; }
    }
    function dispose() {
        document.getElementById('reviewScopedTask')?.close('back');
        if (running&&document.querySelector('#createTaskModal.active'))window.closeCreateTaskModal();
        if (running) document.getElementById('taskAssigneePickerModal')?.classList.remove('show');
        endEdit();
        running?.destroy();
        running = pending = null;
        watched = [];
    }
    const allowed = () => currentView === 'tasks' && selected();
    const container = (discussions, forms) => {
        watched = discussions || [];
        return '<div id="hrTaskWorkspace" data-no-translate></div>' + forms;
    };
    const validId = id => typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
    function permitted(id) {
        const record = validId(id) && window.taskCache?.[id];
        return record && !record.archived_at && canOpenTaskDetails(record) ? record : null;
    }
    function actions(id) {
        const task = permitted(id);
        if (!task) return {};
        const list = (window.taskListsCache || []).find(l => l.id === task.task_list_id);
        return {
            details: true,
            approve: !task.dependency_blocked && !isMq20Profile() && task.status==='Pending Approval'
                && (isTaskAdmin() || (!task.task_list_id && window.taskDepartmentManagerByName?.[task.department]===currentUser?.id)),
            finish: !!task.crm_workflow_kind && task.work_state==='ACTIVE' && ['todo','in_progress','review'].includes(task.status)
                && canChangeTaskStageRecord(task) && canCurrentUserUseFeature('task_complete'),
            edit: canCurrentUserUseFeature('task_edit') && canEditTaskRecord(task),
            remove: canCurrentUserUseFeature('task_delete') && canDeleteTaskRecord(task,list)
        };
    }
    // A partial legacy edit must not reset an unavailable assignee, list, old
    // attachment, watcher or an unrendered CRM field. Track real user edits.
    let editing;
    const fields = {
        Title:['title','title_i18n'], Description:['description'], Priority:['priority'],
        Start:['start_date'], Due:['due_date'], Estimate:['estimated_time'], Visibility:['visibility'],
        Watchers:['watchers'], Project:['project_id','visible_to'], MoveList:['project_id','task_list_id'],
        Department:['department','supervisor_id'], SubType:['sub_type'],
        MarketingDepartment:['marketing_department'], ContentType:['content_type'],
        DesignDescription:['description'], RegularUrl:['source_link'], DeliveryStatus:['delivery_status'],
        ContentLinks:['content_links','source_link'], SubmissionLinks:['submission_links','upload_link']
    };
    function startEdit(task,dialog) {
        endEdit();
        if (!running || !allowed()) return;
        const controller = new AbortController();
        const cell = dialog.querySelector('.edit-task-assignee-cell');
        const saved = cell?.style.display;
        if (cell) cell.style.display='none'; // Assignment has its own explicit confirmation.
        // The workspace editor owns due dates for scheduled tasks so a
        // reminder offset cannot get out of sync with a changed deadline.
        const due = dialog.querySelector('#editTaskDue');
        const wasDisabled = due?.disabled;
        if (due && running.native(task.id)) due.disabled=true;
        const followerBox=document.createElement('details');
        const title=document.createElement('summary');
        title.textContent=taskDetailText('Watchers • can open and comment','المتابعون • يمكنهم العرض والتعليق');
        followerBox.append(title);
        const original=new Set(task.watchers || []);
        const directory=new Set();
        const options=document.createElement('div');
        options.style.cssText='max-height:11rem;overflow:auto;padding:.5rem;display:grid;gap:.4rem';
        for(const person of window.taskWatcherDirectoryCache || []) {
            if (!validId(person.id) || person.is_active===false || directory.has(person.id))continue;
            directory.add(person.id);
            const label=document.createElement('label'),box=document.createElement('input');
            box.type='checkbox';box.value=person.id;box.checked=original.has(person.id);
            label.append(box,' ',window.formatEmployeeName(person) || person.id);
            options.append(label);
        }
        followerBox.append(options);
        if(directory.size && (task.watchers===null || Array.isArray(task.watchers)))dialog.querySelector('#editTaskDescription')?.after(followerBox);
        const touched = new Set();
        const checklist=running.legacyChecklist(task.id,()=>touched.add('checklist'));
        const links=checklist&&running.legacyLinks(task.id,()=>{
            touched.add('web_links');
            touched.add('checklist'); // use the same versioned, atomic task edit
        });
        if(links)dialog.querySelector('#editTaskDescription')?.closest('.description-area')?.after(links.box);
        if(checklist){
            const heading=document.createElement('div');
            heading.className='edit-task-section-heading';
            heading.textContent=taskDetailText('Checklist','قائمة التحقق');
            checklist.box.prepend(heading);
            dialog.querySelector('#editTaskDescription')?.closest('.description-area')?.after(checklist.box);
        }
        options.addEventListener('change',()=>touched.add('watchers'));
        const watchers=()=>[...[...original].filter(id=>!directory.has(id)),
            ...Array.from(options.querySelectorAll('input:checked'),box=>box.value)];
        const change = e => {
            const container=e.target.closest('#editTaskWatchersOptions,#editTaskContentLinks,#editTaskSubmissionLinks');
            const field=(container?.id || e.target.id || '').replace(/^editTask/,'').replace(/Options$/,'');
            for(const name of fields[field] || []) touched.add(name);
        };
        for(const type of ['input','change']) dialog.addEventListener(type,change,{signal:controller.signal});
        editing={id:task.id,stamp:task.updated_at,touched,watchers,checklist,links,stop(){
            links?.box.remove();
            checklist?.box.remove();
            followerBox.remove();
            if(due)due.disabled=wasDisabled;
            controller.abort();
            if(cell)cell.style.display=saved;
        }};
    }
    function endEdit(){editing?.stop();editing=null;}
    function acceptEdit(task){
        if(!running)return true;
        if(task && editing && allowed() && editing?.id===task?.id && editing?.stamp===task?.updated_at && actions(task.id).edit)return true;
        showToast(taskDetailText('Task changed. Reopen it before saving.','تغيرت المهمة. افتحها مجددًا قبل الحفظ.'),'warning');
        return false;
    }
    function limitPatch(task,patch,hasFiles){
        if (!running) return true;
        if (!acceptEdit(task))return false;
        const keep=new Set(editing.touched);
        if (keep.has('watchers')) patch.watchers=editing.watchers();
        if (keep.has('web_links')){
            patch.web_links=editing.links.read();
            if(!patch.web_links){
                editing.links.box.querySelector(':invalid')?.reportValidity();
                return false;
            }
        }
        if(hasFiles)for(const name of ['file_links','submission_links','upload_link'])keep.add(name);
        for(const name of Object.keys(patch))if(!keep.has(name))delete patch[name];
        if(Object.keys(patch).length||keep.has('checklist'))return true;
        showToast(taskDetailText('No changes to save.','لا توجد تغييرات للحفظ.'),'info');
        return false;
    }
    async function saveChecklist(session,patch){
        if(session!==editing||!allowed()||!actions(session.id).edit||!session.checklist)
            return {error:{code:'42501'}};
        const {box,read,version}=session.checklist;
        if(box.inert)return {error:{code:'busy'}};
        box.inert=true;
        try {
            const result=await window.supabaseClient.rpc('tm2_edit_legacy_task',{
                p_task_id:session.id,p_version:version,p_checklist:read(),p_patch:patch
            });
            if(!result.error&&Object.keys(patch).length)await db.flushTaskNotificationEmails();
            return result;
        } finally {box.inert=false}
    }
    document.addEventListener('click', event => {
        const copy = event.target.closest?.('#taskSidePanel .task-copy-link');
        if (copy) void copyTaskAddress(copy, text => showToast(text), currentLang === 'ar');
    });
    function tools() {
        const visible = (window.visibleTaskIds || []).map(id => window.taskCache?.[id]).filter(Boolean);
        const lists = (window.taskListsCache || []).filter(l => validId(l.id)).map(l => ({
            id:l.id, name:l.name, own:l.owner_id === currentUser.id,
            ids:visible.filter(t => t.task_list_id === l.id).map(t => t.id)
        }));
        return {
            locked:visible.filter(t=>t.can_open_task===false).map(t=>({
                id:t.id,task_list_id:t.task_list_id,title:t.displayTitle,priority:t.priority,status:t.status,due_date:t.due_date,
                project_id:t.project_id,created_by:t.created_by,...taskCardPeople(t)
            })),
            scoped:!!document.getElementById('standardTaskForm'),
            lists, watched:watched.filter(t=>validId(t.id)).map(({id,title})=>({id,title})),
            bulk:visible.filter(canBulkRemoveTransfer).length,
            createList:!!document.getElementById('taskListModal'),
            access:!!window.isMarketingDepartmentManager && !!document.getElementById('taskEmployeeAccessModal'),
            archive:hasExplicitPageGrant('archived_tasks'), reports:hasExplicitPageGrant('task_reports')
        };
    }
    async function mount(host) {
        if (!host || !allowed()) return;
        const epoch = viewSessionEpoch, actor = currentUser.id;
        const live = () => epoch === viewSessionEpoch && currentUser?.id === actor && host.isConnected && allowed();
        const bridge = {
            actor, live, actions, tools,
            reloadContext:()=>live()&&renderTasks(),
            createScoped(list,project){
                if(!live()||!canCurrentUserUseFeature('task_create')||!tools().scoped||list&&!tools().lists.some(l=>l.id===list)){
                    showToast(taskDetailText('This list is unavailable','القائمة غير متاحة'),'warning');return;
                }
                const form=document.getElementById('standardTaskForm');
                form.reset();
                document.getElementById('taskParentId').value='';
                const repeat=form.querySelector('.task-repeat-field');
                repeat.hidden=true;repeat.style.display='none';
                const old=window.taskV2SelectedProject;
                window.taskV2SelectedProject=list?'list_'+list:project||'all';
                try{window.toggleTaskV2Create()}finally{window.taskV2SelectedProject=old}
                const projectInput=document.getElementById('taskProject');
                if(project&&!list&&projectInput.value!==project){
                    window.closeCreateTaskModal();
                    showToast(taskDetailText('Project unavailable','المشروع غير متاح'),'warning');
                }
            },
            directory:()=>new Set(live()?getTaskAssignmentDirectory().map(p=>p.id):[]),
            reasons: mode=>mode==='blocked'?MY_DAY_BLOCKED_CATEGORIES:MY_DAY_WAITING_CATEGORIES,
            context(id) {
                const t=live()&&permitted(id);
                if(!t)return null;
                const prefix=t.work_state==='BLOCKED'?'blocked':'waiting';
                return {
                    watching:t.watchers?.includes(actor)===true,
                    list:(window.taskListsCache||[]).find(l=>l.id===t.task_list_id)?.name,
                    dependency:!!t.dependency_blocked, predecessor:t.blocking_task_title,
                    assigned:t.assignee_id===actor||t.assignee_ids?.includes(actor),
                    category:t[prefix+'_category'],note:t[prefix+'_note'],since:t[prefix+'_since'],
                    related:t[prefix+'_related_user_id'], department:t.department
                };
            },
            async dependencies(id){
                if(!live()||!permitted(id)||!db.fetchTaskDependencies)return [];
                const rows=await db.fetchTaskDependencies(id);
                return live()&&permitted(id)?rows:[];
            },
            async perform(t,action,values={}){
                if(!live())return false;
                await renderTasks();
                const row=live()&&permitted(t.id);
                if(!row||row.updated_at!==t.updated_at||row.status!==t.status||(row.dependency_blocked&&action!=='replace'))return false;
                if(action==='approve'&&actions(t.id).approve){
                    await window.approveTaskCompletion(t.id);
                    return true;
                }
                if(action==='replace'&&!t.native_task&&actions(t.id).edit&&values.people?.length){
                    const eligible=bridge.directory();
                    if(!values.people.every(id=>eligible.has(id)))return false;
                    const result=await db.assignTask(t.id,values.people);
                    if(result?.success&&live())await renderTasks();
                    return !!result?.success;
                }
                if(!bridge.context(t.id)?.assigned||!['todo','in_progress','review'].includes(row.status)
                    ||row.work_state!==t.work_state)return false;
                const args=[t.id,values.reason,values.related||null,values.note?.trim()||null];
                let result;
                if(action==='resume'&&['BLOCKED','WAITING'].includes(row.work_state))result=await db.resumeTaskProductivity(t.id);
                else if(row.work_state==='ACTIVE'&&t.operate&&bridge.reasons(action).some(([code])=>code===values.reason)){
                    if(action==='waiting')result=await db.markTaskWaiting(...args);
                    if(action==='blocked')result=await db.markTaskBlocked(...args);
                }
                if(result?.success&&live())await renderTasks();
                return !!result?.success;
            },
            language: currentLang,
            toggleLanguage: () => { if (live()) window.toggleLanguage(); },
            notificationText: localizeNotificationMessage,
            projectStatus: projectStatusLabel,
            people: id => permitted(id) ? taskCardPeople(permitted(id)) : null,
            busy: () => !!document.querySelector('#createTaskModal.active,#taskSidePanel.active,#editTaskModal.active,#taskListModal.active,#taskAssigneePickerModal.show,#transferSelection[open],#updatesDialog[open]'),
            async finish(t) {
                if (!live()) return;
                await renderTasks();
                if (!live()) return;
                const task=permitted(t.id);
                if (!task || task.dependency_blocked || task.updated_at!==t.updated_at || !canChangeTaskStageRecord(task) ||
                    !canCurrentUserUseFeature('task_complete') || task.status!==t.status) {
                    showToast(taskDetailText('Task unavailable or changed','تغيرت المهمة أو لم تعد متاحة'),'warning');
                    return;
                }
                // Preserve the completion note, CRM submission and manager approval flow.
                await window.taskV2ChangeStage(t.id,'completed');
            },
            async run(action,id) {
                if (!live()) return;
                if (action === 'archive' || action === 'reports') {
                    const target = action === 'archive' ? 'archived_tasks' : 'task_reports';
                    if (hasExplicitPageGrant(target)) return renderView(target);
                } else if (action === 'bulk' && tools().bulk) return window.openTransferSelection();
                else if (action === 'access' && tools().access) return window.openTaskEmployeeAccessModal();
                else if (action === 'watch') {
                    const item = tools().watched.find(t => t.id === id);
                    if (item) return window.openUpdatesDialog('task',id,item.title);
                } else if (action === 'listNew' && tools().createList) return window.openTaskListModal();
                else if (action === 'listEdit' || action === 'listRemove') {
                    if (tools().lists.some(l=>l.id===id && l.own)) {
                        if (action === 'listRemove') return window.handleDeleteTaskList(id);
                        if (tools().createList) return window.openTaskListModal(id);
                    }
                } else if (validId(id)) {
                    // Rehydrate from the existing permission-filtered source. Never open
                    // a previously cached row after a role or assignment change.
                    const version = permitted(id)?.updated_at;
                    await renderTasks();
                    if (!live()) return;
                    const record = permitted(id);
                    if (record && (action === 'details' || record.updated_at === version)) {
                        if (action === 'details') return window.openTaskDetailsModal(id);
                        if (action === 'edit' && actions(id).edit) return window.openEditTaskModal(id);
                        if (action === 'remove' && actions(id).remove) return window.handleDeleteTask(id);
                    }
                }
                showToast(taskDetailText('Unavailable or changed. Refresh and try again.', 'تغيرت البيانات أو لم تعد متاحة. حدّث الصفحة وحاول مجددًا.'),'warning');
                running?.refresh();
            }
        };
        host.textContent = taskDetailText('Loading tasks…','جارٍ تحميل المهام…');
        try {
            const module = await import('__TM2_MODULE__');
            if (!live()) return;
            host.replaceChildren();
            running = module.mount(host,bridge);
            await running.ready;
        } catch {
            if (live()) {
                const link = document.createElement('a');
                link.href = '/?view=tasks&workspace=1';
                link.textContent = taskDetailText('Workspace unavailable. Open V1','مساحة العمل غير متاحة. افتح الإصدار الأول');
                host.replaceWith(link);
                dispose();
            }
        }
    }
    async function refresh() {
        if (!running || !allowed()) return;
        if (pending) return pending;
        const active = running;
        pending = (async () => {
            const [,updates] = await Promise.all([renderTasks(),db.watchedTaskUpdates?.()]);
            if (active === running && allowed()) {
                watched = updates || [];
                active.refresh();
            }
        })().catch(()=>{}).finally(()=>{if(active===running) pending=null;});
        return pending;
    }
    // The existing department workflow owns the actual insert. Snapshot the
    // explicit selection for review and invalidate it on navigation.
    async function reviewCreate(title,user,list,project) {
        const form=document.getElementById('standardTaskForm');
        if(!allowed()||!user||user.is_active===false||!title.trim()||!form||form.inert)return false;
        const epoch=viewSessionEpoch, owner=currentUser.id;
        const dialog=document.createElement('dialog');
        dialog.className='modal-content';
        dialog.id='reviewScopedTask';
        dialog.innerHTML='<h2></h2><p dir="auto"></p><p></p><p></p><form method="dialog"><button value="back" class="btn btn-secondary" autofocus></button> <button value="yes" class="btn btn-primary"></button></form>';
        const [header,subject,recipient,scope]=dialog.children;
        header.textContent=taskDetailText('Review assignment','مراجعة الإسناد');
        subject.textContent=title;
        recipient.textContent=window.formatEmployeeName(user)||user.id;
        scope.textContent=list?.name||project||'';
        dialog.querySelector('[value=back]').textContent=taskDetailText('Back','عودة');
        dialog.querySelector('[value=yes]').textContent=taskDetailText('Confirm assignment','تأكيد الإسناد');
        form.inert=true;
        document.body.append(dialog);
        try{
            dialog.showModal();
            await new Promise(resolve=>dialog.onclose=resolve);
            return dialog.returnValue==='yes'&&epoch===viewSessionEpoch&&owner===currentUser?.id&&allowed()&&form.isConnected;
        }finally{form.inert=false;dialog.remove()}
    }
    return {reviewCreate,replace:id=>running?.replace(id),editSession:()=>editing,startEdit,acceptEdit,limitPatch,saveChecklist,selected,allowed,dispose,container,mount,refresh,
        open: id => validId(id) && running?.open(id)
    };
})();
