// Vacancy and applicant workflow. Only the selected application's contact and
// evaluation fields enter the dialog. The workspace is cleared on navigation.
const recruitmentDesk = (() => {
    const $ = id=>document.getElementById(id);
    const L = (en,ar)=>currentLang==='ar'?ar:en;
    const safe = v=>escapeHTML(String(v??'—'));
    const tabs = ()=>({
        applicants:L('Applicants','المتقدمون'),jobs:L('Vacancies','الشواغر'),interviews:L('Interviews','المقابلات'),
        approvals:L('Hiring approvals','اعتمادات التوظيف'),onboarding:L('Onboarding','التهيئة الوظيفية'),report:L('Analytics','التحليلات')
    });
    const stages = ()=>({
        APPLIED:L('Applied','طلب جديد'),SCREENING:L('Screening','الفرز'),INTERVIEW:L('Interview','مقابلة'),
        OFFERED:L('Offered','تم تقديم العرض'),HIRED:L('Hired','تم التوظيف'),REJECTED:L('Declined','مرفوض')
    });
    const statuses = ()=>({...stages(),OPEN:L('Open','مفتوح'),CLOSED:L('Closed','مغلق'),DRAFT:L('Draft','مسودة'),
        ENDED:L('Applications ended','انتهى التقديم'),PENDING:L('Awaiting approval','بانتظار الاعتماد'),
        RETURNED:L('Changes requested','مطلوب تعديل'),APPROVED:L('Approved','معتمد')});
    const steps = ()=>({
        account:L('Employee account created','إنشاء حساب الموظف'),contract:L('Employment contract confirmed','تأكيد عقد العمل'),
        documents:L('Documents checked','مراجعة المستندات'),equipment:L('Equipment and access ready','تجهيز الأجهزة والصلاحيات'),
        orientation:L('Orientation completed','إتمام التعريف بالعمل')
    });
    const actions = ()=>({
        create:L('New vacancy','شاغر جديد'),edit:L('Edit vacancy','تعديل الشاغر'),open:L('Open vacancy','فتح الشاغر'),
        close:L('Close vacancy','إغلاق الشاغر'),apply:L('Add applicant','إضافة متقدم'),screen:L('Start screening','بدء الفرز'),
        schedule:L('Schedule interview','جدولة مقابلة'),evaluate:L('Record evaluation','تسجيل التقييم'),
        request:L('Request approval','طلب الاعتماد'),approve:L('Approve offer','اعتماد العرض'),
        return:L('Request changes','طلب تعديلات'),offer:L('Record offer','تسجيل العرض'),hire:L('Confirm hire','تأكيد التوظيف'),
        reject:L('Decline application','رفض الطلب'),account:L('Set up employee account','إعداد حساب الموظف')
    });
    const button = (method,text,primary=false)=>`<button type="button" class="rc-btn${primary?' rc-main':''}" onclick="recruitmentDesk.${method}">${text}</button>`;
    const notice = text=>`<p class="rc-notice" role="status">${text}</p>`;
    const badge = key=>`<span class="rc-tag rc-${Object.hasOwn(statuses(),key)?key:'unknown'}">${statuses()[key]||'—'}</span>`;
    const fullName = c=>[c.first_name,c.last_name].filter(Boolean).join(' ')||'—';
    const initials = c=>[c.first_name,c.last_name].map(n=>Array.from(n||'')[0]||'').join('').toUpperCase();
    const day = d=>d && Number.isFinite(Date.parse(d))?new Date(d.length===10?d+'T12:00:00Z':d)
        .toLocaleDateString(L('en-GB','ar-SA-u-ca-gregory'),{timeZone:'Asia/Riyadh',year:'numeric',month:'short',day:'numeric'}):'—';
    const appointment = d=>d && Number.isFinite(Date.parse(d))?day(d)+' · '+
        new Date(d).toLocaleTimeString('en-GB',{timeZone:'Asia/Riyadh',hour:'2-digit',minute:'2-digit'}):'—';
    const stamp = ms=>new Date(ms+3*3600000).toISOString().slice(0,16);
    const doneCount = c=>Object.keys(steps()).filter(k=>c.onboarding?.includes(k)).length;
    const stepCount = ()=>Object.keys(steps()).length;
    const stage = c=>c.status==='INTERVIEW' && c.approval?c.approval:c.status;
    const jobStatus = j=>j.status==='OPEN' && j.closing_date && j.closing_date<getRiyadhDateISO()?'ENDED':j.status;
    let state;
    function scope() {
        const p=currentUserProfile;
        if (currentView!=='ats_beta' || !currentUser?.id || p?.id!==currentUser.id || p.profileUnavailable ||
            p.is_active===false || window.originalUserRole || !hasExplicitPageGrant('ats_beta')) return '';
        const role=normalizeAccessValue(p.role);
        if (isAdminRole(role) && isAdminRole(currentUserRole)) return 'company';
        if (role!==normalizeAccessValue(currentUserRole)) return '';
        return role==='HR MANAGER'?'company':role==='MANAGER'?'own':'';
    }
    const active = s=>!!s && state===s && s.epoch===viewSessionEpoch && s.user===currentUser?.id && s.access===scope();
    function reset() {
        if (state?.handoff) window.closeAddUserModal();
        state=null;
        $('rcDialog')?.remove();
        $('recruitmentDesk')?.remove();
    }
    async function read(s) {
        const result=await db.fetchRecruitment(s.access,s.user).catch(()=>null);
        if (!active(s)) return;
        s.error=!Array.isArray(result?.jobs) || !Array.isArray(result?.candidates);
        s.jobs=s.error?[]:result.jobs.filter(j=>j.id && (s.access==='company'||j.recruiter_id===s.user));
        s.byId=new Map(s.jobs.map((j,i)=>[j.id,{...j,index:i}]));
        s.candidates=s.error?[]:result.candidates.filter(c=>c.id && s.byId.has(c.job_id))
            .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
        s.candidates.forEach((c,i)=>{c.index=i;});
        if (!s.byId.has(s.job)) s.job='';
        s.open=s.jobs.filter(j=>jobStatus(j)==='OPEN');
    }
    async function render() {
        reset();
        const access=scope();
        if (!access) return notice(L('Recruitment requires an authorized hiring role.','يتطلب التوظيف صلاحية مسؤول توظيف.'));
        const s=state={access,user:currentUser.id,epoch:viewSessionEpoch,tab:'applicants',job:'',status:'',query:'',page:0,busy:false};
        await Promise.all([read(s),db.fetchDepartments().then(rows=>{s.departments=rows||[];}).catch(()=>{s.departments=[];})]);
        if (!active(s)) return '';
        return `<section id="recruitmentDesk">${workspace(s)}</section>`;
    }
    const jobOptions = (jobs,value)=>jobs.map(j=>`<option value="${safe(j.id)}" ${j.id===value?'selected':''}>${safe(j.title)}</option>`).join('');
    const chosen = s=>s.candidates.filter(c=>!s.job || s.job===c.job_id);
    const isInterview = c=>c.status==='INTERVIEW' && c.interview_at && !c.approval && !c.rating;
    const isPending = c=>stage(c)==='PENDING';
    const isHire = c=>c.status==='HIRED';
    function workspace(s) {
        const tools=button('refresh()',L('Refresh','تحديث'))+(s.error?'':button("open('create')",actions().create,!s.open.length)+
            (s.open.length?button("open('apply')",actions().apply,true):''));
        const head=`<div class="rc-head"><div><h2>${L('Recruitment & onboarding','التوظيف والتهيئة')}</h2>
            <small>${s.access==='own'?L('My vacancies','شواغري'):L('Company vacancies','شواغر الشركة')} · ${day(getRiyadhDateISO())}</small></div>
            <div class="rc-actions">${tools}</div></div>`;
        if (s.error) return head+notice(L('Recruitment data unavailable. Check access and database setup, then refresh.',
            'بيانات التوظيف غير متاحة. تحقق من الصلاحيات وإعدادات قاعدة البيانات ثم حدّث الصفحة.'));
        const list=chosen(s);
        const jobs=s.job?[s.byId.get(s.job)]:s.jobs;
        const stats=[
            ['jobs',L('Open vacancies','الشواغر المفتوحة'),jobs.filter(j=>jobStatus(j)==='OPEN').length],
            ['applicants',L('Applications','الطلبات'),list.length],
            ['interviews',L('Interviews','المقابلات'),list.filter(isInterview).length],
            ['approvals',L('Pending approvals','بانتظار الاعتماد'),list.filter(isPending).length],
            ['onboarding',L('New hires','المعينون'),list.filter(isHire).length]
        ];
        return head+`<div class="rc-stats">${stats.map(([key,text,n])=>`<button type="button" aria-pressed="${s.tab===key}"
            onclick="recruitmentDesk.tab('${key}')"><span>${text}</span><strong>${n}</strong></button>`).join('')}</div>
            <div class="rc-panel"><nav>${Object.entries(tabs()).map(([key,text])=>`<button aria-pressed="${s.tab===key}"
            onclick="recruitmentDesk.tab('${key}')">${text}</button>`).join('')}</nav>
            <div class="rc-tools">
            <select id="rcJob" aria-label="${L('Vacancy','الشاغر')}" onchange="recruitmentDesk.job(this.value)">
                <option value="">${L('All vacancies','كل الشواغر')}</option>${jobOptions(s.jobs,s.job)}</select>
            ${s.tab==='report'?button('download()',L('Export Excel','تصدير إكسل'),true):`
                <input id="rcFind" type="search" autocomplete="off" aria-label="${L('Search','بحث')}" placeholder="${L('Search by name or vacancy','بحث بالاسم أو الشاغر')}"
                  value="${safe(s.query)}" oninput="recruitmentDesk.filter()">
                ${s.tab==='applicants'?`<select id="rcStage" aria-label="${L('Stage','المرحلة')}" onchange="recruitmentDesk.filter()">
                <option value="">${L('All stages','كل المراحل')}</option>${Object.entries(stages()).map(([k,v])=>`<option value="${k}" ${k===s.status?'selected':''}>${v}</option>`).join('')}</select>`:''}`}</div>
            <div id="rcRows">${rows(s)}</div></div>`;
    }
    function rows(s) {
        if (s.tab==='report') return report(s);
        const jobs=s.tab==='jobs';
        const search=s.query.toLowerCase().trim();
        const list=jobs?[...s.byId.values()].filter(j=>(!s.job||s.job===j.id) && j.title.toLowerCase().includes(search)):
            chosen(s).filter(c=>!s.status||s.status===c.status).filter(c=>
                (fullName(c)+' '+s.byId.get(c.job_id).title).toLowerCase().includes(search))
                .filter(c=>s.tab==='interviews'?isInterview(c):s.tab==='approvals'?isPending(c):s.tab==='onboarding'?isHire(c):true);
        if (s.tab==='interviews') list.sort((a,b)=>Date.parse(a.interview_at)-Date.parse(b.interview_at));
        if (s.tab==='onboarding') list.sort((a,b)=>String(a.start_date||'9999').localeCompare(String(b.start_date||'9999')));
        if (!list.length) return notice(!s.jobs.length?L('Create a vacancy to start accepting applications.','أنشئ شاغرًا لبدء استقبال الطلبات.'):
            L('No matching records','لا توجد سجلات مطابقة'));
        const start=s.page*12;
        const hint=s.tab==='interviews'?notice(L('Riyadh time · 30 minutes each. Invitations are handled separately.',
            'بتوقيت الرياض · مدة المقابلة ٣٠ دقيقة. تُرسل الدعوات بشكل منفصل.')):'';
        return hint+`<div class="rc-list">${list.slice(start,start+12).map(r=>jobs?jobRow(s,r):candidateRow(s,r)).join('')}</div>
            <div class="rc-actions">${start?button(`filter(${s.page-1})`,L('Previous','السابق')):''}
            ${list.length>start+12?button(`filter(${s.page+1})`,L('Next','التالي')):''}</div>`;
    }
    function jobRow(s,j) {
        const dept=s.departments.find(d=>d.id===j.department_id);
        const count=s.candidates.filter(c=>c.job_id===j.id).length;
        return `<article><div><strong>${safe(j.title)}</strong><small>${safe(dept?.name||L('No department','بدون قسم'))}</small></div>
            <div>${badge(jobStatus(j))}<small>${j.closing_date?day(j.closing_date):L('No closing date','بدون تاريخ إغلاق')}</small></div>
            ${button(`applicants(${j.index})`,L('Applicants','المتقدمون')+' · '+count)}
            ${button(`open('job',${j.index})`,L('Manage','إدارة'))}</article>`;
    }
    function candidateRow(s,c) {
        const job=s.byId.get(c.job_id);
        const when=isHire(c)?day(c.start_date):isInterview(c)?appointment(c.interview_at):day(c.created_at);
        const dateLabel=isHire(c)?L('Start date','تاريخ المباشرة'):isInterview(c)?L('Interview · Riyadh','المقابلة · الرياض'):L('Applied','تاريخ التقديم');
        const detail=s.tab==='onboarding'?`<div><bdi dir="ltr">${doneCount(c)} / ${stepCount()}</bdi>
            <progress aria-label="${tabs().onboarding}" max="${stepCount()}" value="${doneCount(c)}"></progress></div>`:badge(stage(c));
        return `<article><div class="rc-person"><span aria-hidden="true">${safe(initials(c))}</span>
            <div><strong>${safe(fullName(c))}</strong><small>${safe(job.title)}</small></div></div>
            <div>${detail}</div><div><small>${dateLabel}</small><bdi>${when}</bdi></div>
            ${button(`open('candidate',${c.index})`,s.tab==='onboarding'?L('Checklist','المهام'):isPending(c)?L('Review','مراجعة'):L('Details','التفاصيل'))}</article>`;
    }
    function stats(list) {
        const counts=Object.fromEntries(Object.keys(stages()).map(k=>[k,list.filter(c=>c.status===k).length]));
        return {...counts,total:list.length,pending:list.filter(isPending).length,ready:list.filter(c=>isHire(c)&&doneCount(c)===stepCount()).length};
    }
    function report(s) {
        const data=stats(chosen(s));
        if (!data.total) return notice(L('No applications to report','لا توجد طلبات لعرضها'));
        return `<div class="rc-report"><div><h3>${L('Current stage','المرحلة الحالية')}</h3>
            ${Object.entries(stages()).map(([k,v])=>`<div class="rc-bar"><span>${v}</span><progress aria-label="${v}" max="${data.total}" value="${data[k]}"></progress><b>${data[k]}</b></div>`).join('')}</div>
            <div><h3>${L('Hiring outcomes','نتائج التوظيف')}</h3>
            ${line(L('Hires / applications','التعيينات من الطلبات'),data.HIRED+' / '+data.total+' · '+Math.round(100*data.HIRED/data.total)+'%')}
            ${line(L('Awaiting approval','بانتظار الاعتماد'),data.pending)}
            ${line(L('Onboarding complete','اكتملت التهيئة'),data.ready+' / '+data.HIRED)}</div></div>`;
    }
    function download() {
        const s=state;
        if (!active(s)||s.tab!=='report'||s.error||s.busy) return;
        const data=s.jobs.filter(j=>!s.job||s.job===j.id).map(j=>{
            const summary=stats(s.candidates.filter(c=>c.job_id===j.id));
            return {[L('Vacancy','الشاغر')]:String(j.title),[L('Status','الحالة')]:statuses()[jobStatus(j)],
                [L('Applications','الطلبات')]:summary.total,...Object.fromEntries(Object.entries(stages()).map(([k,v])=>[v,summary[k]])),
                [L('Pending approvals','بانتظار الاعتماد')]:summary.pending,[L('Onboarding complete','اكتملت التهيئة')]:summary.ready};
        });
        if (!data.length) return;
        const book=XLSX.utils.book_new(),sheet=XLSX.utils.json_to_sheet(data);
        sheet['!cols']=Object.keys(data[0]).map(()=>({wch:24}));
        XLSX.utils.book_append_sheet(book,sheet,'Recruitment');
        XLSX.writeFile(book,'SYS-HR-recruitment-'+getRiyadhDateISO()+'.xlsx');
    }

    const line = (label,value)=>`<div class="rc-line"><small>${safe(label)}</small><bdi>${safe(value)}</bdi></div>`;
    const field = (label,control)=>`<label><span>${label}</span>${control}</label>`;
    const notes = (label,value='',required=true,max=2000)=>field(label,
        `<textarea name="note" rows="3" maxlength="${max}" ${required?'required':''}>${safe(value||'')}</textarea>`);
    const input = (key,max,value='',type='text',required=true)=>
        `<input name="${key}" type="${type}" maxlength="${max}" value="${safe(value||'')}" ${required?'required':''}>`;
    const choose = (a,primary=false,label=actions()[a])=>button(`choose('${a}')`,label,primary);
    function allowed(s,j,c) {
        if (!c) return ['edit',...(j.status==='OPEN'?['close']:(!j.closing_date||j.closing_date>=getRiyadhDateISO())?['open']:[])];
        if (isHire(c)) return ['check',...(canCurrentUserManageUsers()?['account']:[])];
        if (c.status==='REJECTED') return [];
        const list=[];
        const review=isPending(c) && s.access==='company' && c.requested_by!==s.user && c.evaluated_by!==s.user;
        if (j.status==='OPEN') {
            if (c.status==='APPLIED') list.push('screen');
            if (c.status==='SCREENING') list.push('schedule');
            if (c.status==='INTERVIEW') {
                if (c.approval==='APPROVED') list.push('offer');
                else if (isPending(c)) {
                    if (review) list.push('approve');
                } else {
                    if (c.rating && !c.approval) list.push('request');
                    if (c.interview_at && Date.parse(c.interview_at)<=Date.now()) list.push('evaluate');
                    list.push('schedule');
                }
            }
            if (c.status==='OFFERED' && c.approval==='APPROVED') list.push('hire');
        }
        if (review) list.push('return');
        return [...list,'reject'];
    }
    function checklist(c) {
        return `<h3>${tabs().onboarding} · <bdi dir="ltr">${doneCount(c)} / ${stepCount()}</bdi></h3>
            ${line(L('Start date','تاريخ المباشرة'),day(c.start_date))}
            <div class="rc-checks">${Object.entries(steps()).map(([k,v])=>`<label>
                <input type="checkbox" onchange="recruitmentDesk.check('${k}',this)" ${c.onboarding?.includes(k)?'checked':''}>${v}</label>`).join('')}</div>
            ${canCurrentUserManageUsers()&&!c.onboarding?.includes('account')?choose('account'):''}`;
    }
    function detail(s) {
        const {j,c,privateData:d}=s.dialog;
        const buttons=allowed(s,j,c);
        const options=`<div class="rc-actions">${buttons.map((a,i)=>choose(a,i===0 && a!=='reject',
            a==='schedule' && c?.interview_at?L('Reschedule','تغيير الموعد'):actions()[a])).join('')}</div>`;
        if (!c) return badge(jobStatus(j))+line(L('Closing date','تاريخ الإغلاق'),day(j.closing_date))+
            line(L('Description','الوصف'),j.description)+options;
        const row=(title,value)=>value?line(title,value):'';
        return `<div class="rc-info">${badge(stage(c))}
            ${line(L('Vacancy','الشاغر'),j.title)}
            ${row(L('Email','البريد الإلكتروني'),d.email)}${row(L('Phone','الهاتف'),d.phone)}
            ${c.interview_at?line(L('Interview · Riyadh','المقابلة · الرياض'),appointment(c.interview_at)):''}
            ${row(L('Location','المكان'),d.interview_location)}
            ${c.rating?line(L('Evaluation','التقييم'),c.rating+' / 5'):''}
            ${row(L('Interview notes','ملاحظات المقابلة'),d.assessment)}
            ${row(L('Approval notes','ملاحظات الاعتماد'),d.review_note)}
            ${row(L('Reason','السبب'),d.rejection_reason)}</div>
            ${isPending(c)&&!buttons.includes('approve')?notice(L('Waiting for an independent HR manager or administrator.','بانتظار مدير موارد بشرية أو مسؤول نظام مستقل.')):''}
            ${j.status!=='OPEN' && !isHire(c) && c.status!=='REJECTED'?notice(L('Reopen this vacancy to continue hiring.','أعد فتح الشاغر لمتابعة التوظيف.')):''}
            ${c.status==='OFFERED' && c.approval!=='APPROVED'?notice(L('Earlier offer without recorded approval. HR verification is required.','عرض سابق دون اعتماد مسجل. يلزم التحقق من الموارد البشرية.')):''}
            ${isHire(c)?checklist(c):options}`;
    }
    function formFields(s,a) {
        const {j,c,privateData:d}=s.dialog;
        if (a==='create'||a==='edit') {
            const dept=j?.department_id;
            return field(L('Job title','المسمى الوظيفي'),input('title',255,j?.title))+
                field(L('Department','القسم'),`<select name="department_id"><option value="">—</option>
                ${dept&&!s.departments.some(v=>v.id===dept)?`<option selected value="${safe(dept)}">${L('Current department','القسم الحالي')}</option>`:''}
                ${s.departments.map(v=>`<option value="${safe(v.id)}" ${v.id===dept?'selected':''}>${safe(v.name)}</option>`).join('')}</select>`)+
                field(L('Closing date (optional)','تاريخ انتهاء التقديم (اختياري)'),`<input type="date" name="closing_date" min="${getRiyadhDateISO()}" value="${safe(j?.closing_date||'')}">`)+
                notes(L('Description','الوصف'),j?.description,false)+
                (a==='create'?field(L('Status','الحالة'),`<select name="status"><option value="DRAFT">${statuses().DRAFT}</option>
                    <option value="OPEN">${statuses().OPEN}</option></select>`):'');
        }
        if (a==='apply') return field(L('Open vacancy','شاغر مفتوح'),`<select required name="job_id"><option value="">${L('Choose vacancy','اختر الشاغر')}</option>
            ${jobOptions(s.open,s.open.some(v=>v.id===s.job)?s.job:s.open.length===1?s.open[0].id:'')}</select>`)+
            `<div class="rc-pair">${field(L('First name','الاسم الأول'),input('first_name',100))}
            ${field(L('Last name','اسم العائلة'),input('last_name',100))}</div>`+
            field(L('Email','البريد الإلكتروني'),input('email',255,'','email'))+
            field(L('Phone (optional)','الهاتف (اختياري)'),input('phone',50,'','tel',false));
        if (a==='schedule') return field(L('Date and time in Riyadh','التاريخ والوقت بتوقيت الرياض'),
            `<input type="datetime-local" name="interview_at" min="${stamp(Date.now()+60000)}" required>`)+
            notes(L('Location or meeting details','الموقع أو تفاصيل الاجتماع'),d?.interview_location,true,250)+
            notice(L('Allow 30 minutes. This records the interview internally. Send the invitation separately. Rescheduling clears the previous evaluation.',
                'المدة ٣٠ دقيقة. يُسجّل الموعد داخليًا. أرسل الدعوة بشكل منفصل. تغيير الموعد يمسح التقييم السابق.'));
        if (a==='evaluate') return field(L('Rating out of 5','التقييم من ٥'),`<select required name="rating"><option value="">—</option>
            ${[1,2,3,4,5].map(n=>`<option value="${n}" ${c.rating===n?'selected':''}>${n} / 5</option>`).join('')}</select>`)+
            notes(L('Interview evidence and feedback','شواهد المقابلة والملاحظات'),d.assessment);
        if (a==='hire') return field(L('Start date','تاريخ المباشرة'),'<input type="date" name="start_date" required>')+
            notice(L('Confirm the offer was accepted. This starts the checklist. Account creation is separate.',
                'تأكد من قبول العرض. ستبدأ قائمة التهيئة. يتم إنشاء الحساب بشكل منفصل.'));
        if (a==='return'||a==='reject') return notes(a==='return'?L('Changes required','التعديلات المطلوبة'):L('Reason for declining','سبب الرفض'));
        if (a==='approve') return line(L('Evaluation','التقييم'),c.rating+' / 5')+
            line(L('Interview notes','ملاحظات المقابلة'),d.assessment)+notes(L('Approval note (optional)','ملاحظة الاعتماد (اختياري)'),'',false);
        return notice(({
            open:L('Accept applications for this vacancy?','هل تريد استقبال طلبات لهذا الشاغر؟'),
            close:L('Pause applications and hiring for this vacancy?','هل تريد إيقاف التقديم والتوظيف لهذا الشاغر؟'),
            screen:L('Move this application to screening?','هل تريد نقل الطلب إلى الفرز؟'),
            request:L('Submit this evaluation for independent approval?','هل تريد إرسال التقييم لاعتماد مستقل؟'),
            offer:L('Confirm that the offer has been made. No email will be sent.','أكّد تقديم العرض. لن يُرسل أي بريد إلكتروني.')
        })[a]);
    }
    function paintDialog(s,action) {
        const dialog=$('rcDialog'), {j,c}=s.dialog;
        s.dialog.action=action;
        const name=c?fullName(c):j?.title;
        const form=action!=='detail';
        dialog.innerHTML=`<div class="rc-head"><h2 id="rcTitle">${form?actions()[action]:safe(name)}</h2>
            ${button('dismiss()',L('Close','إغلاق'))}</div>
            ${form?`<form autocomplete="off">${name?`<strong>${safe(name)}</strong>`:''}${formFields(s,action)}
                <div class="rc-actions">${name?button("choose('detail')",L('Back','رجوع')):''}
                <button type="submit" class="rc-btn rc-main">${action==='edit'?L('Save changes','حفظ التعديلات'):actions()[action]}</button>
                </div></form>`:detail(s)}<p role="alert" id="rcError"></p>`;
        const el=dialog.querySelector('form');
        if (el) el.onsubmit=e=>{
            e.preventDefault();
            const payload=Object.fromEntries(new FormData(el));
            for (const k of Object.keys(payload)) payload[k]=payload[k].trim();
            if (action==='schedule') {
                const time=Date.parse(payload.interview_at+'+03:00');
                if (!(time>Date.now())) {
                    $('rcError').textContent=L('Choose a future time.','اختر وقتًا مستقبليًا.');
                    return;
                }
                payload.interview_at=new Date(time).toISOString();
            }
            void save(s,action,payload);
        };
        dialog.scrollTop=0;
    }

    async function open(kind,index) {
        const s=state;
        if (!active(s)||s.error||s.busy||$('rcDialog') || !['create','apply','job','candidate'].includes(kind)) return;
        const c=kind==='candidate'?s.candidates[index]:null;
        const j=c?s.byId.get(c.job_id):kind==='job'?s.jobs[index]:null;
        if (!(c||j||kind==='create'||(kind==='apply'&&s.open.length))) return;
        const dialog=document.createElement('dialog');
        dialog.id='rcDialog';
        dialog.setAttribute('aria-labelledby','rcTitle');
        s.dialog={c,j};
        dialog.oncancel=e=>{if (s.busy) e.preventDefault();};
        dialog.onclose=()=>{if (dialog===$('rcDialog')) s.dialog=null;dialog.remove();};
        document.body.append(dialog);
        if (c) {
            dialog.innerHTML=notice(L('Loading application…','جارٍ تحميل الطلب…'));
            dialog.showModal();
            const data=await db.fetchRecruitmentDetails(c.id,c.job_id,c.revision).catch(()=>null);
            if (!active(s)||!dialog.open||dialog!==$('rcDialog')) return;
            if (!data) {
                dialog.innerHTML=notice(L('Application unavailable. Refresh and try again.','الطلب غير متاح. حدّث الصفحة وحاول مرة أخرى.'))+button('dismiss()',L('Close','إغلاق'));
                return;
            }
            s.dialog.privateData=data;
        }
        paintDialog(s,j?'detail':kind);
        if (!dialog.open) dialog.showModal();
        else dialog.querySelector('button')?.focus();
    }
    async function showAction(action) {
        const s=state;
        if (!active(s)||s.busy||!s.dialog?.j||!$('rcDialog')?.open) return;
        const {c,j,privateData:d}=s.dialog;
        if (action!=='detail' && !allowed(s,j,c).includes(action)) return;
        if (action==='account') {
            if (!d || !canCurrentUserManageUsers() || !isHire(c)) return;
            dismiss();
            s.handoff=true;
            await window.showAddUserModal();
            if (!active(s)||!canCurrentUserManageUsers()) return;
            $('newFullName').value=fullName(c);
            $('newEmail').value=d.email||'';
            $('newPhone').value=d.phone||'';
            return;
        }
        paintDialog(s,action);
    }
    async function save(s,action,payload) {
        if (!active(s)||s.busy||!s.dialog||!$('rcDialog')?.open) return;
        const {c,j}=s.dialog;
        if (j && !allowed(s,j,c).includes(action)) return;
        if (j) Object.assign(payload,{job_id:j.id,revision:c?c.revision:j.revision});
        if (c) payload.id=c.id;
        const dialog=$('rcDialog');
        s.busy=true;
        dialog.inert=true;
        const response=await db.saveRecruitmentAction(action,payload).catch(()=>null);
        if (!active(s)) return;
        if (!response?.success) {
            s.busy=false;
            dialog.inert=false;
            const messages={
                duplicate:L('This email already has an application for this vacancy.','يوجد طلب بهذا البريد لهذا الشاغر.'),
                conflict:L('You already have an interview in this time slot.','لديك مقابلة أخرى في هذا الموعد.'),
                stale:L('This record changed. Close and refresh before retrying.','تم تعديل السجل. أغلق وحدّث الصفحة قبل المحاولة مجددًا.')
            };
            $('rcError').textContent=messages[response?.reason]||L('Save unconfirmed. Check the details and refresh before retrying.',
                'لم يتأكد الحفظ. تحقق من التفاصيل وحدّث الصفحة قبل إعادة المحاولة.');
            return;
        }
        if (action==='check') {
            c.onboarding=(c.onboarding||[]).filter(k=>k!==payload.step);
            if (payload.done) c.onboarding.push(payload.step);
            c.revision++;
            dialog.inert=false;
            s.busy=false;
            paintDialog(s,'detail');
            display(s);
            dialog.querySelectorAll('input[type=checkbox]')[Object.keys(steps()).indexOf(payload.step)]?.focus();
            return true;
        }
        await read(s);
        s.busy=false;
        if (!active(s)) return;
        dialog.remove();
        s.dialog=null;
        if (action==='create') s.job='';
        if (action==='apply' && s.job) s.job=payload.job_id;
        const destination=({create:'jobs',apply:'applicants',schedule:'interviews',request:'approvals',hire:'onboarding',
            approve:'applicants',return:'applicants',evaluate:'applicants'})[action];
        tab(destination||s.tab);
        showToast(L('Saved','تم الحفظ'),'success');
    }
    async function check(step,el) {
        const s=state;
        if (!active(s)||s.busy||!s.dialog?.c||!Object.hasOwn(steps(),step)) return;
        const done=el.checked;
        const saved=await save(s,'check',{step,done});
        if (!saved && el.isConnected) el.checked=!done;
    }
    function dismiss() {
        if (!state?.busy) $('rcDialog')?.close();
    }
    function display(s) {
        if (active(s) && $('recruitmentDesk')) $('recruitmentDesk').innerHTML=workspace(s);
    }
    function tab(key) {
        if (!active(state)||state.busy||!Object.hasOwn(tabs(),key)) return;
        Object.assign(state,{tab:key,status:'',query:'',page:0});
        display(state);
    }
    function job(id) {
        if (!active(state)||state.busy||(id&&!state.byId.has(id))) return;
        state.job=id;
        tab(state.tab);
    }
    function filter(page=0) {
        if (!active(state)||state.busy||!$('rcFind')) return;
        Object.assign(state,{query:$('rcFind').value,status:$('rcStage')?.value||'',page});
        $('rcRows').innerHTML=rows(state);
    }
    return {render,reset,open,choose:showAction,check,dismiss,tab,job,filter,download,
        refresh:()=>{if (active(state)&&!state.busy) return renderView('ats_beta',true);},
        applicants:index=>{
            if (!active(state)||state.busy||!state.jobs[index]) return;
            state.job=state.jobs[index].id;
            tab('applicants');
        }};
})();
window.resetRecruitmentSession=recruitmentDesk.reset;
