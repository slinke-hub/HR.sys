// Shared by the weekly review and the assignee's task detail panel.
window.taskFollowUp = (() => {
    const L = (en,ar) => currentLang === 'ar' ? ar : en;
    const esc = value => escapeHTML(String(value ?? ''));
    const reasons = () => ({
        none:L('No blocker','لا يوجد عائق'), approval:L('Waiting for approval','بانتظار الموافقة'),
        client:L('Waiting for client','بانتظار العميل'), employee:L('Waiting for a colleague','بانتظار زميل'),
        resources:L('Missing resources','نقص الموارد'), technical:L('Technical issue','مشكلة تقنية'),
        other:L('Other','أخرى')
    });
    const outcomes = () => ({
        ontime:L('On time','في الموعد'), late:L('Completed late','اكتملت متأخرة'),
        overdue:L('Still overdue','متأخرة'), upcoming:L('Not yet due','لم يحن موعدها'),
        unknown:L('Missing dates','تواريخ ناقصة'), canceled:L('Canceled','ملغاة')
    });
    const pending = s => !!s.requested && (!s.replied || Date.parse(s.requested)>Date.parse(s.replied));
    const blocked = row => row.editable && row.state.reason && row.state.reason!=='none';
    const span = (a,b) => Math.round((Date.parse(b)-Date.parse(a))/86400000);
    function idleSince(day,today) {
        if (!day) return false;
        let count=0;
        // Count elapsed Riyadh calendar days after the last update, skipping Fridays.
        for (let d=Date.parse(today); d>Date.parse(day) && count<3; d-=86400000) {
            if (new Date(d).getUTCDay()!==5) count++;
        }
        return count===3;
    }

    async function states(client, ids, week, valid, personal=false) {
        const result=new Map();
        for (let i=0;i<ids.length;i+=150) {
            const chunk=ids.slice(i,i+150);
            const {data,error}=await client.rpc('task_follow_up_state',{p_ids:chunk,p_week:week,p_personal:personal});
            if (!valid()) return result;
            if (error || !data || Array.isArray(data)) throw Error('Follow-up read failed');
            for (const id of chunk) if (Object.hasOwn(data,id)) result.set(id,data[id]);
        }
        return result;
    }

    function classify(row,today) {
        const {group,state:s,cells:c}=row;
        row.editable=!c[9] && ['open','overdue'].includes(group);
        row.outcome=group==='canceled'?'canceled':!c[5]?'unknown':group==='done'?
            !c[6]?'unknown':c[6]<=c[5]?'ontime':'late':group==='overdue'?'overdue':'upcoming';
        row.activity=s.activity?getRiyadhDateISO(new Date(s.activity)):c[4];
        row.idle=row.editable && idleSince(row.activity,today);
        row.followDue=!!(row.editable && s.follow && s.follow<=today);
        row.attention=row.editable && !!(row.followDue || group==='overdue' || row.idle || blocked(row) || pending(s));
        return row;
    }
    function measures(rows) {
        const counts={};
        for (const key of Object.keys(outcomes())) counts[key]=rows.filter(r=>r.outcome===key).length;
        const measured=counts.ontime+counts.late+counts.overdue;
        const total=rows.length-counts.canceled;
        const done=rows.filter(r=>r.group==='done').length;
        return {counts,measured,done,total,open:total-done,
            rate:measured?Math.round(100*counts.ontime/measured):null,
            completion:total?Math.round(100*done/total):null};
    }
    const percent = n => n==null?'—':n+'%';
    function people(rows) {
        const byId=new Map();
        for (const r of rows) for (const p of r.assignees) {
            if (!byId.has(p.id)) byId.set(p.id,{...p,tasks:[]});
            byId.get(p.id).tasks.push(r);
        }
        return [...byId.values()].map(p=>({...p,...measures(p.tasks)}))
            .sort((a,b)=>b.open-a.open || a.name.localeCompare(b.name,currentLang));
    }
    const peopleHeaders=()=>[L('Employee','الموظف'),L('Assigned','المسندة'),L('Open','مفتوحة'),L('Done','منجزة'),L('Overdue','متأخرة'),L('On time','في الموعد')];
    const personCells=p=>[p.name,p.tasks.length,p.open,p.done,p.counts.overdue,percent(p.rate)];
    const delta = (a,b) => a==null||b==null?'—':(a>b?'+':'')+(a-b)+L(' pp',' نقطة');
    function summary(root, rows, prior, status, onFilter, onEmployee) {
        const m=measures(rows), labels=outcomes(), previous=measures(prior);
        const closing=rows.filter(r=>r.state.snapshot).map(r=>({...r,outcome:r.state.snapshot}));
        const closed=measures(closing);
        const changes=delta(m.rate,previous.rate);
        const list=people(rows);
        const chips=Object.keys(labels).filter(key=>m.counts[key]||status===key);
        const waiting=rows.filter(blocked);
        const repeated=Object.keys(reasons()).map(k=>[k,waiting.filter(r=>r.state.reason===k).length])
            .filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]);
        const signals=[
            ['attention',L('Needs attention','تحتاج متابعة'),rows.filter(r=>r.attention).length],
            ['idle',L('Inactive · 3 workdays','دون تحديث · ٣ أيام عمل'),rows.filter(r=>r.idle).length],
            ['blocked',L('Blocked','متعطلة'),waiting.length],
            ['pending',L('Awaiting reply','بانتظار الرد'),rows.filter(r=>r.editable && pending(r.state)).length]
        ];
        const button=(key,name,n)=>`<button type="button" data-focus="${key}" aria-pressed="${status===key}"><i class="fu-dot"></i>${name} <b>${n}</b></button>`;
        root.innerHTML=`<div class="fu-performance tr-panel">
            <div class="fu-heading"><div><h2>${L('Delivery performance','أداء التسليم')}</h2>
            <p>${L('Previous period','الفترة السابقة')} <bdi>${percent(previous.rate)}</bdi> · <bdi>${changes}</bdi></p></div>
            <div class="fu-rate"><bdi>${percent(m.rate)}</bdi> ${L('on time','في الموعد')}</div></div>
            <div class="fu-bar" aria-hidden="true">${chips.map(key=>`<span data-focus="${key}" style="flex:${m.counts[key]}"></span>`).join('')}</div>
            <div class="fu-chips">${chips.map(key=>button(key,labels[key],m.counts[key])).join('')}</div>
            <p>${L('On-time rate uses completed and overdue tasks with known dates. Canceled tasks do not affect completion.',
                'تُحسب نسبة الالتزام من المهام المنجزة والمتأخرة ذات التواريخ المعروفة. لا تؤثر المهام الملغاة في نسبة الإنجاز.')}</p>
            ${closing.length?`<p class="fu-close">${L('At Sunday close','عند الإقفال يوم الأحد')} · ${closing.length} ${L('matching tasks','مهام مطابقة')} · ${closed.counts.ontime} ${labels.ontime} · ${closed.counts.late} ${labels.late} · ${closed.counts.overdue} ${L('unfinished','غير منجزة')} · ${closed.counts.unknown} ${labels.unknown}</p>`:''}
        </div>
        <div class="fu-chips fu-signals">${signals.map(a=>button(...a)).join('')}</div>
        ${repeated.length?`<p class="fu-repeat">${L('Recurring blockers','عوائق متكررة')} · ${repeated.map(([k,n])=>reasons()[k]+' × '+n).join(' · ')}</p>`:''}
        ${list.length?`<details class="tr-panel fu-team"><summary>${L('Employee workload','عبء العمل حسب الموظف')} · ${list.length}</summary>
            <p>${L('Select a name to filter. Shared tasks count once per assignee and once in the overall total.',
                'اختر اسمًا للتصفية. تُحسب المهمة المشتركة مرة لكل مكلّف ومرة واحدة في الإجمالي.')}</p>
            <div class="fu-team-grid fu-labels">${peopleHeaders().map(h=>`<span>${h}</span>`).join('')}</div>
            ${list.map((p,i)=>`<button type="button" class="fu-team-grid" data-person="${i}">${personCells(p).map((v,j)=>`<span><small>${peopleHeaders()[j]}</small><bdi>${esc(v)}</bdi></span>`).join('')}</button>`).join('')}
        </details>`:''}`;
        root.onclick=event=>{
            const e=event.target.closest('button');
            if (e?.dataset.focus) onFilter(e.dataset.focus);
            if (e?.hasAttribute('data-person')) onEmployee(list[Number(e.dataset.person)].id);
        };
    }
    function match(row,key) {
        if (key==='blocked') return blocked(row);
        if (key==='pending') return row.editable && pending(row.state);
        if (key==='idle'||key==='attention') return row[key];
        return row.outcome===key;
    }

    async function save(task,version,members,action,note,date,reason) {
        const {data,error}=await window.supabaseClient.rpc('save_task_follow_up',{
            p_task:task,p_version:version||null,p_members:members,p_action:action,p_text:note.trim(),
            p_date:date||null,p_reason:reason||null
        });
        if (error || !data) throw Error('Follow-up was not saved');
        return data;
    }
    const errorText=()=>L('Could not save. Refresh the task and check access, dates and assignment.',
        'تعذر الحفظ. حدّث المهمة وتحقق من الصلاحيات والتاريخ والتكليف.');
    function panel(host,row,valid,reload) {
        if (!row) {host.hidden=true;host.replaceChildren();return;}
        host.hidden=false;
        const {state:s,cells:c}=row;
        const today=getRiyadhDateISO();
        const wait=pending(s) && Date.now()-Date.parse(s.requested)<86400000;
        const request=row.assignees.some(p=>p.id!==currentUser.id);
        host.innerHTML=`<div class="fu-caption">${L('Follow-up','المتابعة')}</div>
            <h3><bdi>${esc(c[0])}</bdi></h3><p><bdi>${esc(c[1])}</bdi>${row.group==='overdue'?' · '+span(c[5],today)+L(' days overdue',' أيام تأخير'):''}</p>
            <div class="fu-update"><b>${L('Latest progress','آخر مستجدات التنفيذ')}</b>
            <p dir="auto">${esc(s.progress||L('No progress update yet.','لا يوجد تحديث للتقدم بعد.'))}</p>
            ${s.reason?`<small>${reasons()[s.reason]}</small>`:''}
            <p>${L('Last activity','آخر نشاط')} · <bdi>${esc(row.activity)}</bdi></p></div>
            ${pending(s)?`<p>${L('Update requested','طُلب تحديث')} · ${getRiyadhDateISO(new Date(s.requested))}</p>`:''}
            ${row.editable?`<form class="fu-form">
                <label>${L('Next action','الخطوة التالية')}<textarea required maxlength="500" rows="2" placeholder="${L('What should happen next?','ما الخطوة التالية؟')}">${esc(s.step)}</textarea></label>
                <label>${L('Follow up on','تاريخ المتابعة')}<input type="date" required min="${today}" value="${esc(s.follow||today)}"></label>
                <div><button class="btn btn-secondary" type="submit" value="save">${L('Save plan','حفظ الخطة')}</button>
                ${request?`<button class="btn btn-primary" type="submit" value="request" ${wait?'disabled':''}>${L('Request update','طلب تحديث')}</button>`:''}</div>
                <small>${wait?L('Awaiting a reply. Reminders are available after 24 hours.','بانتظار الرد. يمكن التذكير بعد ٢٤ ساعة.'):L('Assignees can see the plan. Request update sends them an in-app notification.','يمكن للمكلّفين رؤية الخطة. طلب التحديث يرسل لهم إشعاراً داخل النظام.')}</small>
                <p role="status"></p></form>`:`<p dir="auto">${esc(s.step)}</p><p>${esc(s.follow)}</p>`}
            ${!c[9]?`<button class="fu-link" type="button">${L('Open task','فتح المهمة')} ↗</button>`:''}`;
        const active=()=>host.isConnected && valid();
        const link=host.querySelector('.fu-link');
        if (link) link.onclick=()=>{if (active()) window.openTaskNotification(row.id);};
        const form=host.querySelector('form');
        if (form) form.onsubmit=async e=>{
            e.preventDefault();
            if (!active() || form.ariaBusy==='true') return;
            const action=e.submitter?.value||'save';
            form.ariaBusy='true';
            form.querySelectorAll('button').forEach(b=>b.disabled=true);
            try {
                await save(row.id,s.version,row.assignees.map(p=>p.id),action,form.querySelector('textarea').value,form.querySelector('input').value);
                if (!active()) return;
                showToast(action==='save'?L('Plan saved','تم حفظ الخطة'):L('Update requested','تم طلب التحديث'),'success');
                reload();
            } catch {
                if (!active()) return;
                form.querySelector('p').textContent=errorText();
                form.ariaBusy='false';
                form.querySelectorAll('button').forEach(b=>b.disabled=b.value==='request' && wait);
            }
        };
    }

    async function assignee(host,task,batch=null) {
        const ids=batch?task.members:[...new Set([task.assignee_id,...(task.assignee_ids||[])].filter(Boolean))];
        if (!host || !ids.includes(currentUser?.id) || !window.supabaseClient?.rpc ||
            task.archived_at || isMq20Profile() || !hasExplicitPageGrant('tasks') ||
            ['completed','approved','done','canceled','cancelled'].includes(String(task.status).trim().toLowerCase())) return;
        const epoch=viewSessionEpoch, actor=currentUser.id;
        const active=()=>epoch===viewSessionEpoch && currentUser?.id===actor && host.isConnected &&
            (batch?batch.active():window.activeTaskDetail?.id===task.id);
        try {
            const s=batch?task:(await states(window.supabaseClient,[task.id],null,active,true)).get(task.id);
            if (!s || !active()) return;
            const caption=batch?`<bdi>${esc(getLocalizedTaskTitle(task)||L('Task','مهمة'))}</bdi>
                <small>${L('Due','الاستحقاق')} <bdi>${esc(task.due_date||'—')}</bdi></small>`:
                pending(s)?L('Update requested','مطلوب تحديث'):L('Update progress','تحديث التقدم');
            host.innerHTML=`<details class="fu-reply" ${!batch && pending(s)?'open':''}><summary>${caption}</summary>
                <form class="fu-form">
                ${s.step?`<p dir="auto">${esc(s.step)}</p><small>${L('Follow up on','تاريخ المتابعة')} · ${esc(s.follow)}</small>`:''}
                <label>${L('Delay reason','سبب التأخير')}<select>${Object.entries(reasons()).map(([k,v])=>`<option value="${k}" ${s.reason===k?'selected':''}>${v}</option>`).join('')}</select></label>
                <label>${L('Progress update','مستجدات التنفيذ')}<textarea required maxlength="500" rows="2">${esc(s.progress)}</textarea></label>
                <button type="submit" class="btn btn-primary">${L('Send update','إرسال التحديث')}</button>
                ${batch?`<button type="button" class="btn btn-secondary">${L('Open task','فتح المهمة')}</button>`:''}
                <small role="status"></small>
                </form></details>`;
            const form=host.querySelector('form'),button=form.querySelector('button');
            if (batch) form.querySelector('[type=button]').onclick=()=>{if (active()) batch.open(task.id);};
            form.onsubmit=async event=>{
                event.preventDefault();
                if (!active()||button.disabled) return;
                button.disabled=true;
                try {
                    await save(task.id,s.version,ids,'reply',form.querySelector('textarea').value,null,form.querySelector('select').value);
                    if (active()) {
                        showToast(L('Update saved','تم حفظ التحديث'),'success');
                        if (batch) batch.done(host);
                        else await assignee(host,task);
                    }
                } catch {
                    button.disabled=false;
                    form.querySelector('[role=status]').textContent=errorText();
                }
            };
        } catch {
            if (active()) host.textContent=L('Progress updates unavailable. Reopen the task to retry.','تعذر تحميل المتابعة. أعد فتح المهمة للمحاولة.');
        }
    }

    async function openBatch(noteId,valid) {
        if (!valid() || isMq20Profile() || document.getElementById('fuInbox')) return;
        const dialog=document.createElement('dialog');
        dialog.id='fuInbox';
        dialog.dir=currentLang==='ar'?'rtl':'ltr';
        dialog.setAttribute('aria-labelledby','fuInboxTitle');
        dialog.innerHTML=`<h2 id="fuInboxTitle">${L('Requested updates','التحديثات المطلوبة')}</h2>
            <p role="status">${L('Checking tasks…','جارٍ التحقق من المهام…')}</p>
            <div class="fu-inbox-list"></div>
            <button class="btn btn-secondary" type="button" autofocus>${L('Close','إغلاق')}</button>`;
        const close=dialog.querySelector('button'),list=dialog.querySelector('.fu-inbox-list'),status=dialog.querySelector('p');
        close.onclick=()=>dialog.close();
        dialog.onclose=()=>dialog.remove();
        document.getElementById('viewContainer').append(dialog);
        dialog.showModal();
        const active=()=>dialog.open && dialog.isConnected && valid();
        const update=()=>{
            const count=list.childElementCount;
            status.textContent=count?L(`Pending updates · ${count}. Select a task to reply.`,`التحديثات المعلقة · ${count}. اختر مهمة للرد.`):
                L('No updates are pending for this request.','لا توجد تحديثات معلقة لهذا الطلب.');
        };
        const batch={active,open(id){
            dialog.close();
            window.openTaskNotification(id);
        },done(host){
            const next=host.nextElementSibling||host.previousElementSibling;
            host.remove();
            update();
            (next?.querySelector('summary')||close).focus();
        }};
        try {
            const {data,error}=await window.supabaseClient.rpc('my_overdue_update_tasks',{p_notification:noteId});
            if (!active()) return;
            if (error || !Array.isArray(data)) throw Error();
            for (const task of data) {
                if (!task.members?.includes(currentUser.id)) continue;
                const host=document.createElement('div');
                list.append(host);
                assignee(host,task,batch);
            }
            update();
        } catch {
            if (active()) status.textContent=L('Could not load tasks. Reopen this notification to retry.',
                'تعذر تحميل المهام. أعد فتح الإشعار للمحاولة مجددًا.');
        }
    }

    async function bulk(root,rows,valid,reload) {
        if (root.querySelector('#fuBulk')) return;
        const dialog=document.createElement('dialog');
        dialog.id='fuBulk';
        dialog.setAttribute('aria-labelledby','fuBulkTitle');
        dialog.dir=currentLang==='ar'?'rtl':'ltr';
        dialog.innerHTML=`<h2 id="fuBulkTitle">${L('Overdue tasks','المهام المتأخرة')}</h2>
            <p role="status">${L('Checking recipients…','جارٍ التحقق من المستلمين…')}</p>
            <label class="fu-check" hidden><input type="checkbox" id="fuAll">${L('Select all','تحديد الكل')}</label>
            <div class="fu-choices" hidden></div>
            <div class="fu-form" hidden>
                <label>${L('Next step for tasks without a plan','الخطوة التالية للمهام التي لا توجد لها خطة')}
                    <textarea maxlength="500" required rows="2" dir="auto">${L('Please share your progress and any blockers.','يرجى توضيح ما تم إنجازه وأي عوائق.')}</textarea>
                </label>
                <label>${L('Follow up on','تاريخ المتابعة')}<input type="date" required></label>
            </div>
            <small hidden></small>
            <div class="fu-bulk-actions">
                <button type="button" class="btn btn-secondary" id="fuCancel" autofocus>${L('Cancel','إلغاء')}</button>
                <button type="button" class="btn btn-secondary" id="fuBack" hidden>${L('Back','رجوع')}</button>
                <button type="button" class="btn btn-primary" id="fuProceed" hidden></button>
            </div>`;
        const get=q=>dialog.querySelector(q);
        const title=get('h2'), status=get('[role=status]'), all=get('#fuAll'), list=get('.fu-choices');
        const form=get('.fu-form'), step=get('textarea'), date=get('[type=date]'), hint=get('small');
        const cancel=get('#fuCancel'), back=get('#fuBack'), next=get('#fuProceed');
        const today=getRiyadhDateISO(), limit=100;
        date.min=date.value=today;
        date.max=new Date(Date.parse(today)+366*86400000).toISOString().slice(0,10);
        let sending=false, refresh=false;
        const active=()=>dialog.open && dialog.isConnected && valid();
        dialog.oncancel=e=>{ if (sending) e.preventDefault(); };
        dialog.onclose=()=>{ dialog.remove(); if (refresh && valid()) reload(); };
        cancel.onclick=()=>dialog.close();
        root.append(dialog);
        dialog.showModal();

        function finish(message) {
            sending=false;
            refresh=true;
            list.hidden=all.parentElement.hidden=form.hidden=next.hidden=back.hidden=hint.hidden=true;
            status.textContent=message;
            cancel.disabled=false;
            cancel.textContent=L('Close','إغلاق');
            cancel.focus();
        }
        const choices=[];
        try {
            for (let start=0;start<rows.length;start+=limit) {
                const chunk=rows.slice(start,start+limit);
                const items=chunk.map(r=>({id:r.id,version:r.state.version||null,due:r.cells[5],members:r.assignees.map(p=>p.id)}));
                const {data,error}=await window.supabaseClient.rpc('bulk_overdue_requests',{p_items:items,p_send:false});
                if (!active()) return;
                if (error || !data || typeof data!=='object' || Array.isArray(data)) throw Error();
                items.forEach((item,i)=>{
                    if (!Object.hasOwn(data,item.id)) return;
                    const notify=data[item.id], row=chunk[i];
                    if (!Array.isArray(notify) || !notify.length || notify.some(id=>!item.members.includes(id))) throw Error();
                    const names=row.assignees.filter(p=>notify.includes(p.id)).map(p=>`<bdi>${esc(p.name)}</bdi>`);
                    choices.push({row,item:{...item,notify},names:names.join(' · ')});
                });
            }
        } catch {
            if (active()) finish(L('Could not verify recipients. Close to refresh.','تعذر التحقق من المستلمين. أغلق للتحديث.'));
            return;
        }
        if (!choices.length) {
            finish(L('No eligible overdue tasks. Unanswered requests can be repeated after 24 hours.',
                'لا توجد مهام متأخرة مؤهلة. يمكن تكرار الطلب بعد ٢٤ ساعة إذا لم يصل رد.'));
            return;
        }
        list.innerHTML=choices.map(({row,item,names})=>`<label class="fu-check"><input type="checkbox">
            <span><strong dir="auto">${esc(row.cells[0])}</strong><span>${names}</span>
            <small>${L('Due','الاستحقاق')} <bdi>${esc(item.due)}</bdi>${row.state.step?' · '+L('Plan retained','ستُحفظ الخطة الحالية'):''}</small></span></label>`).join('');
        const boxes=[...list.querySelectorAll('input')];
        const selection=()=>choices.filter((_,i)=>boxes[i].checked);
        function render(review) {
            const selected=selection(), count=selected.length;
            const recipients=selected.flatMap(c=>c.item.notify);
            const people=new Set(recipients).size;
            title.textContent=review?L('Review requests','مراجعة الطلبات'):L('Overdue tasks','المهام المتأخرة');
            status.textContent=review?
                L(`${count} ${count===1?'task':'tasks'} · ${people} ${people===1?'employee':'employees'} · ${people} ${people===1?'notification':'notifications'}`,
                    `المهام ${count} · الموظفون ${people} · الإشعارات ${people}`):
                L(`${count} of ${choices.length} selected · Up to 100 per batch`,`تم تحديد ${count} من ${choices.length} · حتى ١٠٠ مهمة في الدفعة`);
            hint.hidden=list.hidden=next.hidden=false;
            hint.textContent=review?L('Each employee gets one notification for all their selected tasks. Existing plans stay unchanged.',
                'يتلقى كل موظف إشعارًا واحدًا بجميع مهامه المحددة. تبقى الخطط الحالية دون تغيير.'):
                L('All eligible assignees are included on shared tasks. Unanswered requests are excluded for 24 hours.',
                'تشمل المهام المشتركة جميع المكلفين المؤهلين. تُستبعد الطلبات التي لم يُرد عليها لمدة ٢٤ ساعة.');
            all.parentElement.hidden=review;
            all.checked=count===Math.min(choices.length,limit);
            all.indeterminate=count>0 && !all.checked;
            all.parentElement.lastChild.textContent=choices.length<=limit?L('Select all','تحديد الكل'):
                count?L('Clear selection','مسح التحديد'):L('Select the first 100','تحديد أول ١٠٠ مهمة');
            boxes.forEach(box=>{
                box.parentElement.hidden=review && !box.checked;
                box.hidden=review;
                box.disabled=review || (!box.checked && count>=limit);
            });
            form.hidden=!review || selected.every(c=>c.row.state.step && c.row.state.follow);
            back.hidden=!review;
            next.disabled=!count || count>limit;
            next.textContent=review?L('Send requests','إرسال الطلبات'):L('Review','مراجعة');
        }
        all.onchange=()=>{
            const check=choices.length<=limit?all.checked:!selection().length;
            boxes.forEach((box,i)=>box.checked=check && i<limit);
            render(false);
        };
        list.onchange=()=>render(false);
        back.onclick=()=>{render(false); next.focus();};
        next.onclick=async()=>{
            if (!active() || sending || next.disabled) return;
            if (back.hidden) {
                render(true);
                list.scrollTop=dialog.scrollTop=0;
                back.focus({preventScroll:true});
                return;
            }
            step.setCustomValidity(step.value.trim()?'':L('Enter a next step.','أدخل الخطوة التالية.'));
            if (!form.hidden && (!step.reportValidity() || !date.reportValidity())) return;
            sending=cancel.disabled=back.disabled=next.disabled=step.disabled=date.disabled=true;
            status.textContent=L('Sending requests…','جارٍ إرسال الطلبات…');
            const items=selection().map(c=>c.item);
            try {
                const {data,error}=await window.supabaseClient.rpc('bulk_overdue_requests',{
                    p_items:items,p_send:true,p_step:form.hidden?null:step.value.trim(),p_follow:form.hidden?null:date.value
                });
                if (!active()) return;
                if (error || items.some(i=>JSON.stringify(data?.[i.id])!==JSON.stringify(i.notify))) throw Error();
                finish(L(`Requests sent · Tasks updated ${items.length}`,`تم إرسال الطلبات · عدد المهام ${items.length}`));
            } catch {
                if (active()) finish(L('Could not confirm delivery. Close to refresh and check pending requests before retrying.',
                    'تعذر تأكيد الإرسال. أغلق للتحديث وتحقق من الطلبات المعلقة قبل المحاولة مجددًا.'));
            }
        };
        render(false);
    }

    return {states,classify,measures,people,peopleHeaders,personCells,percent,summary,match,panel,assignee,span,outcomes,reasons,bulk,openBatch};
})();
