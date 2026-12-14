// One session-owned snapshot feeds the header and the notification center.
// The preview never resolves signed attachment links while it is closed.
window.inbox = (() => {
    const $=id=>document.getElementById(id);
    const L=(en,ar)=>currentLang==='ar'?ar:en;
    const title=()=>L('Notifications','الإشعارات');
    const preview=()=>$('notificationsDropdown');
    const expanded=()=>preview()?.classList.contains('show');
    const center=()=>currentView==='notifications';
    function allowed() {
        if (!currentUser?.id || currentUserProfile?.is_active===false || !hasExplicitPageGrant('notifications')) return false;
        if (isAdminRole(currentUserRole)) return true;
        if (!canCurrentUserUseFeature('notifications') || window.appUserDisabledPages?.includes('notifications')) return false;
        const dept=currentUserProfile?.department_id||currentUser.department_id;
        return !(window.appRolePermissionsCache||[]).some(r=>
            (normalizeAccessValue(r.role)===normalizeAccessValue(currentUserRole)||(dept&&r.role==='DEPT_'+dept))
            && (r.disabled_features?.includes('notifications')||r.disabled_pages?.includes('notifications')));
    }
    const rendered=new WeakMap();
    let state;
    const active=s=>state===s && s.user===currentUser?.id && s.epoch===viewSessionEpoch && allowed();
    function reset() {
        state=null;
        rendered.delete(preview());
        notificationNavigationCache.clear();
        preview()?.replaceChildren();
        window.toggleNotifications?.(false);
        updateNotificationBadge(0);
    }
    function sync() {
        const enabled=allowed();
        const button=$('headerNotificationsButton');
        if (button) {
            button.parentElement.hidden=!enabled;
            button.title=title();
        }
        if (preview()) preview().setAttribute('aria-label',title());
        if ($('profileNotificationsLink')) $('profileNotificationsLink').hidden=!enabled;
        if (state && !active(state)) reset();
        if (enabled && !state) state={user:currentUser.id,epoch:viewSessionEpoch,rows:[],unread:null,count:null,
            seq:0,ready:false,failed:false,writing:false,filter:'all',query:'',pending:null};
        if (state) updateNotificationBadge(state.count??0);
        return state;
    }
    const sections=()=>({
        tasks:['list-checks',L('Tasks','المهام')], requests:['file-check',L('Requests','الطلبات')],
        documents:['files',L('Documents','المستندات')], payroll:['receipt',L('Payroll','الرواتب')],
        time:['clock',L('Attendance','الحضور')], performance:['target',L('Performance','الأداء')],
        projects:['folder',L('Projects','المشاريع')], crm:['briefcase-business',L('CRM','العملاء')],
        ats_beta:['users',L('Recruitment','التوظيف')],approvals:['check-check',L('Approvals','الاعتمادات')],
        other:['bell',L('General','عام')]
    });
    const routes=new Set(['dashboard','tasks','requests','leave','time','documents','expenses','performance',
        'projects','project-command-center','crm','clients','approvals','profile','payroll','ats_beta','lms_beta','appraisals_beta','my-day']);
    function target(n) {
        const event=String(n.event_type||'');
        let url;
        try { if(n.action_url) url=new URL(n.action_url,window.location.origin); } catch {}
        const value=k=>url?.searchParams.get(k)||'';
        const id=v=>/^[a-zA-Z0-9_-]{1,100}$/.test(String(v||'')) ? String(v) : '';
        const task=id(n.task_id||value('task'));
        const project=id(n.metadata?.project_id||value('project'));
        const todo=id(n.metadata?.project_todo_id||value('todo'));
        const request=id(value('request')||n.metadata?.request_id||n.metadata?.source_id);
        let view=value('view');
        if (event==='crm_design_task_approval_requested') view='approvals';
        else if (task) view='tasks';
        else if (project && todo) view='projects';
        else if (!routes.has(view)) {
            const prefix=event.split('_')[0];
            const fallback={request:'requests',leave:'leave',expense:'expenses',document:'documents',payroll:'payroll',
                payslip:'payroll',attendance:'time',project:'projects',crm:'crm',task:'tasks',performance:'performance',
                recruitment:'ats_beta',training:'lms_beta',appraisal:'appraisals_beta'};
            view=Object.hasOwn(fallback,prefix)?fallback[prefix]:'';
            if (!view && /tasks/.test(url?.pathname||'')) view='tasks';
            if (!view && (/requests/.test(url?.pathname||'') || /request|leave|expense/i.test(n.message||''))) view='requests';
        }
        if (!routes.has(view)) view='';
        return {view,task,project,todo,request};
    }
    function section(view) {
        const key=({expenses:'requests',leave:'requests','project-command-center':'projects',
            appraisals_beta:'performance',lms_beta:'performance',clients:'crm'})[view]||view;
        return sections()[key]||sections().other;
    }
    // This bundled Lucide release scans the document. Scope replacements to new
    // placeholders so a refresh never detaches the bell during its click event.
    function icons(root) {
        if (!window.lucide) return;
        const nameAttr='data-inbox-icon';
        root.querySelectorAll('i[data-lucide]').forEach(el=>el.setAttribute(nameAttr,el.dataset.lucide));
        window.lucide.createIcons({nameAttr});
        root.querySelectorAll('[data-inbox-icon]').forEach(el=>el.removeAttribute(nameAttr));
    }
    const button=(action,icon,text,extra='')=>`<button type="button" class="in-action" data-in-action="${action}" ${extra}>
        <i data-lucide="${icon}" aria-hidden="true"></i>${text}</button>`;
    function retainFocus(root,html) {
        if (rendered.get(root)===html) return;
        rendered.set(root,html);
        const current=document.activeElement;
        const anchor=root.contains(current)?current.closest('[data-in-action]'):null;
        const ref=anchor?.closest('[data-note]')?.dataset.note;
        const scroll=root.scrollTop;
        root.innerHTML=html;
        icons(root);
        if (anchor) {
            const next=[...root.querySelectorAll('[data-in-action]')].find(b=>b.dataset.inAction===anchor.dataset.inAction &&
                b.closest('[data-note]')?.dataset.note===ref);
            (next||root.querySelector('button')||root).focus({preventScroll:true});
        }
        root.scrollTop=scroll;
    }
    function rows(s,compact) {
        const records=compact?s.rows.slice(0,6):s.filter==='unread'?(s.unread||s.rows.filter(n=>!n.is_read)):s.rows;
        const key=compact?'':directorySearchKey(s.query);
        const items=records.filter(n=>!key||directorySearchKey([localizeNotificationMessage(n.message),n.message,
            section(target(n).view)[1],n.metadata?.actor_name,n.metadata?.comment_text].join(' ')).includes(key));
        const empty=key?L('No matching notifications','لا توجد إشعارات مطابقة'):
            !compact&&s.filter==='unread'?L('You’re all caught up','قرأت جميع الإشعارات'):L('No notifications yet','لا توجد إشعارات بعد');
        const failure=s.failed?`<div class="in-empty" role="alert">${L('Could not refresh notifications.','تعذر تحديث الإشعارات.')}
            ${button('refresh','rotate-cw',L('Try again','إعادة المحاولة'))}</div>`:'';
        if (!items.length) return failure||`<div class="in-empty">${s.ready?empty:L('Loading…','جارٍ التحميل…')}</div>`;
        const lang=L('en-GB','ar-SA-u-ca-gregory');
        const dateFormat=new Intl.DateTimeFormat(lang,{timeZone:'Asia/Riyadh',day:'numeric',month:'short',year:'numeric'});
        const timeFormat=new Intl.DateTimeFormat(lang,{timeZone:'Asia/Riyadh',hour:'2-digit',minute:'2-digit'});
        const today=dateFormat.format(new Date());
        let lastDay='';
        const body=items.map(n=>{
            const date=new Date(n.created_at);
            const valid=Number.isFinite(date.getTime());
            const day=valid?dateFormat.format(date):'';
            const title=day===today?L('Today','اليوم'):day;
            const header=!compact&&lastDay!==day?`<h2>${title}</h2>`:'';
            lastDay=day;
            const stamp=valid?(compact&&day!==today?title:timeFormat.format(date)):'';
            const dest=target(n);
            return header+renderInboxRow(n,compact,section(dest.view),stamp,dest.view);
        }).join('');
        return failure+body+(!compact&&records.length===100?`<p class="in-empty">${L('Showing results from the latest 100 notifications.','تظهر النتائج من أحدث ١٠٠ إشعار.')}</p>`:'');
    }
    const count=s=>s.count==null?L('Unread total unavailable','عدد غير المقروء غير متاح'):
        L(`${s.count} unread`,`غير المقروء · ${s.count}`);
    function draw(s) {
        if (!active(s)) return;
        if (expanded()) {
            retainFocus(preview(),`<div class="in-preview-head"><strong>${title()}</strong>
                ${button('center','arrow-up-right',L('View all','عرض الكل'))}</div>${rows(s,true)}`);
            window.positionNotificationsDropdown();
        }
        if (!center()||!$('notificationCenter')) return;
        $('inCount').textContent=count(s);
        $('inAll').disabled=s.writing||s.count===0||!s.ready;
        $('notificationCenter').querySelectorAll('[data-in-action="tab"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===s.filter)));
        retainFocus($('inList'),rows(s,false));
    }
    function publish(s) {
        const notifs=[...(s.unread||[]),...s.rows];
        rememberNotifications(notifs);
        if (s.count!==null) updateNotificationBadge(s.count);
        draw(s);
    }
    async function refresh(options={}) {
        const s=sync();
        if (!s) return;
        const full=center(),attachments=full||expanded(),separate=full&&s.filter==='unread';
        const key=[full,attachments,separate].join();
        if (s.pending?.key===key && !options.force) return s.pending.promise;
        const seq=++s.seq;
        const query={limit:full&&!separate?100:6,resolveAttachments:attachments,reportFailure:true};
        const promise=(async()=>{
            let list,unread,total;
            try {
                [list,unread,total]=await Promise.all([db.fetchNotifications(query),
                    separate?db.fetchNotifications({...query,limit:100,unreadOnly:true}):null,
                    db.getUnreadNotificationCount(null)]);
            } catch { list=null; }
            if (!active(s)||seq!==s.seq) return;
            s.pending=null;
            s.failed=!Array.isArray(list)||(separate&&!Array.isArray(unread));
            if (s.failed) { draw(s);return; }
            const own=n=>n?.id&&(!n.user_id||n.user_id===s.user);
            s.rows=list.filter(own);
            s.unread=separate?unread.filter(own):null;
            s.count=Number.isSafeInteger(total)&&total>=0?total:null;
            s.ready=true;
            const fresh=s.rows.slice(0,6).some(n=>!n.is_read&&!knownNotificationIds.has(n.id));
            if (notificationsInitialized&&fresh&&options.playSound!==false) playNotificationRing();
            knownNotificationIds=new Set(s.rows.slice(0,6).map(n=>n.id));
            notificationsInitialized=true;
            publish(s);
        })();
        s.pending={key,promise};
        return promise;
    }
    async function mark(n) {
        const s=state;
        if (!s||!active(s)||s.writing) return false;
        if (n?.is_read) return true;
        if (!n && !window.confirm(L('Mark all notifications as read, including older ones?', 'تحديد جميع الإشعارات كمقروءة، بما فيها الإشعارات القديمة؟'))) return false;
        s.writing=true;
        let result;
        try { result=await (n?db.markNotificationRead(n.id):db.markNotificationsRead(s.user)); }
        catch { result=null; }
        if (!active(s)) return false;
        s.writing=false;
        if (!result?.success) {
            showToast(L('Could not update read status. Try again.','تعذر تحديث حالة القراءة. حاول مرة أخرى.'),'warning');
            return false;
        }
        ++s.seq;
        s.pending=null;
        const unseen=n&&!n.is_read&&notificationNavigationCache.get(String(n.id))?.is_read!==true;
        for (const item of [...s.rows,...(s.unread||[])]) if (!n||item.id===n.id) item.is_read=true;
        if (s.unread) s.unread=s.unread.filter(item=>!item.is_read);
        if (!n) s.count=0;
        else if (s.count!==null&&unseen) s.count=Math.max(0,s.count-1);
        publish(s);
        return true;
    }
    async function render() {
        const s=sync();
        if (!s) return `<p role="alert">${L('Notifications are unavailable for this account.','الإشعارات غير متاحة لهذا الحساب.')}</p>`;
        s.filter='all';
        s.query='';
        await refresh({playSound:false});
        if (!active(s)||!center()) return '';
        const search=L('Search notifications','بحث في الإشعارات');
        return `<section id="notificationCenter">
            <header class="in-head"><div><h1>${title()}</h1><p><span id="inCount" role="status">${count(s)}</span> · ${L('Riyadh time','توقيت الرياض')}</p></div>
            <div>${button('refresh','refresh-cw',L('Refresh','تحديث'))}
            ${button('bulk','check-check',L('Mark all as read','قراءة الكل'),'id="inAll" '+(s.count===0||!s.ready?'disabled':''))}</div></header>
            <div class="in-board"><div class="in-controls"><div role="group" aria-label="${title()}">
            <button type="button" data-in-action="tab" data-filter="all" aria-pressed="true">${L('Recent','الأخيرة')}</button>
            <button type="button" data-in-action="tab" data-filter="unread" aria-pressed="false">${L('Unread','غير المقروءة')}</button></div>
            <label><i data-lucide="search" aria-hidden="true"></i><input id="inSearch" type="search" dir="auto" autocomplete="off" maxlength="150" placeholder="${search}" aria-label="${search}"></label></div>
            <div id="inList" tabindex="-1">${rows(s,false)}</div></div></section>`;
    }
    document.addEventListener('input',e=>{
        if (e.target.id!=='inSearch'||!state||!active(state)) return;
        state.query=e.target.value;
        retainFocus($('inList'),rows(state,false));
    });
    document.addEventListener('click',async e=>{
        const el=e.target.closest('#notificationCenter [data-in-action],#notificationsDropdown [data-in-action]');
        const s=state;
        if (!el||!s||!active(s)) return;
        const n=notificationNavigationCache.get(el.closest('[data-note]')?.dataset.note);
        switch(el.dataset.inAction){
            case 'tab':
                s.filter=el.dataset.filter;
                draw(s);
                await refresh({playSound:false});
                break;
            case 'refresh':
                el.disabled=true;
                await refresh({playSound:false});
                el.disabled=false;
                break;
            case 'bulk': await mark(null); break;
            case 'read': if (n) await mark(n); break;
            case 'open': if (n) await window.openNotificationDestination(n.id); break;
            case 'approve': if (n?.task_id&&hasExplicitPageGrant('tasks')) await window.approveTaskCompletion(n.task_id); break;
            case 'center': window.toggleNotifications(false); await window.renderView('notifications'); break;
        }
    });
    return {reset,sync,render,refresh,mark,allowed,target,show(){const s=sync();if(s) draw(s);}};
})();
