// Leave dates are inclusive calendar dates. Only creation timestamps use a time zone.
const leavePlanner = (() => {
    const l = (en, ar) => currentLang === 'ar' ? ar : en;
    const lang = () => l('en-GB', 'ar-SA-u-ca-gregory');
    const dayMs = 86400000;
    const iso = date => date.toISOString().slice(0, 10);
    const valid = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && iso(new Date(day)) === day;
    const days = (a,b) => valid(a) && valid(b) && b >= a ? (Date.parse(b) - Date.parse(a)) / dayMs + 1 : 0;
    const pretty = day => valid(day) ? new Date(day).toLocaleDateString(lang(), {day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}) : '—';
    const key = item => item.source + ':' + item.id;
    const kind = value => {
        const type = String(value || '').trim().toLowerCase();
        if (['annual leave','annual/vacation','annual vacation'].includes(type)) return 'annual';
        return ({'sick leave':'sick','unpaid leave':'unpaid','short leave':'short'})[type] || 'other';
    };
    const typeName = item => ({
        annual:l('Annual leave','إجازة سنوية'), sick:l('Sick leave','إجازة مرضية'),
        unpaid:l('Unpaid leave','إجازة بدون راتب'), short:l('Short leave','استئذان')
    })[item.kind] || localizeRuntimeText(item.type || l('Leave','إجازة'));
    const status = value => {
        const raw = String(value || '').toUpperCase();
        if (/^PENDING/.test(raw) && !raw.endsWith('_ARCHIVED')) return 'pending';
        if (/^APPROVED/.test(raw)) return 'approved';
        if (/^REJECTED|^DENIED/.test(raw)) return 'rejected';
        return 'other';
    };
    const statusName = value => ({
        pending:l('Pending','قيد الانتظار'), approved:l('Approved','معتمد'),
        rejected:l('Rejected','مرفوض'), other:l('Other','أخرى')
    })[value];
    function requestText(value) {
        const text = String(value || '');
        if (currentLang !== 'ar') return text;
        const names = {
            'Leave': 'طلب إجازة', 'Leave Request': 'طلب إجازة', 'Annual/Vacation': 'إجازة سنوية',
            'Annual Leave': 'إجازة سنوية', 'Sick Leave': 'إجازة مرضية', 'Unpaid Leave': 'إجازة بدون راتب',
            'Short Leave': 'استئذان', 'IT Support': 'دعم تقنية المعلومات', 'Loan Request':'طلب قرض',
            'Early Leaving':'انصراف مبكر', 'Payslip print':'طباعة قسيمة الراتب',
            'Document':'مستند', 'Expense':'مصروف', 'Bereavement':'إجازة وفاة', 'Maternity/Paternity':'إجازة أمومة أو أبوة'
        };
        const [type, ...details] = text.split(' — ');
        if (!Object.hasOwn(names,type)) return localizeRuntimeText(text);
        const body = details.join(' — ').replace('day(s)','يوم').replace('minutes','دقيقة').replace('1 Day','يوم واحد');
        return body ? names[type] + ' — ' + body : names[type];
    }
    function combine(leaves, requests) {
        const map = source => row => {
            const start = row.start_date, end = row.end_date;
            const dated = days(start,end);
            const created = Number.isFinite(Date.parse(row.created_at)) ? getRiyadhDateISO(new Date(row.created_at)) : '';
            const legacy = !start && !end && Number.isInteger(Number(row.number_of_days)) && row.number_of_days > 0;
            return {source, id:row.id, employee:row.employee_id, kind:kind(row.leave_type), type:row.leave_type,
                state:status(row.status), start:dated ? start : '', end:dated ? end : '', created,
                total:dated || (legacy ? Number(row.number_of_days) : 0), minutes:Number(row.short_leave_duration_minutes) || 0};
        };
        return [...leaves.map(map('leave_requests')),
            ...requests.filter(r => r.request_type === 'Leave Request').map(map('requests'))];
    }
    function yearDays(item, year) {
        if (!item.start) return item.created.slice(0,4) === String(year) ? item.total : 0;
        const first = year + '-01-01', last = year + '-12-31';
        return days(item.start < first ? first : item.start, item.end > last ? last : item.end);
    }
    function totals(records, year) {
        const result = {annual:{approved:0,pending:0},sick:{approved:0,pending:0},unpaid:{approved:0,pending:0}};
        for (const item of records) {
            if (result[item.kind] && ['approved','pending'].includes(item.state))
                result[item.kind][item.state] += yearDays(item, year);
        }
        return result;
    }
    const allowance = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
    const remaining = (limit, used) => limit === null ? null : Math.max(0, limit - used.approved - used.pending);
    const number = value => value == null ? '—' : String(Math.round(value*100)/100);
    const duration = item => item.kind === 'short' && item.minutes ? `${item.minutes} ${l('min','دقيقة')}` :
        item.total ? `${item.total} ${l(item.total === 1 ? 'day':'days','يوم')}` : '—';
    const stageName = stage => {
        const arabic = {SUPERVISOR_MANAGER:'المشرف أو المدير', DEPARTMENT_MANAGER:'مدير القسم', HR_MANAGER:'مدير الموارد البشرية',
            ACCOUNTANT_MANAGER:'مدير الحسابات', GENERAL_MANAGER:'المدير العام', ADMIN_FALLBACK:'مسؤول النظام'};
        return l(REQUEST_STAGE_LABELS[stage], arabic[stage]) || l('Awaiting approval','بانتظار الاعتماد');
    };

    let model, report = [], selectedDay = '', month = '', page = 0;
    const root = () => document.getElementById('leaveWorkspace');
    const reset = () => {
        model = null;
        report = [];
        month = selectedDay = '';
        page = 0;
    };
    const actions = () => hasExplicitPageGrant('leave') && canCurrentUserUseFeature('request_edit');
    const reviewer = item => item.step?.status === 'PENDING' && item.state === 'pending' &&
        item.employee !== currentUser?.id && canCurrentUserUseFeature('request_approval') &&
        (isAdminRole(currentUserRole) || item.step.approver_id === currentUser?.id);
    const unavailable = view => `<section class="card lv-empty" role="alert"><h2>${l('Leave records unavailable','تعذر تحميل بيانات الإجازات')}</h2>
        <button class="btn btn-secondary" onclick="renderView('${view}', true)">${l('Try again','إعادة المحاولة')}</button></section>`;

    async function render() {
        const me = currentUser?.id;
        if (!me || !hasExplicitPageGrant('leave')) return '';
        const epoch = viewSessionEpoch;
        const active = () => epoch === viewSessionEpoch && currentUser?.id === me && currentView === 'leave';
        const scope = isAdminRole(currentUserRole) ? 'company' : ['MANAGER','SUPERVISOR'].includes(currentUserRole) ? 'team' : 'self';
        const [profile, directory] = await Promise.all([db.getUserProfile(me),
            scope === 'self' ? [] : db.fetchEmployeeDirectory(me,scope)]);
        if (!active()) return '';
        if (!directory) return unavailable('leave');
        const people = new Map(directory.filter(u => u.is_active !== false &&
            (scope === 'company' || u.manager_id === me)).map(u => [u.id, directoryName(u)]));
        people.set(me,l('Me','أنا'));
        const data = await db.fetchLeaveLedger([...people.keys()]);
        if (!active()) return '';
        if (!data) return unavailable('leave');
        const records = combine(data.leaves, data.requests).filter(item => people.has(item.employee));
        const pending = records.filter(r=>r.state === 'pending');
        const stages = pending.length ? await db.fetchLeaveStages(pending.map(r=>r.id)) : [];
        if (!active()) return '';
        const workflows = new Map((stages || []).map(w => [w.source_table + ':' + w.source_id,w]));
        for (const item of pending) {
            const w = workflows.get(key(item));
            if (w?.employee_id === item.employee && w.status === 'PENDING')
                item.step = w.steps?.find(s => s.step_order === w.current_step);
        }
        const today = getRiyadhDateISO();
        month ||= today.slice(0,7);
        model = {me, scope, profile:profile?.id === me ? {
            annual_leave_allowance:profile.annual_leave_allowance, sick_leave_allowance:profile.sick_leave_allowance
        } : null, records, people, today};
        const queue = records.filter(reviewer).length;
        return `<section id="leaveWorkspace">
          <header class="lv-heading"><div><h1 class="page-title">${t('nav_leave')}</h1>
            <p class="page-subtitle">${scope === 'company' ? l('Company calendar','تقويم الشركة') : scope === 'team' ? l('You and your direct reports','أنت وموظفوك المباشرون') : l('My calendar','تقويمي')}</p></div>
            <div class="lv-actions">
            ${hasExplicitPageGrant('leave_calculator') && canReport() ? `<button class="btn btn-secondary" onclick="renderView('leave_calculator')"><i data-lucide="file-chart-column"></i>${l('Leave report','تقرير الإجازات')}</button>` : ''}
            ${actions() ? `<button class="btn btn-primary" onclick="showNewRequestModal(true)"><i data-lucide="plus"></i>${l('Request leave','طلب إجازة')}</button>` : ''}</div></header>
          <div id="leaveBalances"></div>
          ${stages === null ? `<p role="alert">${l('Approval stages unavailable. Refresh to retry.','تعذر عرض مراحل الاعتماد. حدّث الصفحة لإعادة المحاولة.')}</p>` : ''}
          <section class="card lv-planner">
            <div class="lv-heading"><div class="lv-month"><button type="button" aria-label="${l('Previous month','الشهر السابق')}" onclick="leavePlanner.move(-1)"><i data-lucide="chevron-left"></i></button>
              <h2 id="leaveMonth" aria-live="polite"></h2>
              <button type="button" aria-label="${l('Next month','الشهر التالي')}" onclick="leavePlanner.move(1)"><i data-lucide="chevron-right"></i></button></div>
              <div class="lv-actions"><button class="btn btn-secondary" onclick="leavePlanner.move(0)">${l('This month','هذا الشهر')}</button>
              ${queue ? `<button class="btn btn-primary" onclick="leavePlanner.review()">${l('My approvals','بانتظار اعتمادي')} (${queue})</button>` : ''}</div>
            </div>
            <form class="lv-filters" onsubmit="event.preventDefault()" onchange="leavePlanner.filter()">
              ${scope !== 'self' ? `<select class="form-control" name="person" aria-label="${l('Employee','الموظف')}">
                <option value="">${l('All employees','جميع الموظفين')}</option>
                ${[...people].map(([id,name]) => `<option value="${escapeHTML(id)}">${escapeHTML(name)}</option>`).join('')}</select>` : ''}
              <select class="form-control" name="status" aria-label="${t('status')}"><option value="">${l('All statuses','كل الحالات')}</option>
                ${['pending','approved','rejected','other'].map(s=>`<option value="${s}">${statusName(s)}</option>`).join('')}
                ${queue ? `<option value="review">${l('My approvals','بانتظار اعتمادي')}</option>` : ''}</select>
              <select class="form-control" name="period" aria-label="${l('Period','الفترة')}"><option value="month">${l('Selected month','الشهر المحدد')}</option><option value="all">${l('All dates','جميع التواريخ')}</option></select>
              <button type="button" class="btn btn-secondary" onclick="leavePlanner.clearFilters()">${l('Reset','إعادة ضبط')}</button>
            </form>
            <div class="lv-columns">
              <div><div id="leaveCalendar" aria-labelledby="leaveMonth"></div>
                <div class="lv-legend"><span class="lv-approved">${statusName('approved')}</span><span class="lv-pending">${statusName('pending')}</span>
                <span>${l('Select a day to filter','اختر يومًا للتصفية')}</span></div>
              </div>
              <section aria-labelledby="lvListTitle"><div class="lv-heading"><h3 id="lvListTitle" aria-live="polite"></h3>
              <button class="lv-link" id="lvClearDay" onclick="leavePlanner.pick('')" hidden>${l('Clear day','مسح اليوم')}</button></div>
              <div id="leaveList"></div></section>
            </div>
          </section>
        </section>`;
    }
    function draw() {
        if (!model || !root() || currentView !== 'leave') return;
        const {records,me,people,profile,today} = model;
        const year = Number(month.slice(0,4));
        const sums = totals(records.filter(r=>r.employee === me), year);
        const balances = ['annual','sick','unpaid'].map(kind=>{
            const usage = sums[kind];
            const limit = allowance(profile?.[kind+'_leave_allowance']);
            const unpaid = kind === 'unpaid';
            return `<div class="card lv-balance"><div><span>${typeName({kind})} · ${year}</span>
              <strong>${number(unpaid ? usage.approved : remaining(limit,usage))} <small>${unpaid ? l('days taken','أيام معتمدة') : l('days remaining','يوم متبقٍ')}</small></strong></div>
              <div class="lv-usage">${unpaid ? '' : `<span>${l('Allowance','الرصيد')} <b>${number(limit)}</b></span>`}
              <span>${statusName('approved')} <b>${usage.approved}</b></span><span>${statusName('pending')} <b>${usage.pending}</b></span></div></div>`;
        }).join('');
        document.getElementById('leaveBalances').innerHTML = `<div class="lv-balances">${balances}</div><p class="lv-note">${l('Your remaining days exclude pending requests. A dash means the allowance is unavailable.', 'تُحجز الأيام المعلقة من رصيدك. تشير الشرطة إلى عدم توفر الرصيد.')}</p>`;
        const filters = new FormData(root().querySelector('form'));
        const person = filters.get('person'), state = filters.get('status');
        const allDates = filters.get('period') === 'all';
        const matches = records.filter(item => (!person || item.employee === person) &&
            (!state || (state === 'review' ? reviewer(item) : item.state === state)));
        const first = new Date(month+'-01T00:00:00Z');
        const last = new Date(Date.UTC(year,first.getUTCMonth()+1,0));
        document.getElementById('leaveMonth').textContent = first.toLocaleDateString(lang(),{month:'long',year:'numeric',timeZone:'UTC'});
        const inMonth = matches.filter(r => r.start ? r.start <= iso(last) && r.end >= iso(first) : r.created.startsWith(month));
        const covers = (r,day) => r.start && r.start <= day && day <= r.end;
        const cells = document.createDocumentFragment();
        for (let i=0;i<7;i++) {
            const heading = document.createElement('span');
            heading.textContent = new Date(Date.UTC(2023,0,1+i)).toLocaleDateString(lang(),{weekday:'short',timeZone:'UTC'});
            cells.append(heading);
        }
        for (let i=0;i<first.getUTCDay();i++) cells.append(document.createElement('span'));
        for (let i=1;i<=last.getUTCDate();i++) {
            const day = month+'-'+String(i).padStart(2,'0');
            const events = inMonth.filter(r=>covers(r,day));
            const a = events.filter(r=>r.state==='approved').length;
            const p = events.filter(r=>r.state==='pending').length;
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.day = day;
            button.textContent = String(i);
            button.title = `${pretty(day)} · ${statusName('approved')} ${a} · ${statusName('pending')} ${p}`;
            if (day === today) button.setAttribute('aria-current','date');
            button.setAttribute('aria-pressed',String(selectedDay === day));
            button.setAttribute('aria-label',button.title);
            button.addEventListener('click',()=>leavePlanner.pick(day));
            const dots = document.createElement('span');
            dots.className = 'lv-dots';
            for (const [count, className] of [[a,'lv-approved'],[p,'lv-pending']]) {
                if (!count) continue;
                const dot = document.createElement('i');
                dot.className = className;
                dots.append(dot);
            }
            button.append(dots);
            cells.append(button);
        }
        document.getElementById('leaveCalendar').replaceChildren(cells);
        const items = (selectedDay ? inMonth.filter(r=>covers(r,selectedDay)) : allDates ? matches : inMonth)
            .sort((a,b) => Number(b.state==='pending')-Number(a.state==='pending') || (b.start || b.created).localeCompare(a.start || a.created));
        document.getElementById('lvClearDay').hidden = !selectedDay;
        document.getElementById('lvListTitle').textContent = (selectedDay ? pretty(selectedDay) : l('Leave requests','طلبات الإجازة')) + ' ('+items.length+')';
        const size = 5;
        page = Math.max(0, Math.min(page, Math.ceil(items.length / size)-1));
        const rows = items.slice(page*size, (page+1)*size).map(r=>{
            const period = r.start ? pretty(r.start) + (r.end !== r.start ? ' – '+pretty(r.end) : '') : l('Dates unavailable','التواريخ غير متوفرة');
            const who = people.get(r.employee);
            return `<article class="lv-entry" data-key="${escapeHTML(key(r))}">
                <div class="lv-heading"><strong>${escapeHTML(typeName(r))}</strong><span class="lv-status" data-state="${r.state}">${statusName(r.state)}</span></div>
                ${model.scope !== 'self' ? `<bdi>${escapeHTML(who)}</bdi>` : ''}
                <p>${period} · ${duration(r)}</p>
                ${r.step ? `<small>${l('Current stage','المرحلة الحالية')} · ${escapeHTML(stageName(r.step.stage_key))}</small>` : ''}
                ${reviewer(r) ? `<div class="lv-actions">${['APPROVED','REJECTED'].map(d=>`<button class="btn btn-${d==='APPROVED'?'primary':'secondary'}" onclick="leavePlanner.decide(this,'${d}')">${d==='APPROVED'?t('leave_approve'):t('leave_reject')}</button>`).join('')}</div>` : ''}
            </article>`;
        }).join('');
        document.getElementById('leaveList').innerHTML = (rows || `<p class="lv-empty">${l('No leave requests match this selection.','لا توجد طلبات مطابقة للتصفية.')}</p>`) +
            (items.length > size ? `<div class="lv-heading"><button class="lv-link" onclick="leavePlanner.turn(-1)" ${page ? '' : 'disabled'}>${l('Previous','السابق')}</button>
            <span>${page+1} / ${Math.ceil(items.length/size)}</span><button class="lv-link" onclick="leavePlanner.turn(1)" ${(page+1)*size>=items.length?'disabled':''}>${l('Next','التالي')}</button></div>` : '');
    }
    function filter() { selectedDay=''; page=0; draw(); }
    function move(delta) {
        const next = new Date(month+'-01T00:00:00Z');
        next.setUTCMonth(next.getUTCMonth()+delta);
        month = delta ? iso(next).slice(0,7) : model.today.slice(0,7);
        root().querySelector('[name=period]').value='month';
        filter();
    }
    function pick(day) {
        selectedDay = selectedDay === day ? '' : day;
        page = 0;
        draw();
        if (day) root().querySelector('[data-day="'+day+'"]')?.focus({preventScroll:true});
    }
    function review() {
        const form = root().querySelector('form');
        form.reset();
        form.elements.status.value='review';
        form.elements.period.value='all';
        filter();
    }
    function decide(button,decision) {
        const id = button.closest('[data-key]').dataset.key;
        const item = model?.records.find(r=>key(r)===id);
        if (!item || !reviewer(item) || currentView !== 'leave') return;
        return window.handleRequestAction(item.source,item.id,decision);
    }

    function canReport() {
        return hasExplicitPageGrant('leave_calculator') &&
            (['ADMIN','ROLE SYSTEM ADMIN','SYSTEM ADMIN','HR MANAGER'].includes(normalizeAccessValue(currentUserRole)) ||
             normalizeAccessValue(currentUserProfile?.job_title_en || currentUserProfile?.job_title) === 'HR MANAGER');
    }
    const columns = () => [l('Employee','الموظف'),l('Department','القسم'),l('Annual allowance','الرصيد السنوي'),
        l('Annual pending','سنوية معلقة'), l('Annual approved','سنوية معتمدة'),l('Annual remaining','المتبقي السنوي'),
        l('Sick approved','مرضية معتمدة'), l('Unpaid approved','بدون راتب معتمدة')];
    async function calculator() {
        report = [];
        if (!canReport()) return unavailable('leave_calculator');
        const epoch = viewSessionEpoch;
        const active = () => epoch===viewSessionEpoch && currentView==='leave_calculator' && canReport();
        const [users,depts] = await Promise.all([db.fetchLeaveAllowances(),db.fetchDepartments()]);
        if (!active()) return '';
        const data = users?.length ? await db.fetchLeaveLedger(users.map(u=>u.id)) : null;
        if (!active()) return '';
        if (!data) return unavailable('leave_calculator');
        const teams = new Map((depts||[]).map(d=>[d.id,d.name]));
        const records = new Map();
        for (const item of combine(data.leaves,data.requests)) {
            if (!records.has(item.employee)) records.set(item.employee,[]);
            records.get(item.employee).push(item);
        }
        const year = getRiyadhDateISO().slice(0,4);
        report = users.map(u=>{
            const used = totals(records.get(u.id)||[],year);
            const limit = allowance(u.annual_leave_allowance);
            return [directoryName(u),teams.get(u.department_id)||'—',number(limit),used.annual.pending,used.annual.approved,
                number(remaining(limit,used.annual)),used.sick.approved,used.unpaid.approved];
        });
        const labels = columns();
        return `<section class="lv-report"><header class="lv-heading"><h1 class="page-title">${t('nav_leave_calculator')} · ${year}</h1>
            <button class="btn btn-primary" onclick="downloadLeaveReport()"><i data-lucide="download"></i>${l('Export CSV','تصدير CSV')}</button></header>
            <p class="lv-note">${l('Annual remaining excludes approved and pending annual days. A dash means the allowance is unavailable.', 'المتبقي السنوي بعد خصم الإجازات السنوية المعتمدة والمعلقة. تشير الشرطة إلى عدم توفر الرصيد.')}</p>
            <div class="card"><input type="search" class="form-control" placeholder="${l('Employee or department','الموظف أو القسم')}" aria-label="${l('Employee or department','الموظف أو القسم')}" oninput="leavePlanner.searchReport(this.value)">
            <table class="data-table"><thead><tr>${labels.map(v=>`<th scope="col">${v}</th>`).join('')}</tr></thead>
            <tbody>${report.map(row=>`<tr>${row.map((v,i)=>`<td data-caption="${labels[i]}">${escapeHTML(String(v))}</td>`).join('')}</tr>`).join('')}</tbody></table>
            <p class="lv-empty" hidden>${l('No matching employees','لا توجد نتائج مطابقة')}</p></div></section>`;
    }
    function searchReport(value) {
        const term = directorySearchKey(value);
        const root = document.querySelector('.lv-report');
        root.querySelectorAll('tbody tr').forEach((tr,i)=>{tr.hidden=!directorySearchKey(report[i].slice(0,2).join(' ')).includes(term);});
        root.querySelector('.lv-empty').hidden=!!root.querySelector('tbody tr:not([hidden])');
    }
    function download() {
        if (currentView!=='leave_calculator' || !canReport()) return;
        const rows = [...document.querySelectorAll('.lv-report tbody tr')].flatMap((tr,i)=>tr.hidden ? [] : [report[i]]);
        if (!rows.length) return;
        const quote = value => '"' + String(value).replace(/^\s*[=+\-@]/,match=>"'"+match).replaceAll('"','""') + '"';
        const csv = [columns(),...rows].map(row=>row.map(quote).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
        const a = document.createElement('a');
        a.href=url;
        a.download='leave-'+getRiyadhDateISO()+'.csv';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    return { render, draw, filter, review, move, pick, decide, reset, days, combine, totals, allowance, remaining, number, pretty, requestText,
        canDecide(source,id) {
            return !!model?.records.some(r => r.source === source && r.id === id && reviewer(r));
        },
        stageName, status, statusName, calculator, download, searchReport,
        turn(delta) { page += delta; draw(); },
        afterSubmit(start) { month = start.slice(0,7); selectedDay = ''; page = 0; },
        clearFilters() { root().querySelector('form').reset(); filter(); },
        get selected() { return selectedDay; }
    };
})();
