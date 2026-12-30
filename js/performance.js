// One workspace, three separate page grants. Never cache an employee's review HTML.
const performanceCenter = (() => {
    const $ = id => document.getElementById(id);
    const L = (en,ar) => currentLang==='ar' ? ar : en;
    const safe = value => escapeHTML(String(value??'—'));
    const pages = {goals:'performance',reviews:'appraisals_beta',learning:'lms_beta'};
    const labels = () => ({
        goals:L('Goals & KPIs','الأهداف والمؤشرات'),reviews:L('Appraisals','تقييمات الأداء'),
        learning:L('Training','التدريب'),report:L('Performance report','تقرير الأداء'),full:L('Full report','التقرير الشامل')
    });
    const statusText = () => ({
        ACTIVE:L('Active','نشط'),OVERDUE:L('Overdue','متأخر'),COMPLETED:L('Completed','مكتمل'),
        DRAFT:L('Private draft','مسودة خاصة'),PUBLISHED:L('Awaiting response','بانتظار الرد'),
        ACKNOWLEDGED:L('Acknowledged','تم الاطلاع'),ENROLLED:L('Assigned','تم التكليف'),
        IN_PROGRESS:L('In progress','قيد التنفيذ')
    });
    const statusKeys = {
        goals:['ACTIVE','OVERDUE','COMPLETED'],reviews:['DRAFT','PUBLISHED','ACKNOWLEDGED'],
        learning:['ENROLLED','IN_PROGRESS','OVERDUE','COMPLETED']
    };
    const when = date => date && Number.isFinite(Date.parse(date)) ? new Date(date.slice(0,10)+'T12:00:00Z')
        .toLocaleDateString(L('en-GB','ar-SA-u-ca-gregory'),{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Riyadh'}) : '—';
    const number = n=>n==null?'—':Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
    const pct = (done,total)=>total ? Math.round(done*100/total) : null;
    const percent = n=>n==null?'—':n+'%';
    const button = (action,text,primary=false)=>`<button type="button" class="pf-btn${primary?' pf-primary':''}" onclick="performanceCenter.${action}">${text}</button>`;
    const notice = text=>`<p role="status" class="pf-message">${text}</p>`;
    const field = (name,control)=>`<label><span>${name}</span>${control}</label>`;
    const name = p => L(p?.full_name_en||p?.full_name,p?.display_name_ar||p?.full_name)||'—';
    const scopeLabel = s=>s.scope==='company'?L('Company','الشركة'):s.scope==='team'?L('My team & me','فريقي وأنا'):L('My records','سجلاتي');
    const viewKey = ()=>Object.keys(pages).filter(key=>hasExplicitPageGrant(pages[key])).join(',');
    let state;
    function scope() {
        const p=currentUserProfile;
        if (!currentUser?.id || p?.id!==currentUser.id || p.is_active===false || p.profileUnavailable ||
            window.originalUserRole || !Object.values(pages).includes(currentView) || !hasExplicitPageGrant(currentView)) return '';
        if (isAdminRole(currentUserRole) && isAdminRole(p.role)) return 'company';
        return ['MANAGER','SUPERVISOR'].includes(normalizeAccessValue(currentUserRole))?'team':'self';
    }
    function active(s) {
        return !!s && s===state && currentView===s.view && s.user===currentUser?.id && s.epoch===viewSessionEpoch &&
            s.scope===scope() && s.grants===viewKey();
    }
    function reset() {
        state=null;
        $('pfDialog')?.remove();
        $('performanceCenter')?.remove();
    }
    function canManage(s,id) {
        const p=s.people.get(id);
        return p && id!==s.user && (s.scope==='company'||(s.scope==='team' && p.manager_id===s.user));
    }
    function visible(s,kind,row) {
        const id=kind==='tasks'?row.assignee_id:row.employee_id;
        if (!s.people.has(id)) return false;
        if (kind!=='reviews') return true;
        if (row.status==='DRAFT') return row.reviewer_id===s.user && canManage(s,id);
        return ['PUBLISHED','ACKNOWLEDGED'].includes(row.status);
    }
    async function read(s) {
        const ids=[...s.people.keys()];
        const sections=s.tabs.filter(k=>k!=='report' && k!=='full');
        if (sections.includes('goals')) sections.push('tasks');
        const results=await Promise.all(sections.map(k=>db.fetchPerformanceRows(k,ids).catch(()=>null)));
        if (!active(s)) return;
        s.today=getRiyadhDateISO();
        s.missing=[];
        s.legacy=false;
        sections.forEach((key,i)=>{
            const result=results[i];
            if (!Array.isArray(result?.rows)) s.missing.push(key);
            s[key]=(result?.rows||[]).filter(r=>visible(s,key,r));
            if (key==='goals') s.legacy=!!result?.legacy;
            if (key==='tasks') return;
            s[key].sort((a,b)=>key==='reviews'?String(b.created_at).localeCompare(String(a.created_at)):
                String(a.due_date||'9999').localeCompare(String(b.due_date||'9999')));
        });
    }
    async function render(view) {
        reset();
        const level=scope();
        if (!level || view!==currentView) return notice(L('Performance access unavailable','لا تتوفر صلاحية الوصول للأداء'));
        const s=state={view,user:currentUser.id,epoch:viewSessionEpoch,scope:level,grants:viewKey(),
            tab:Object.keys(pages).find(k=>pages[k]===view),person:'',page:0,search:'',status:'',busy:false};
        s.tabs=s.grants.split(',');
        if (s.tabs.includes('goals')) s.tabs.push('report');
        const roster=level==='self'?[currentUserProfile]:(await db.fetchPerformanceRows('people',[s.user],level).catch(()=>null))?.rows;
        if (!active(s)) return '';
        s.people=new Map([[s.user,currentUserProfile]]);
        s.rosterError=!Array.isArray(roster);
        for (const p of (roster||[]).slice().sort((a,b)=>name(a).localeCompare(name(b)))) {
            if (p.id && p.is_active!==false && (level==='company'||p.manager_id===s.user)) s.people.set(p.id,p);
        }
        if (s.tabs.includes('report') && !s.rosterError && adminRights(s)) s.tabs.push('full');
        await read(s);
        if (!active(s)) return '';
        return `<section id="performanceCenter">${workspace(s)}</section>`;
    }
    function options(s,list,preferred) {
        return list.map(p=>`<option value="${safe(p.id)}" ${preferred===p.id?'selected':''}>${safe(name(p))}${p.id===s.user?L(' (me)',' (أنا)'):p.emp_index?' · '+safe(p.emp_index):''}</option>`).join('');
    }
    const subset = (s,kind)=>s.person?s[kind].filter(r=>(kind==='tasks'?r.assignee_id:r.employee_id)===s.person):s[kind];
    function status(r) {
        if (['COMPLETED','DONE'].includes(r.status)) return 'COMPLETED';
        if (r.due_date && r.due_date.slice(0,10)<state.today) return 'OVERDUE';
        return r.status;
    }
    function stats(s) {
        const data=[];
        function add(key,title,count,total,detail) {
            data.push(`<button data-section="${key}" aria-pressed="${s.tab===key}" onclick="performanceCenter.tab('${key}')">
                <span>${title}</span><strong><bdi>${count} / ${total}</bdi></strong>
                <progress max="${total||1}" value="${count}"></progress><small>${detail}</small></button>`);
        }
        for (const key of s.tabs) {
            if (s.missing.includes(key) || key==='report' || key==='full') continue;
            const rows=subset(s,key);
            const n=value=>rows.filter(r=>status(r)===value).length;
            if (key==='reviews') {
                const shared=rows.filter(r=>r.status!=='DRAFT').length;
                add(key,L('Reviews acknowledged','تقييمات تم الاطلاع عليها'),n('ACKNOWLEDGED'),shared,
                    L('Awaiting response','بانتظار الرد')+' · '+n('PUBLISHED'));
            } else {
                add(key,key==='goals'?L('Goals achieved','الأهداف المحققة'):L('Training completed','التدريب المكتمل'),
                    n('COMPLETED'),rows.length,L('Overdue','متأخر')+' · '+n('OVERDUE'));
            }
        }
        return `<div class="pf-stats">${data.join('')}</div>`;
    }
    function workspace(s) {
        const warnings=s.missing.map(k=>k==='tasks'?L('Tasks','المهام'):labels()[k]);
        if (s.rosterError) warnings.push(L('Directory · showing personal records only','الدليل · تظهر السجلات الشخصية فقط'));
        return `<div class="pf-head"><div><h2>${L('Performance & development','الأداء والتطوير')}</h2>
            <span>${scopeLabel(s)} · ${when(getRiyadhDateISO())}</span></div>
            <div class="pf-actions">${s.scope!=='self'?`<select aria-label="${L('Employee','الموظف')}" id="pfPerson" onchange="performanceCenter.person(this.value)">
                <option value="">${scopeLabel(s)}</option>${options(s,[...s.people.values()],s.person)}</select>`:''}
            ${button('refresh()',L('Refresh','تحديث'))}</div></div>
            ${warnings.length?notice(L('Unavailable','غير متاح')+' · '+warnings.join(' / ')):''}
            ${s.legacy?notice(L('Existing goals are read-only until KPI tracking is enabled.','الأهداف الحالية للقراءة فقط حتى تفعيل تتبع المؤشرات.')):''}
            ${s.tab==='full'?'':stats(s)}
            <div class="pf-panel"><nav>${s.tabs.map(k=>`<button aria-pressed="${s.tab===k}" onclick="performanceCenter.tab('${k}')">${labels()[k]}</button>`).join('')}</nav>
            ${s.tab==='full'?fullPanel(s):s.tab==='report'?report(s):list(s)}</div>`;
    }
    function list(s) {
        const k=s.tab;
        if (s.missing.includes(k)) return notice(L('Could not load these records. Refresh to retry.','تعذر تحميل السجلات. حدّث الصفحة لإعادة المحاولة.'));
        const actions={goals:['goal',L('New goal','هدف جديد')],reviews:['draft',L('New appraisal','تقييم جديد')],learning:['assign',L('Assign training','تعيين تدريب')]};
        const [act,text]=actions[k];
        const create=k==='goals'?!s.legacy:[...s.people.keys()].some(id=>canManage(s,id) && (!s.person || id===s.person));
        const keys=statusKeys[k].filter(v=>v!=='DRAFT'||s.scope!=='self');
        return `<div class="pf-tools"><input id="pfSearch" type="search" value="${safe(s.search)}" autocomplete="off"
            aria-label="${L('Search','بحث')}" placeholder="${L('Search records','بحث في السجلات')}" oninput="performanceCenter.filter()">
            <select id="pfFilter" aria-label="${L('Status','الحالة')}" onchange="performanceCenter.filter()">
                <option value="">${L('All statuses','كل الحالات')}</option>${keys.map(v=>`<option value="${v}" ${v===s.status?'selected':''}>${statusText()[v]}</option>`).join('')}</select>
            ${create?button(`open('${act}')`,text,true):''}</div><div id="pfRows">${rows(s)}</div>`;
    }
    function title(k,r) {
        if (k==='goals') return r.title;
        if (k==='reviews') return r.review_period||L('Appraisal','تقييم');
        return r.activity_title||r.training_courses?.title||L('Training','التدريب');
    }
    const metric = r=>r.target_value!=null && r.current_value!=null && Number(r.target_value)>0;
    function rows(s) {
        const k=s.tab;
        const selected=[];
        s[k].forEach((r,i)=>{
            const text=[title(k,r),name(s.people.get(r.employee_id)),r.metric_unit].join(' ').toLowerCase();
            if ((!s.person || r.employee_id===s.person) && (!s.status || s.status===status(r)) && text.includes(s.search.toLowerCase().trim())) selected.push(i);
        });
        if (!selected.length) return notice(L('No matching records','لا توجد سجلات مطابقة'));
        const start=s.page*12;
        return `<div class="pf-list">${selected.slice(start,start+12).map(i=>{
            const r=s[k][i], st=status(r);
            const action=k==='reviews' && r.status==='PUBLISHED' && r.employee_id===s.user?L('Respond','الرد'):
                k==='reviews' && st==='DRAFT'?L('Edit draft','تعديل المسودة'):L('Details','التفاصيل');
            let detail='';
            if (k==='goals' && metric(r)) {
                detail=`<bdi dir="ltr">${number(r.current_value)} / ${number(r.target_value)}</bdi> ${safe(r.metric_unit)}
                    <progress aria-label="${L('KPI progress','تقدم المؤشر')}" value="${Math.min(Number(r.current_value),Number(r.target_value))}" max="${Number(r.target_value)}"></progress>`;
            } else if (k==='learning') {
                detail=(r.required_training??r.training_courses?.is_mandatory)?L('Required','إلزامي'):L('Development','تطوير');
            } else if (r.rating) detail=L('Rating','التقدير')+' · <bdi>'+safe(r.rating)+' / 5</bdi>';
            else detail=L('No target recorded','لا توجد قيمة مستهدفة');
            const date=k==='reviews'?r.published_at||r.created_at:r.completion_date||r.due_date;
            return `<article><div><strong>${safe(title(k,r))}</strong><small>${safe(name(s.people.get(r.employee_id)))}</small></div>
                <div class="pf-value">${detail}</div><div><span class="pf-tag pf-${Object.hasOwn(statusText(),st)?st:"unknown"}">${statusText()[st]||'—'}</span>
                <small>${when(date)}</small></div>${button(`open('item',${i})`,action)}</article>`;
        }).join('')}</div><div class="pf-actions">${start?button(`filter(${s.page-1})`,L('Previous','السابق')):''}
        ${selected.length>start+12?button(`filter(${s.page+1})`,L('Next','التالي')):''}</div>`;
    }

    // The historical task score is an operational measure. Only reviewers enter ratings.
    function summary(s) {
        const map=new Map();
        for (const [id,p] of s.people) {
            if (!s.person || id===s.person) map.set(id,{name:name(p),index:p.emp_index,goals:0,achieved:0,
                overdue:0,tasks:0,done:0,late:0,learning:0,completed:0,published:0,acknowledged:0});
        }
        for (const r of s.goals||[]) {
            const item=map.get(r.employee_id);
            if (!item) continue;
            item.goals++;
            if (status(r)==='COMPLETED') item.achieved++;
            if (status(r)==='OVERDUE') item.overdue++;
        }
        for (const r of s.learning||[]) {
            const item=map.get(r.employee_id);
            if (!item) continue;
            item.learning++;
            if (r.status==='COMPLETED') item.completed++;
        }
        for (const r of s.reviews||[]) {
            const item=map.get(r.employee_id);
            if (!item || r.status==='DRAFT') continue;
            item.published++;
            if (r.status==='ACKNOWLEDGED') item.acknowledged++;
        }
        for (const r of s.tasks||[]) {
            const item=map.get(r.assignee_id);
            if (!item || ['CANCELLED','CANCELED','ARCHIVED'].includes(String(r.status).toUpperCase())) continue;
            item.tasks++;
            const st=status({...r,status:String(r.status).toUpperCase()});
            if (st==='COMPLETED') item.done++;
            if (st==='OVERDUE') item.late++;
        }
        const rows=[...map.values()];
        for (const r of rows) r.score=r.tasks?Math.max(0,Math.round(100*r.done/r.tasks-5*r.late)):null;
        return rows.sort((a,b)=>(b.score??-1)-(a.score??-1)||a.name.localeCompare(b.name));
    }
    const pdfKinds=()=>({
        all:L('All three reports','التقارير الثلاثة'),
        attendance:L('Attendance','الحضور والانصراف'),
        tasks:L('Tasks','المهام'),
        overall:L('Overall performance','الأداء العام')
    });
    const taskDates=()=>({
        created_at:L('Created date','تاريخ الإنشاء'),
        due_date:L('Due date','تاريخ الاستحقاق'),
        completed_at:L('Completion date','تاريخ الإنجاز')
    });
    function adminAccess(s,profile) {
        return (s?.tab==='report'||s?.tab==='full') && adminRights(s,profile);
    }
    function adminRights(s,profile=currentUserProfile) {
        return active(s) && s.scope==='company' && profile?.id===s.user &&
            profile.is_active===true && isAdminRole(profile.role) && !isMq20Profile(profile) &&
            canCurrentUserUseFeature('reports') && hasExplicitPageGrant('time') && window.taskReports?.allowed();
    }
    function pdfPanel(s) {
        if (!adminAccess(s) || s.rosterError) return '';
        const {from,to,kind,field:dateField}=s.pdf??={
            from:s.today.slice(0,8)+'01',to:s.today,kind:'all',field:'created_at'
        };
        const choices=(items,selected)=>Object.entries(items).map(([value,title])=>
            `<option value="${value}" ${value===selected?'selected':''}>${title}</option>`).join('');
        return `<form id="pfPdf" onchange="performanceCenter.pdfOptions()" onsubmit="event.preventDefault();performanceCenter.pdf()">
            <h3>${L('Admin PDF reports','تقارير الإدارة بصيغة PDF')}</h3>
            <small>${L('Both dates included · Riyadh time · Uses the employee selection above. Overall performance covers active employees.',
                'يشمل تاريخي البداية والنهاية بتوقيت الرياض ويعتمد اختيار الموظف أعلاه. يشمل الأداء العام الموظفين النشطين.')}</small>
            <div class="pf-pdf-fields">
            ${field(L('Report','التقرير'),`<select name="kind">${choices(pdfKinds(),kind)}</select>`)}
            ${field(L('From','من'),`<input name="from" dir="ltr" type="date" required min="0001-01-01" max="9999-12-30" value="${safe(from)}">`)}
            ${field(L('To','إلى'),`<input name="to" dir="ltr" type="date" required min="0001-01-01" max="9999-12-30" value="${safe(to)}">`)}
            ${field(L('Tasks by','المهام حسب'),`<select name="field" ${kind==='attendance'?'disabled':''}>${choices(taskDates(),dateField)}</select>`)}
            <button type="submit" class="pf-btn pf-primary">${L('Download PDF','تنزيل PDF')}</button>
            </div>
            <div role="status" aria-live="polite"></div>
        </form>`;
    }
    function fullPanel(s) {
        if (!adminAccess(s) || s.rosterError) return notice(L('Report unavailable','التقرير غير متاح'));
        const opts=s.full??={from:s.today.slice(0,8)+'01',to:s.today,field:'created_at'};
        return `<form id="pfPdf" class="pf-full" oninput="performanceCenter.pdfOptions()" onchange="performanceCenter.pdfOptions()" onsubmit="event.preventDefault();performanceCenter.pdf()">
            <h3>${L('Full employee report','تقرير الموظفين الشامل')}</h3>
            <small>${L('Attendance and tasks for the employee selection above. Both dates included, Riyadh time.','الحضور والمهام حسب اختيار الموظف أعلاه. يشمل التقرير تاريخي البداية والنهاية بتوقيت الرياض.')}</small>
            <div class="pf-pdf-fields">
                ${field(L('From','من'),`<input type="date" dir="ltr" name="from" required min="0001-01-01" max="9999-12-30" value="${safe(opts.from)}">`)}
                ${field(L('To','إلى'),`<input type="date" dir="ltr" name="to" required min="0001-01-01" max="9999-12-30" value="${safe(opts.to)}">`)}
                ${field(L('Tasks by','المهام حسب'),`<select name="field">${Object.entries(taskDates()).map(([k,v])=>`<option value="${k}" ${k===opts.field?'selected':''}>${v}</option>`).join('')}</select>`)}
                <button class="pf-btn pf-primary" type="submit">${L('Review report','عرض التقرير')}</button>
                <button type="button" class="pf-btn" id="pfSaveFull" onclick="performanceCenter.pdf(true)" disabled>${L('Download PDF','تنزيل PDF')}</button>
            </div>
            <div role="status" aria-live="polite"></div>
            <div id="pfPreview"></div>
        </form>`;
    }
    function reviewMarkup({tables,scope,from,to}) {
        const badge=(tone,text)=>`<span class="pf-mark pf-${tone}"><bdi>${safe(text)}</bdi></span>`;
        return `<div class="pf-period"><strong><bdi>${safe(scope)}</bdi></strong> · <bdi dir="ltr">${safe(from)} – ${safe(to)}</bdi></div>
        <div class="pf-key">${tables[0].banner.legend.map(([tone,text])=>badge(tone,text)).join('')}</div>
        ${tables.map(({name,banner,rows})=>{
            const [heads,...body]=rows;
            return `<details open>
                <summary>${safe(name)}</summary>
                <div class="pf-totals">${banner.metrics.map(([k,v])=>`<div><small>${safe(k)}</small><strong dir="ltr">${safe(v)}</strong></div>`).join('')}</div>
                ${banner.notes.map(n=>`<small>${safe(n)}</small>`).join('')}
                <div class="pf-scroll" tabindex="0" role="region" aria-label="${safe(name)}">
                <table><thead><tr>${heads.map(h=>`<th scope="col">${safe(h.text)}</th>`).join('')}</tr></thead>
                <tbody>${body.map(row=>`<tr>${row.map((c,i)=>`<td data-label="${safe(heads[i].text)}">${c.icon?badge(c.tone,c.text):`<bdi dir="${c.ltr?'ltr':'auto'}">${safe(c.text)}</bdi>`}</td>`).join('')}</tr>`).join('')}</tbody></table>
                </div></details>`;
        }).join('')}`;
    }
    function clearReview(s,form) {
        s.reviewHTML=null;
        form.querySelector('#pfPreview').replaceChildren();
        form.querySelector('#pfSaveFull').disabled=true;
        form.querySelector('[role=status]').textContent='';
    }
    function pdfOptions() {
        const s=state,form=$('pfPdf');
        if (!s || !form || !adminAccess(s) || s.busy) return;
        const {kind,from,to,field}=form.elements;
        if (s.tab==='full') {
            const next={from:from.value,to:to.value,field:field.value};
            if (Object.keys(next).some(k=>s.full[k]!==next[k])) clearReview(s,form);
            s.full=next;
            return;
        }
        field.disabled=kind.value==='attendance';
        s.pdf={kind:kind.value,from:from.value,to:to.value,field:field.value};
        form.querySelector('[role=status]').textContent='';
    }
    async function pdf(download=false) {
        const s=state,form=$('pfPdf');
        if (!s || !form || s.busy || !adminAccess(s) || !form.reportValidity()) return;
        pdfOptions();
        const full=s.tab==='full';
        if (full && download && !s.reviewHTML) return;
        if (full && !download) clearReview(s,form);
        const filter={...(full?{...s.full,kind:'full'}:s.pdf),person:s.person};
        const {kind,from,to,person,field}=filter;
        const notice=form.querySelector('[role=status]');
        if ((!full && !Object.hasOwn(pdfKinds(),kind)) || !Object.hasOwn(taskDates(),field) ||
            ![from,to].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)) || from>to || to>'9999-12-30') {
            notice.textContent=L('Choose valid dates. The end date cannot precede the start date.','اختر تاريخين صحيحين بحيث لا تسبق النهاية البداية.');
            return;
        }
        const lang=currentLang,client=window.supabaseClient;
        const valid=()=>adminAccess(s) && currentLang===lang && form===$('pfPdf') &&
            client===window.supabaseClient && person===s.person && form.isConnected &&
            form.elements.from.value===from && form.elements.to.value===to && form.elements.field.value===field;
        async function verify() {
            const session=await db.getCurrentUserProfile();
            if (!valid() || !acceptsSessionProfile(session,s.user) || !adminAccess(s,session.profile)) throw Error('Access changed');
        }
        const picker=$('pfPerson');
        s.busy=true;
        picker.disabled=true;
        form.querySelector('.pf-pdf-fields').inert=true;
        notice.textContent=L('Preparing your report…','جارٍ إعداد التقرير…');
        try {
            await verify();
            const roster=await db.fetchPerformanceRows('people',[s.user],'company');
            if (!valid()) return;
            if (!Array.isArray(roster?.rows)) throw Error('Roster unavailable');
            const people=new Map();
            for (const p of roster.rows) {
                if (p.id && p.is_active!==false && (!person || p.id===person))
                    people.set(p.id,name(p)+(p.emp_index==null?'':' · '+directoryId(p)));
            }
            if (!people.size) throw Error('Employee unavailable');
            const file=await TaskReportFiles.adminPdf({
                client,filter,people,active:valid,ar:lang==='ar',t:L,today:getRiyadhDateISO(),
                scope:person?people.get(person):scopeLabel(s),basis:taskDates()[field],
                review:async model=>{
                    await verify();
                    const html=reviewMarkup(model);
                    if (download && s.reviewHTML===html) return true;
                    s.reviewHTML=html;
                    form.querySelector('#pfPreview').innerHTML=html;
                    form.querySelector('#pfSaveFull').disabled=false;
                    notice.textContent=download?L('Records changed. Review the updated report before downloading.','تغيّرت البيانات. راجع التقرير المحدّث قبل التنزيل.'):L('Ready to review.','التقرير جاهز للمراجعة.');
                    return false;
                },
                attendance:attendanceLog,readTasks:()=>window.taskReports.adminRows(filter,valid)
            });
            if (!valid() || !file) return;
            await verify();
            if (!valid()) return;
            const link=document.createElement('a');
            const url=URL.createObjectURL(file);
            link.href=url;
            link.download='HRsys-'+kind+'-'+from+'-'+to+'.pdf';
            document.body.append(link);
            try { link.click(); } finally { link.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000); }
            notice.textContent=L('PDF prepared.','تم إعداد ملف PDF.');
        } catch {
            if (full) clearReview(s,form);
            if (form.isConnected) notice.textContent=L('Could not prepare a complete PDF. Check access and refresh to retry.',
                'تعذّر إعداد تقرير PDF كامل. تحقق من صلاحياتك وحدّث الصفحة للمحاولة مجددًا.');
        } finally {
            s.busy=false;
            picker.disabled=false;
            form.querySelector('.pf-pdf-fields').inert=false;
        }
    }
    function report(s) {
        const panel=pdfPanel(s);
        if (s.missing.length || s.rosterError) return panel+notice(L('Refresh the missing data before generating a report.','حدّث البيانات غير المتاحة قبل إنشاء التقرير.'));
        const data=summary(s);
        const heads=[L('Employee','الموظف'),L('Goals met','الأهداف المحققة'),L('Tasks done','المهام المنجزة'),
            L('Late tasks','المهام المتأخرة'),L('Task score','مؤشر المهام')];
        if (s.learning) heads.push(L('Training completed','التدريب المكتمل'));
        if (s.reviews) heads.push(L('Acknowledged','تم الاطلاع'));
        const ratio=(a,b)=>b?`${a} / ${b}`:'—';
        const total=data.reduce((n,r)=>n+r.goals,0);
        const done=data.reduce((n,r)=>n+r.achieved,0);
        return panel+`<div class="pf-head"><h3>${L('Goal completion','إنجاز الأهداف')} · ${percent(pct(done,total))}</h3>
            <div class="pf-actions">${button('print()',L('Print','طباعة'))}${button('download()',L('Export Excel','تصدير إكسل'),true)}</div></div>
            <div id="pfReport"><p>${L('All dates · Visible tasks only. Task score equals completion percentage minus 5 points per overdue task, with a minimum of zero. Appraisal ratings are separate.',
                'جميع التواريخ · المهام المتاحة فقط. مؤشر المهام هو نسبة الإنجاز مطروحًا منها ٥ نقاط لكل مهمة متأخرة وبحد أدنى صفر. تقدير التقييم مستقل.')}</p>
            <table><thead><tr>${heads.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>
            ${data.map((r,i)=>{
                const cells=[safe(r.name),ratio(r.achieved,r.goals),ratio(r.done,r.tasks),r.late,
                    r.score==null?'—':(i<3 && r.score>=85?'★ ':'')+r.score+' / 100'];
                if (s.learning) cells.push(ratio(r.completed,r.learning));
                if (s.reviews) cells.push(ratio(r.acknowledged,r.published));
                return `<tr>${cells.map((v,j)=>`<td data-label="${heads[j]}"><bdi>${v}</bdi></td>`).join('')}</tr>`;
            }).join('')}</tbody></table></div>`;
    }
    function output(print) {
        const s=state;
        if (!active(s) || s.tab!=='report' || !$('pfReport') || s.missing.length || s.rosterError) return;
        if (print) return window.printWithLetterhead(labels().report,`<p>${when(getRiyadhDateISO())}</p>`+$('pfReport').innerHTML);
        const rows=summary(s).map(r=>({
            [L('Employee','الموظف')]:String(r.name),[L('Employee number','رقم الموظف')]:r.index||'',
            [L('Goals','الأهداف')]:r.goals,[L('Achieved','المحقق')]:r.achieved,[L('Overdue goals','الأهداف المتأخرة')]:r.overdue,
            [L('Tasks','المهام')]:r.tasks,[L('Done','المنجز')]:r.done,[L('Late tasks','المهام المتأخرة')]:r.late,
            [L('Completion %','الإنجاز %')]:pct(r.done,r.tasks),[L('Task score / 100','مؤشر المهام / ١٠٠')]:r.score,
            ...(s.learning?{[L('Training','التدريب')]:r.learning,[L('Training completed','التدريب المكتمل')]:r.completed}:{}),
            ...(s.reviews?{[L('Reviews shared','التقييمات المنشورة')]:r.published,[L('Acknowledged','تم الاطلاع')]:r.acknowledged}:{})
        }));
        const sheet=XLSX.utils.json_to_sheet(rows),book=XLSX.utils.book_new();
        sheet['!cols']=Object.keys(rows[0]).map(()=>({wch:24}));
        XLSX.utils.book_append_sheet(book,sheet,'Performance');
        XLSX.writeFile(book,'SYS-HR-performance-'+getRiyadhDateISO()+'.xlsx');
    }

    function display(s) {
        if (active(s) && $('performanceCenter')) $('performanceCenter').innerHTML=workspace(s);
    }
    function tab(key) {
        const s=state;
        if (!active(s)||s.busy||!s.tabs.includes(key)) return;
        Object.assign(s,{tab:key,reviewHTML:null,search:'',status:'',page:0});
        display(s);
    }
    function person(id) {
        if (!active(state) || state.busy || (id && !state.people.has(id))) return;
        state.person=id;
        tab(state.tab);
    }
    function filter(page=0) {
        if (!active(state)||!$('pfRows')) return;
        Object.assign(state,{search:$('pfSearch').value,status:$('pfFilter').value,page});
        $('pfRows').innerHTML=rows(state);
    }
    const submit=(action,text,primary=true)=>`<button type="submit" value="${action}" class="pf-btn${primary?' pf-primary':''}">${text}</button>`;
    const details=(key,value)=>`<div class="pf-detail"><small>${key}</small><p>${safe(value)}</p></div>`;
    const notes=(text,value='',required=false)=>field(text,`<textarea name="notes" rows="4" maxlength="2000" ${required?'required':''}>${safe(value||'')}</textarea>`);
    const valueInput=(n,min)=>`<input name="value" type="number" min="${min}" max="999999999999.99" step="0.01" required value="${safe(n??'')}">`;
    function reviewFields(r) {
        const today=getRiyadhDateISO();
        const period=r?.review_period||today.slice(0,4)+' Q'+Math.ceil(Number(today.slice(5,7))/3);
        return field(L('Review period','فترة التقييم'),`<input name="period" required maxlength="50" value="${safe(period)}" ${r?.review_period?'readonly':''}>`)+
            field(L('Manager rating out of 5','تقدير المدير من ٥'),`<select name="rating" required>
            <option value="">${L('Select a rating','اختر التقدير')}</option>${[1,2,3,4,5].map(n=>`<option value="${n}" ${r?.rating===n?'selected':''}>${n} / 5</option>`).join('')}</select>`)+
            notes(L('Feedback and next steps','الملاحظات والخطوات القادمة'),r?.comments,true)+
            (r?`<label class="pf-check"><input type="checkbox" name="confirm" onchange="this.form.querySelector('[value=publish]').disabled=!this.checked">
                ${L('Share this final review with the employee. Publication is permanent.','مشاركة التقييم النهائي مع الموظف. لا يمكن التراجع عن النشر.')}</label>`:
                notice(L('Save a private draft first. Open the draft to publish it.','احفظ مسودة خاصة أولاً ثم افتحها للنشر.')))+
            `<div class="pf-actions">${submit('draft',L('Save draft','حفظ المسودة'),!r)}
            ${r?submit('publish',L('Publish','نشر')).replace('type="submit"','type="submit" disabled'):''}</div>`;
    }
    function form(s,r) {
        const k=s.tab;
        if (r) {
            if (k==='goals') return (r.description?details(L('Success criteria','معايير النجاح'),r.description):'')+
                details(L('Due date','تاريخ الاستحقاق'),when(r.due_date))+
                (metric(r)?details(L('Target','المستهدف'),number(r.target_value)+' '+r.metric_unit)+
                    field(L('Current value','القيمة الحالية'),valueInput(r.current_value,0))+
                    submit('progress',L('Save progress','حفظ التقدم')):notice(L('This goal has no measurable target.','لا توجد قيمة مستهدفة لهذا الهدف.')));
            if (k==='learning') return (r.learning_plan?details(L('Learning plan','خطة التعلم'),r.learning_plan):'')+
                details(L('Due date','تاريخ الاستحقاق'),when(r.due_date))+
                (r.completion_date?details(L('Completed on','تاريخ الإنجاز'),when(r.completion_date)):'')+
                (r.employee_id!==s.user?'':r.status==='ENROLLED'?submit('start',L('Start training','بدء التدريب')):
                    r.status==='IN_PROGRESS'?submit('complete',L('Mark completed','تأكيد الإكمال')):'');
            if (r.status==='DRAFT') return reviewFields(r);
            return details(L('Manager rating','تقدير المدير'),r.rating?'\u2066'+r.rating+' / 5\u2069':'—')+
                details(L('Manager feedback','ملاحظات المدير'),r.comments)+
                (r.status==='ACKNOWLEDGED'?details(L('Employee feedback','رد الموظف'),r.employee_feedback||'—'):
                r.employee_id===s.user?notes(L('Your feedback (optional)','ردك (اختياري)'))+
                    notice(L('Acknowledgment confirms receipt. Your response will be shared with your reviewer.','يؤكد الإقرار استلام التقييم. ستتم مشاركة ردك مع المراجع.'))+
                    submit('acknowledge',L('Acknowledge review','تأكيد الاطلاع')):'');
        }
        const people=[...s.people.values()].filter(p=>k==='goals'||canManage(s,p.id));
        const pick=field(L('Employee','الموظف'),`<select name="employee" required><option value="">${L('Select employee','اختر الموظف')}</option>
            ${options(s,people,s.person||(people.length===1?people[0].id:''))}</select>`);
        if (k==='reviews') return pick+reviewFields(null);
        return pick+field(k==='goals'?L('Goal','الهدف'):L('Training title','اسم التدريب'),'<input name="title" required maxlength="255">')+
            field(L('Due date','تاريخ الاستحقاق'),`<input type="date" name="due" min="${getRiyadhDateISO()}" required>`)+
            (k==='goals'?`<div class="pf-pair">${field(L('Target value','القيمة المستهدفة'),valueInput('',0.01))}
                ${field(L('Unit','الوحدة'),`<input name="unit" required maxlength="30" placeholder="${L('e.g. cases','مثال: معاملات')}">`)}</div>`:
                `<label class="pf-check"><input name="required" type="checkbox">${L('Required training','تدريب إلزامي')}</label>`)+
            notes(k==='goals'?L('Success criteria','معايير النجاح'):L('Learning plan','خطة التعلم'))+
            (k==='goals'?submit('goal',L('Create goal','إنشاء الهدف')):submit('assign',L('Assign training','تعيين التدريب')));
    }

    function open(action,index) {
        const s=state;
        if (!active(s) || s.busy || s.tab==='report'||s.tab==='full'||s.missing.includes(s.tab)||$('pfDialog')) return;
        const k=s.tab, r=action==='item'?s[k][index]:null;
        if (action==='item' && (!r || !visible(s,k,r))) return;
        if (!r && (k==='goals'?s.legacy:![...s.people.keys()].some(id=>canManage(s,id)))) return;
        const dialog=document.createElement('dialog');
        dialog.id='pfDialog';
        dialog.setAttribute('aria-labelledby','pfDialogTitle');
        const names={goals:L('New goal','هدف جديد'),learning:L('Assign training','تعيين التدريب'),reviews:L('New appraisal','تقييم جديد')};
        dialog.innerHTML=`<div class="pf-head"><h2 id="pfDialogTitle">${safe(r?title(k,r):names[k])}</h2>
            ${button('close()',L('Close','إغلاق'))}</div>
            ${r?`<p>${safe(name(s.people.get(r.employee_id)))} · ${statusText()[status(r)]||'—'}</p>`:''}
            <form>${form(s,r)}<div role="alert" id="pfError"></div></form>`;
        dialog.querySelector('form').onsubmit=event=>save(s,k,r,event);
        dialog.oncancel=event=>{if (s.busy) event.preventDefault();};
        dialog.onclose=()=>dialog.remove();
        document.body.append(dialog);
        dialog.showModal();
    }
    async function save(s,k,r,event) {
        event.preventDefault();
        if (!active(s) || s.busy || s.tab!==k || !$('pfDialog')?.open) return;
        const action=event.submitter?.value;
        const payload=Object.fromEntries(new FormData(event.target));
        const id=r?.employee_id||payload.employee;
        if (!s.people.has(id) || !action) return;
        const self=id===s.user;
        const allowed={
            goal:k==='goals' && !r && !s.legacy,
            progress:k==='goals' && r && metric(r),
            assign:k==='learning' && !r && canManage(s,id),
            start:k==='learning' && self && r?.status==='ENROLLED',
            complete:k==='learning' && self && r?.status==='IN_PROGRESS',
            draft:k==='reviews' && canManage(s,id) && (!r || (r.status==='DRAFT' && r.reviewer_id===s.user)),
            publish:k==='reviews' && canManage(s,id) && r?.status==='DRAFT' && r.reviewer_id===s.user && payload.confirm==='on',
            acknowledge:k==='reviews' && self && r?.status==='PUBLISHED'
        };
        if (!Object.hasOwn(allowed,action) || !allowed[action]) return;
        for (const key of Object.keys(payload)) payload[key]=payload[key].trim();
        if (['title','period','unit'].some(key=>key in payload && !payload[key]) ||
            (['draft','publish'].includes(action) && !payload.notes)) {
            $('pfError').textContent=L('Fill in the required fields.','أكمل الحقول المطلوبة.');
            return;
        }
        delete payload.employee;
        delete payload.confirm;
        if (action==='assign') payload.required=payload.required==='on';
        if (r) Object.assign(payload,{id:r.id,revision:r.revision});
        s.busy=true;
        const dialog=$('pfDialog');
        dialog.inert=true;
        const saved=await db.savePerformanceAction(action,id,payload).catch(()=>false);
        if (!active(s)) return;
        if (!saved) {
            dialog.inert=false;
            s.busy=false;
            $('pfError').textContent=L('Save unconfirmed. Check the values and refresh before retrying.',
                'لم يتم تأكيد الحفظ. تحقق من القيم وحدّث الصفحة قبل إعادة المحاولة.')+
                (action==='draft' && !r?L(' Check for a review covering this period.',' تحقق من وجود تقييم لهذه الفترة.'):'');
            return;
        }
        await read(s);
        if (!active(s)) return;
        s.busy=false;
        dialog.remove();
        if (!r && s.person) s.person=id;
        tab(k);
        showToast(L('Saved','تم الحفظ'),'success');
    }
    return {render,reset,tab,person,filter,open,pdf,pdfOptions,
        refresh:()=>{if(active(state) && !state.busy) return renderView(state.view,true);},
        close:()=>{if(!state?.busy) $('pfDialog')?.close();},
        print:()=>output(true),download:()=>output(false)};
})();
window.resetPerformanceSession=performanceCenter.reset;
