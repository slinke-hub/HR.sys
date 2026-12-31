import { appendFile,cp,readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

// This route is web-only. The database remains the authority for every call.
export async function buildTaskWorkspace(root, { retireV1 = false } = {}) {
 if (typeof retireV1 !== 'boolean') throw Error('Expected a boolean web retirement option');
 const target=resolve(root,'tm2');
 await cp(resolve(import.meta.dirname,'../src/task-workspace'),target,{recursive:true});
 const checklistCss='\n'+await readFile(resolve(target,'checklist.css'),'utf8');
 await appendFile(resolve(target,'workspace.css'),checklistCss);
 await appendFile(resolve(root,'css/components.css'),checklistCss);
 const app=resolve(root,'js/app.js');
 const v1=await readFile(app,'utf8');
 const anchor='<div class="task-v2-toolbar-right">';
 if(v1.split(anchor).length!==2)throw Error('Task toolbar changed');
 const link='<a class="btn btn-secondary" href="/?view=tasks&amp;workspace=2"><i data-lucide="panels-top-left"></i> ${taskDetailText("Task Manager V2","مدير المهام ٢")}</a>';
 // Default authorized web visits to V2. Keep the standalone URL valid
 // for bookmarks and isolate all board CSS and delegated form events.
 const [dates,adapter,workspaceSource,style,hostSource]=await Promise.all([
  ...['task-date.js','adapter.js','workspace.js','workspace.css'].map(file=>readFile(resolve(target,file),'utf8')),
  readFile(resolve(import.meta.dirname,'task-workspace-host.js'),'utf8')
 ]);
 function configureFallback(source) {
   const setting = "const fallbackUrl = '/?view=tasks&workspace=1';";
   if (source.split(setting).length !== 2) throw Error('Task fallback setting changed');
   return retireV1 ? source.replace(setting, "const fallbackUrl = '';") : source;
 }
 const workspace = configureFallback(workspaceSource);
 const host = configureFallback(hostSource);
 if (retireV1) await writeFile(resolve(target,'workspace.js'), workspace);
 // Scope the page selector only. A word boundary also matches the hyphen in .comment-body.
 const css=style.replace(/^(\s*)body(?=[.{])/gm,'$1.workspace-body').replaceAll(':root','.workspace-body')
  + '\n:host{display:block;min-width:0;max-width:100%;isolation:isolate}.workspace-body{border-radius:12px;overflow:hidden}#app{height:var(--workspace-height,80dvh)}'
  + '\nheader,.tools{flex-wrap:wrap;height:auto;min-height:3.6rem;padding-block:.45rem}nav{overflow-x:auto;max-width:100%}.tools .search{min-width:9rem}.tools .select{max-width:100%}.tools button{flex-shrink:0}';
 const embedded=dates+'\n'+adapter+'\n'+workspace+'\n'+`
export function mount(host,bridge){
 const root=host.attachShadow({mode:'open'});
 const style=document.createElement('style');
 style.textContent=${JSON.stringify(css)};
 root.innerHTML='<div class="workspace-body"><div id="app" aria-live="polite"></div><dialog id="popup"></dialog><div id="toast" role="status" hidden></div>';
 root.prepend(style);
 const panel=host.closest('#viewContainer'),nav=document.querySelector('.sidebar');
 const compact=matchMedia('(max-width:1024px), (max-width:1366px) and (any-pointer:coarse)');
 const size=()=>{
   const top=Math.max(0,host.getBoundingClientRect().top+(panel?.scrollTop||0));
   let height=Math.max(430,window.innerHeight-top-24);
   if(compact.matches){
     const viewport=window.visualViewport;
     const bottom=viewport?.scale===1?viewport.height:window.innerHeight;
     const bar=nav?.getBoundingClientRect();
     const docked=bar?.width>window.innerWidth*.8&&bar.top>top&&getComputedStyle(nav).position==='fixed';
     height=Math.max(112,Math.min(bottom,panel?.getBoundingClientRect().bottom??bottom,docked?bar.top:bottom)-top-8);
   }
   host.style.setProperty('--workspace-height',height+'px');
 };
 const observer=new ResizeObserver(size);
 if(panel)observer.observe(panel);
 if(nav)observer.observe(nav);
 size();
 window.addEventListener('resize',size);
 window.visualViewport?.addEventListener('resize',size);
 const guard=new MutationObserver(()=>host.setAttribute('aria-busy',String(!!root.querySelector('dialog[open],[aria-busy=true]'))));
 guard.observe(root,{attributes:true,subtree:true,attributeFilter:['open','aria-busy']});
 const board=mountTaskWorkspace(root,bridge);
 return {...board,destroy(){guard.disconnect();observer.disconnect();window.removeEventListener('resize',size);window.visualViewport?.removeEventListener('resize',size);board.destroy()}};
}`;
 await writeFile(resolve(target,'embedded.mjs'),embedded);
 const digest=createHash('sha256').update(embedded).digest('hex').slice(0,16);
 let bundle=v1.replaceAll('\r\n','\n');
 function patch(needle,replacement){
   if(bundle.split(needle).length!==2)throw Error('Task integration anchor changed: '+needle.slice(0,54));
   bundle=bundle.replace(needle,()=>replacement);
 }
 function after(needle,extra){patch(needle,needle+'\n'+extra)}
 // Web-only entry points. V1 retains its own form and picker.
 after('window.openTaskAssigneePicker = function (taskId) {',
    '    if(taskWorkspaceHost.allowed())return taskWorkspaceHost.replace(taskId);');
 const preferred="    const preferredAssigneeId = selectedAssigneeId || (prefix === 'new' ? currentUser?.id : '');";
 patch(preferred,"    const preferredAssigneeId = prefix==='new'&&taskWorkspaceHost.allowed()?'':selectedAssigneeId || (prefix === 'new' ? currentUser?.id : '');");
 after("    const title = document.getElementById('taskTitle').value;",
   "    if(taskWorkspaceHost.allowed()&&!title.trim())return showToast(taskDetailText('Enter a title','أدخل عنواناً'),'warning');");
 const sidebar="    const activeSelection = String(window.taskV2SelectedProject || 'all');";
 patch(sidebar,"    const activeSelection = taskWorkspaceHost.allowed()?'all':String(window.taskV2SelectedProject || 'all');");
 after("    const repeatInterval = document.getElementById('taskRepeatInterval')?.value || 1;",`    if(taskWorkspaceHost.allowed()){
        if(repeatType!=='NONE'||!assigneeObj||assigneeObj.is_active===false||(taskListId&&!selectedTaskList))
            return showToast(taskDetailText('Check the list and assignee','تحقق من القائمة والمكلّف'),'warning');
        const projectLabel=projectId?document.getElementById('taskProject').selectedOptions[0]?.textContent:'';
        if(!await taskWorkspaceHost.reviewCreate(title,assigneeObj,selectedTaskList,projectLabel))return;
    }`);
 const links='            if (uploadedUrls.length > 0) {\n                const combinedLinks = [...new Set([...(createdTask.submission_links';
 patch(links,`            if(taskWorkspaceHost.allowed() && uploadedUrls.length!==createFileInput.files.length)
                showToast(taskDetailText('Task created. Check missing files in task details before retrying.','تم إنشاء المهمة. تحقق من المرفقات الناقصة في التفاصيل قبل إعادة الرفع.'),'warning');
`+links);
 if (!retireV1) after(anchor,'                        '+link);
 // The fallback pipeline is rendered before the V2 mount. Never pass an
 // unsupported date to Intl or silently clear it during an unrelated edit.
 patch('    const dueLabel = task.due_date\n',`    const dueLabel = task.due_date && !validTaskDay(task.due_date)
        ? taskDetailText('Check due date','تحقق من تاريخ الاستحقاق')
        : task.due_date\n`);
 patch('id="taskDue" class=', 'id="taskDue" max="9999-12-31" class=');
 after("    const due = document.getElementById('taskDue')?.value || null;",
       "    if (due && !validTaskDay(due)) return showToast(taskDetailText('Check due date','تحقق من تاريخ الاستحقاق'),'warning');");
 patch('        const due = formatDate(task.due_date);',`        const due = validTaskDay(task.due_date) ? task.due_date : '';
        document.getElementById('editTaskDue').max='9999-12-31';`);
 after("    const dueDate = document.getElementById('editTaskDue').value || null;",
       "    if (dueDate && !validTaskDay(dueDate)) return showToast(taskDetailText('Check due date','تحقق من تاريخ الاستحقاق'),'warning');");
 after('function clearSessionViewState() {','    taskWorkspaceHost.dispose();');
 after('const renderSessionEpoch = viewSessionEpoch;',`
    if (!viewId) return;
    taskWorkspaceHost.dispose();
    if ((viewId === 'tasks' || viewId === 'tasks_v2') &&
        (taskWorkspaceHost.selected() || window.viewHTMLCache.tasks?.includes('id="hrTaskWorkspace"'))) delete window.viewHTMLCache.tasks;`);
 // Keep the existing permission-scoped context and dialogs. Skip V1 board markup.
 const start='    return `\n        <div class="task-v2-shell ui02-task-shell';
 const mountWorkspace = '    if (taskWorkspaceHost.allowed()) return taskWorkspaceHost.container(watched,adminForm + taskAccessManagerModal);\n';
 if (retireV1) {
   // Keep the original source for mobile and the restricted profile. On the
   // web, build the shared dialogs first and avoid rendering a second board.
   const renderer = bundle.indexOf('async function renderTasksV2() {');
   const cards = bundle.indexOf('    const projectItems = projects.map(', renderer);
   const forms = bundle.indexOf('    const isRegularEmployee = currentUserRole', cards);
   const shell = bundle.indexOf(start, forms);
   const lists = '    const ownTaskLists = taskLists.filter(list => list.owner_id === currentUser.id);';
   const board = bundle.slice(cards, forms);
   const dialogs = bundle.slice(forms, shell);
   if (renderer < 0 || cards <= renderer || forms <= cards || shell <= forms ||
       board.split(lists).length !== 2 || !board.includes('const boardHTML =') ||
       !dialogs.includes('const adminForm =') || !dialogs.includes('const taskAccessManagerModal =')) {
     throw Error('Review task dialog and restricted view dependencies before retiring V1');
   }
   patch(board + dialogs, lists + '\n' + dialogs + mountWorkspace +
     "    if (!isMq20Profile() || !hasExplicitPageGrant('tasks')) return '';\n" + board.replace(lists, ''));
 } else {
   patch(start, mountWorkspace + start);
 }
 after('async function refreshTaskWorkspaceInBackground() {','    if (taskWorkspaceHost.allowed()) return taskWorkspaceHost.refresh();');
 const beforeWarehouse="        translateArabicInterface(viewContainer);\n        if (viewId === 'warehouse') {";
 patch(beforeWarehouse,`        translateArabicInterface(viewContainer);
        if (viewId === 'tasks' && taskWorkspaceHost.allowed()) {
            await taskWorkspaceHost.mount(viewContainer.querySelector('#hrTaskWorkspace'));
            if (renderSessionEpoch !== viewSessionEpoch || currentView !== viewId) return;
        }
        if (viewId === 'warehouse') {
`);
 after("        editTaskModal.classList.add('active');","        taskWorkspaceHost.startEdit(task,editTaskModal);");
 after('    const taskBeingEdited = window.taskCache?.[id];',`    if (!taskWorkspaceHost.acceptEdit(taskBeingEdited)) return;
    const editSession=taskWorkspaceHost.editSession();`);
 patch('    let titleI18n = task.title_i18n || {};','    if (editSession && editSession !== taskWorkspaceHost.editSession()) return;\n    let titleI18n = {...task.title_i18n};');
 after('    updates.title_i18n = titleI18n;',`    if (!dueDate && task.due_date && !validTaskDay(task.due_date)) delete updates.due_date;
    if (!taskWorkspaceHost.limitPatch(task,updates,replacementAttachmentIds.length)) return;`);
 patch('    const { error } = await db.updateTask(id, updates);',`
    const { error } = editSession?.touched.has('checklist')
        ? await taskWorkspaceHost.saveChecklist(editSession,updates)
        : await db.updateTask(id, updates);
    if (editSession && editSession !== taskWorkspaceHost.editSession()) return;
    if (editSession && error?.code==='PT409') {
        showToast(taskDetailText('Task changed. Reopen it before saving.','تغيرت المهمة. افتحها مجددًا قبل الحفظ.'),'warning');
        return;
    }
    if (!error && editSession) {
        if (replacementAttachmentIds.length) {
            const archive = await db.archiveTaskAttachments(id, replacementAttachmentIds);
            if (!archive.success) showToast(taskDetailText('Task saved. Check older files.', 'تم حفظ المهمة. تحقق من الملفات السابقة.'),'warning');
        }
        document.getElementById('editTaskModal').classList.remove('active');
        showToast(t('toast_task_updated_successfully'), "success");
        if(Object.keys(updates).length) db.triggerWebhooks('task_updated', {task_id:id,updates}).catch(()=>{});
        await taskWorkspaceHost.refresh();
        return;
    }`);
 after('window.openEditTaskModal = async function (id) {',"    if (taskWorkspaceHost.allowed() && !canCurrentUserUseFeature('task_edit')) return;");
 const found='    if (!window.taskCache?.[taskId]) {';
 patch(found,'    if (taskWorkspaceHost.open(taskId)) return;\n'+found);
 await writeFile(app,dates+'\n'+host.replace('__TM2_MODULE__','/tm2/embedded.mjs?asset='+digest)+'\n'+bundle);
 const page=resolve(target,'index.html');
 let html=await readFile(page,'utf8');
 for(const [,url] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
   const file=url.startsWith('/')?resolve(root,url.slice(1)):resolve(target,url);
   const id=createHash('sha256').update(await readFile(file)).digest('hex').slice(0,16);
   html=html.replace('"'+url+'"','"'+url+'?asset='+id+'"');
 }
 await writeFile(page,html);
}
