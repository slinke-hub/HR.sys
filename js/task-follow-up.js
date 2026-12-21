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

    async function assignee(host,task) {
        const ids=[...new Set([task.assignee_id,...(task.assignee_ids||[])].filter(Boolean))];
        if (!host || !ids.includes(currentUser?.id) || !window.supabaseClient?.rpc ||
            task.archived_at || isMq20Profile() || !hasExplicitPageGrant('tasks') ||
            ['completed','approved','done','canceled','cancelled'].includes(String(task.status).trim().toLowerCase())) return;
        const epoch=viewSessionEpoch, actor=currentUser.id;
        const active=()=>epoch===viewSessionEpoch && currentUser?.id===actor && host.isConnected && window.activeTaskDetail?.id===task.id;
        try {
            const s=(await states(window.supabaseClient,[task.id],null,active,true)).get(task.id);
            if (!s || !active()) return;
            host.innerHTML=`<details class="fu-reply" ${pending(s)?'open':''}><summary>${pending(s)?L('Update requested','مطلوب تحديث'):L('Update progress','تحديث التقدم')}</summary>
                <form class="fu-form">
                ${s.step?`<p dir="auto">${esc(s.step)}</p><small>${L('Follow up on','تاريخ المتابعة')} · ${esc(s.follow)}</small>`:''}
                <label>${L('Delay reason','سبب التأخير')}<select>${Object.entries(reasons()).map(([k,v])=>`<option value="${k}" ${s.reason===k?'selected':''}>${v}</option>`).join('')}</select></label>
                <label>${L('Progress update','مستجدات التنفيذ')}<textarea required maxlength="500" rows="2">${esc(s.progress)}</textarea></label>
                <button type="submit" class="btn btn-primary">${L('Send update','إرسال التحديث')}</button><small role="status"></small>
                </form></details>`;
            const form=host.querySelector('form'),button=form.querySelector('button');
            form.onsubmit=async event=>{
                event.preventDefault();
                if (!active()||button.disabled) return;
                button.disabled=true;
                try {
                    await save(task.id,s.version,ids,'reply',form.querySelector('textarea').value,null,form.querySelector('select').value);
                    if (active()) {
                        showToast(L('Update saved','تم حفظ التحديث'),'success');
                        await assignee(host,task);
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

    return {states,classify,measures,people,peopleHeaders,personCells,percent,summary,match,panel,assignee,span,outcomes,reasons};
})();
