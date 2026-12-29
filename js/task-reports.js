// The report uses the signed-in client's task SELECT policies. Card summaries
// from list_accessible_tasks_secure are deliberately not an export source.
window.taskReports = (() => {
    const follow = window.taskFollowUp;
    function weekEnd(today) {
        return shift(today,-1-new Date(today+'T00:00:00Z').getUTCDay());
    }
    const text = (en, ar) => currentLang === 'ar' ? ar : en;
    const fields = ['created_at', 'due_date', 'completed_at'];
    const reportRole = role => isAdminRole(role) || ['MANAGER', 'SUPERVISOR'].includes(normalizeAccessValue(role));
    const grants = (page, permissions) => permissions.some(p => p.allowed_pages?.includes(page)) &&
        !permissions.some(p => p.disabled_pages?.includes(page));

    function scope(profile, role, userPermissions, rolePermissions) {
        if (!profile?.id || profile.id !== currentUser?.id || profile.is_active !== true ||
            isMq20Profile(profile) || !reportRole(role)) return {};
        if (isAdminRole(role)) return { tasks: true, archived_tasks: true };
        const permissions = [userPermissions, ...rolePermissions.filter(p =>
            normalizeAccessValue(p.role) === normalizeAccessValue(role) ||
            (profile.department_id && p.role === 'DEPT_' + profile.department_id))].filter(Boolean);
        if (permissions.some(p => p.disabled_features?.includes('reports') ||
            p.disabled_pages?.includes('task_reports'))) return {};
        return { tasks: grants('tasks', permissions), archived_tasks: grants('archived_tasks', permissions) };
    }

    function sessionScope() {
        return scope(currentUserProfile, currentUserRole, {
            allowed_pages: window.appUserPermissions, disabled_pages: window.appUserDisabledPages,
            disabled_features: window.appUserDisabledFeatures
        }, window.appRolePermissionsCache || []);
    }

    function allowed() {
        const access = sessionScope();
        return !!(access.tasks || access.archived_tasks);
    }

    async function checkedScope(client, id) {
        const result = await db.getCurrentUserProfile();
        if (!acceptsSessionProfile(result, id)) return {};
        const profile = result.profile;
        const role = isExecutiveAdminProfile(profile) ? 'ADMIN' : profile.role;
        if (isAdminRole(role)) return scope(profile, role);
        if (!reportRole(role)) return {};
        const columns = 'allowed_pages,disabled_pages,disabled_features';
        const [user, roles] = await Promise.all([
            client.from('user_permissions').select(columns).eq('user_id', id).maybeSingle(),
            client.from('role_permissions').select('role,' + columns)
        ]);
        if (user.error || roles.error || !Array.isArray(roles.data)) throw Error('Permissions unavailable');
        return scope(profile, role, user.data, roles.data);
    }

    function shift(day, offset) {
        const d = new Date(day + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + offset);
        return d.toISOString().slice(0, 10);
    }

    const dayOf = timestamp => timestamp ? getRiyadhDateISO(new Date(timestamp)) : '';
    const done = status => ['completed', 'approved', 'done'].includes(status);
    const canceled = status => ['canceled', 'cancelled'].includes(status);
    const label = (value, kind) => {
        const raw = String(value || '').trim();
        if (!raw) return '—';
        if (currentLang === 'ar') return taskDetailValue(raw, kind);
        const words = raw.toLowerCase().replaceAll('_', ' ');
        return words === 'todo' ? 'To do' : words[0].toUpperCase() + words.slice(1);
    };

    async function readRows(client, filter, valid) {
        const { field, from, to, active, archive } = filter;
        if (!fields.includes(field) || !(active || archive)) throw Error('Invalid selection');
        let tasks = [];
        // Dates on tasks are calendar days. Timestamp filters use Riyadh
        // midnight and an exclusive upper bound so fractional seconds count.
        const suffix = field === 'due_date' ? '' : 'T00:00:00+03:00';
        const columns = 'id,title,title_i18n,assignee_id,assignee_ids,created_by,supervisor_id,status,priority,created_at,due_date,completed_at,archived_at';
        let total;
        do {
            let query = client.from('tasks').select(columns, { count: 'exact' })
                .gte(field, from + suffix).lt(field, shift(to, 1) + suffix);
            if (!archive) query = query.is('archived_at', null);
            if (!active) query = query.not('archived_at', 'is', null);
            const { data, error, count } = await query.order(field, { ascending: false }).order('id')
                .range(tasks.length, tasks.length + 499);
            if (!valid()) return;
            if (error || !Array.isArray(data) || !Number.isSafeInteger(count) ||
                (total !== undefined && total !== count) || (!data.length && tasks.length < count))
                throw Error('Incomplete task report');
            total = count;
            tasks.push(...data);
        } while (tasks.length < total);
        if (tasks.length !== total || new Set(tasks.map(t => t.id)).size !== total)
            throw Error('Task list changed');

        const weekly = field==='due_date' && follow.span(from,to)===6 && new Date(to).getUTCDay()===6;
        const state = await follow.states(client,tasks.map(t=>t.id),weekly?to:null,valid);
        if (!valid()) return;
        tasks = tasks.filter(t=>state.has(t.id));
        const assigned = t => [...new Set([t.assignee_id, ...(t.assignee_ids || [])].filter(Boolean))];
        const ids = [...new Set(tasks.flatMap(t => [...assigned(t), t.created_by, t.supervisor_id]).filter(Boolean))];
        const names = new Map();
        for (let i = 0; i < ids.length; i += 80) {
            const { data, error } = await client.from('profiles').select('id,full_name,display_name_ar').in('id', ids.slice(i, i + 80));
            if (!valid()) return;
            if (error || !Array.isArray(data)) throw Error('Names unavailable');
            for (const p of data) names.set(p.id, text(p.full_name, p.display_name_ar) || p.full_name || p.display_name_ar);
        }
        const name = id => id ? names.get(id) || text('Name unavailable', 'الاسم غير متاح') : '—';
        const today = getRiyadhDateISO();
        return tasks.map(t => {
            const status = String(t.status || 'todo').trim().toLowerCase();
            const due = t.due_date?.slice(0, 10) || '';
            const group = done(status) ? 'done' : canceled(status) ? 'canceled' :
                due && due < today ? 'overdue' : 'open';
            const assignees = assigned(t).map(id => ({ id, name: name(id) }));
            return follow.classify({
                id:t.id, state:state.get(t.id), group, assignees, cells: [
                    getLocalizedTaskTitle(t) || '—',
                    assignees.map(person => person.name).join(text(', ', '، ')) || text('Unassigned', 'غير معينة'),
                    label(status, 'status'), label(t.priority, 'priority'),
                    dayOf(t.created_at), due, done(status) ? dayOf(t.completed_at) : '',
                    name(t.created_by), name(t.supervisor_id), dayOf(t.archived_at)
                ]
            },today);
        }).filter(row => field !== 'completed_at' || row.group === 'done');
    }

    function download(headers, rows, filter, summary, format, active, prior) {
        const X = window.XLSX;
        const book = X.utils.book_new();
        book.Workbook = { Views: [{ RTL: currentLang === 'ar' }] };
        const labels=follow.outcomes(), reasons=follow.reasons();
        const detailHeaders=[...headers,text('Outcome','النتيجة'),text('Delay reason','سبب التأخير'),
            text('Next action','الخطوة التالية'),text('Follow up','المتابعة'),text('Last activity','آخر نشاط'),
            text('At Sunday close','عند الإقفال يوم الأحد')];
        const details=rows.map(r=>[...r.cells,labels[r.outcome],reasons[r.state.reason]||'',r.state.step||'',
            r.state.follow||'',r.activity,labels[r.state.snapshot]||'']);
        const table = X.utils.aoa_to_sheet([detailHeaders, ...details]);
        table['!cols'] = [48, 36, 22, 16, 17, 17, 17, 28, 28, 17, 24, 28, 45, 17, 17, 24].map(wch => ({ wch }));
        table['!autofilter'] = { ref: table['!ref'] };
        // Keep dates sortable without letting the device timezone shift the day.
        for (let r = 2; r <= rows.length + 1; r++) {
            for (const col of ['E', 'F', 'G', 'J','N','O']) {
                const cell = table[col + r];
                if (cell?.v) Object.assign(cell, { t: 'n', v: Date.parse(cell.v + 'T00:00:00Z') / 86400000 + 25569, z: 'yyyy-mm-dd' });
            }
        }
        X.utils.book_append_sheet(book, table, text('Tasks', 'المهام'));
        const metrics=follow.measures(rows);
        summary.splice(-1,0,
            [text('On-time rate','نسبة الالتزام'),follow.percent(metrics.rate)],
            [text('Previous period','الفترة السابقة'),follow.percent(follow.measures(prior).rate)],
            [text('Completion','الإنجاز'),follow.percent(metrics.completion)],
            [labels.ontime,metrics.counts.ontime],[labels.late,metrics.counts.late],
            [text('Inactive','دون تحديث'),rows.filter(r=>r.idle).length]);
        const info = X.utils.aoa_to_sheet(summary);
        info['!cols'] = [{ wch: 28 }, { wch: 38 }];
        X.utils.book_append_sheet(book, info, text('Summary', 'الملخص'));
        const workload=[follow.peopleHeaders(),...follow.people(rows).map(follow.personCells)];
        const team=X.utils.aoa_to_sheet(workload);
        team['!cols']=[36,16,16,16,16,16].map(wch=>({wch}));
        X.utils.book_append_sheet(book,team,text('Workload','عبء العمل'));
        const name='SYS-HR-Tasks-'+filter.field+'-'+filter.from+'_'+filter.to;
        if (window.TaskReportFiles) return window.TaskReportFiles.exportReport({
            X,book,format,active,filter,name,text,details:[detailHeaders,...details],summary,workload,
            tones:rows.map(r=>({ontime:'success',late:'warning',overdue:'danger',upcoming:'info'})[r.outcome]||'muted')
        });
        if (format!=='xlsx') throw Error('Report renderer unavailable');
        X.writeFile(book,name+'.xlsx');
    }

    function mount(root) {
        if (!root || !allowed()) return;
        const epoch = viewSessionEpoch, id = currentUser.id, access = sessionScope();
        const current = () => root.isConnected && currentView === 'task_reports' &&
            epoch === viewSessionEpoch && currentUser?.id === id && allowed();
        const headers = [text('Task', 'المهمة'), text('Assigned to', 'المكلفون'), text('Status', 'الحالة'),
            text('Priority', 'الأولوية'), text('Created', 'تاريخ الإنشاء'), text('Due date', 'تاريخ الاستحقاق'),
            text('Completed on', 'تاريخ الإنجاز'), text('Created by', 'المنشئ'), text('Supervisor', 'المشرف'),
            text('Archived on', 'تاريخ الأرشفة')];
        const groups = { all: text('All tasks', 'جميع المهام'), open: text('Open', 'مفتوحة'),
            overdue: text('Overdue', 'متأخرة'), done: text('Completed', 'مكتملة'), canceled: text('Canceled', 'ملغاة') };
        const icons = { open: 'clock', overdue: 'alert-circle', done: 'check-circle', canceled: 'x-circle' };
        const today = getRiyadhDateISO(), end = weekEnd(today);
        const refresh = text('Update report', 'تحديث التقرير');
        const searchLabel = text('Search tasks or people', 'ابحث عن مهمة أو شخص');
        const resetLabel = text('Clear filters', 'مسح الفلاتر');
        const dateBasis = text('Date basis', 'التصفية حسب');
        root.innerHTML = `
            <header class="tr-head">
                <div><h1>${text('Tasks Follow-Up', 'متابعة المهام')}</h1>
                <p>${text('Weekly review · Sunday to Saturday · Riyadh time', 'المراجعة الأسبوعية · الأحد إلى السبت · توقيت الرياض')}</p></div>
                <div class="fu-exports">
                <button id="trPrint" type="button" class="btn btn-secondary" disabled><i data-lucide="printer"></i>${text('Print','طباعة')}</button>
                <button id="trPdf" type="button" class="btn btn-secondary" disabled><i data-lucide="file-text"></i>PDF</button>
                <button type="button" class="btn btn-primary" id="trExport" disabled>
                    <i data-lucide="download"></i><bdi>${text('Download Excel', 'تنزيل Excel')}</bdi><span hidden></span>
                </button></div>
            </header>
            <form class="tr-panel tr-controls" novalidate>
                <div class="tr-options">
                    <div class="tr-periods">
                        <button type="button" data-period="week">${text('Last week','الأسبوع الماضي')}</button>
                        <button type="button" data-period="current">${text('This week','هذا الأسبوع')}</button>
                        <button type="button" data-period="7">${text('Last 7 days', 'آخر ٧ أيام')}</button>
                        <button type="button" data-period="30">${text('Last 30 days', 'آخر ٣٠ يومًا')}</button>
                        <button type="button" data-period="month">${text('This month', 'هذا الشهر')}</button>
                    </div>
                    <button id="trDates" aria-controls="trFields trArchive" aria-expanded="false" type="button">
                        <i data-lucide="sliders-horizontal"></i><span></span><i data-lucide="chevron-down"></i>
                    </button>
                    <div id="trArchive">
                        ${access.archived_tasks && access.tasks ? '<label><input type="checkbox" name="archive" checked> ' + text('Include archived tasks', 'تضمين المهام المؤرشفة') + '</label>' : ''}
                        ${!access.tasks ? text('Archived tasks only', 'المهام المؤرشفة فقط') : ''}
                    </div>
                </div>
                <div class="tr-fields" id="trFields">
                    <label>${dateBasis}<select name="basis">
                        ${fields.map((f, i) => '<option value="' + f + '"'+(i===1?' selected':'')+'>' + headers[4+i] + '</option>').join('')}
                    </select></label>
                    <label>${text('From', 'من')}<input type="date" name="from" required value="${shift(end, -6)}"></label>
                    <label>${text('To', 'إلى')}<input type="date" name="to" required value="${end}"></label>
                    <button class="btn btn-secondary" type="submit" title="${refresh}" aria-label="${refresh}"><i data-lucide="refresh-cw"></i><span>${refresh}</span></button>
                </div>
            </form>
            <div role="status" id="trNotice"></div>
            <section class="tr-results" hidden>
                <div class="tr-toolbar tr-panel">
                    <select id="trEmployee" aria-label="${text('Assigned employee', 'الموظف المكلّف')}"></select>
                    <label class="tr-search"><i data-lucide="search"></i><input type="search" id="trQuery" maxlength="150" placeholder="${searchLabel}" aria-label="${searchLabel}" autocomplete="off"></label>
                    <button type="button" id="trReset" hidden>${resetLabel}</button>
                </div>
                <section id="fuSummary"></section>
                <div class="tr-totals" role="group" aria-label="${text('Filter by status', 'تصفية حسب الحالة')}">
                    ${Object.entries(groups).map(([key, name]) => `
                        <button type="button" class="tr-${key}" data-group="${key}" aria-pressed="false">
                            ${key === 'all' ? '<span class="tr-ring" aria-hidden="true"></span>' : '<i data-lucide="' + icons[key] + '"></i>'}
                            <span>${name}</span><strong></strong>
                            ${key === 'all' ? '<small></small>' : ''}
                        </button>`).join('')}
                </div>
                <div class="fu-columns"><div class="tr-panel">
                    <div class="fu-list-heading">
                        <h2 role="status" id="trCount"></h2>
                        <button class="btn btn-primary" type="button" id="trBulk" aria-haspopup="dialog" hidden>
                            <i data-lucide="send"></i>${text('Bulk request updates','طلب تحديثات جماعية')}
                        </button>
                    </div>
                    <div class="tr-scroll">
                        <table aria-label="${text('Report preview', 'معاينة التقرير')}"><thead><tr>
                            <th scope="col">${headers[0]}</th><th scope="col">${headers[1]}</th>
                            <th scope="col">${headers[2]}</th><th scope="col" id="trDateHeading"></th>
                        </tr></thead><tbody></tbody></table>
                    </div>
                    <p id="trEmpty" hidden>${text('No matching tasks. Clear filters or try another search.', 'لا توجد مهام مطابقة. امسح الفلاتر أو غيّر البحث.')}</p>
                    <footer hidden><span></span>
                        <button class="btn btn-secondary" type="button" id="trPrev">${text('Previous', 'السابق')}</button>
                        <button class="btn btn-secondary" type="button" id="trNext">${text('Next', 'التالي')}</button>
                    </footer>
                </div><aside id="fuPanel" class="tr-panel" hidden></aside></div>
            </section>`;
        const el = selector => root.querySelector(selector);
        const form = el('form'), controls = form.elements, notice = el('#trNotice'), save = el('#trExport');
        const results = el('.tr-results'), size = 20;
        const search = el('#trQuery'), badges = root.querySelectorAll('[data-group]');
        const employee = el('#trEmployee');
        let employeeId = '', selectedId = '', prior = [];
        const extra = {attention:text('Needs attention','تحتاج متابعة'),idle:text('Inactive','دون تحديث'),
            blocked:text('Blocked','متعطلة'),pending:text('Awaiting reply','بانتظار الرد'),...follow.outcomes()};
        const exportButtons=[save,el('#trPrint'),el('#trPdf')];
        const bulk = el('#trBulk');
        const lockExports = locked => [...exportButtons,bulk].forEach(b=>b.disabled=locked);
        let revision = 0, rows = [], page = 0, busy = false, status = 'all';
        const selection = () => ({
            field: controls.basis.value, from: controls.from.value, to: controls.to.value,
            active: !!access.tasks, archive: !!access.archived_tasks && (!access.tasks || controls.archive.checked)
        });
        const matches = (row, key) => key === 'all' || row.group === key || (key === 'open' && row.group === 'overdue') || follow.match(row,key);
        const totals = list => Object.keys(groups).map(key => [
            key === 'overdue' ? text('Overdue (open)', 'المتأخرة من المفتوحة') : groups[key],
            list.filter(row => matches(row, key)).length
        ]);
        function refreshEmployees() {
            const names = new Map();
            for (const row of rows) {
                for (const person of row.assignees) names.set(person.id, person.name);
            }
            const sorted = [...names].sort(([a, left], [b, right]) =>
                left.localeCompare(right, currentLang) || a.localeCompare(b));
            const options = [new Option(text('All employees', 'جميع الموظفين'), '')];
            // A changed date range must never silently broaden a filtered export.
            if (employeeId && !names.has(employeeId)) {
                options.push(new Option(text('Selected employee · no tasks', 'الموظف المختار · لا توجد مهام'), employeeId));
            }
            for (const [id, name] of sorted) options.push(new Option(name, id));
            employee.replaceChildren(...options);
            employee.value = employeeId;
        }
        const searched = (source=rows) => {
            const term = search.value.trim().toLowerCase();
            return source.filter(({ assignees, cells }) =>
                (!employeeId || assignees.some(person => person.id === employeeId)) &&
                (!term || [0, 1, 7, 8].some(i => cells[i].toLowerCase().includes(term))));
        };

        function preview({id,group,cells,state,idle,outcome}, dateIndex) {
            const value = i => escapeHTML(String(cells[i] || '—'));
            const metadata = [4, 5, 6, 7, 8, 9].filter(i => i !== dateIndex);
            return `<tr class="tr-${group}" data-report-id="${escapeHTML(id)}" aria-current="${selectedId===id}">
                <td><button type="button" class="tr-expand" aria-expanded="false">
                    <bdi>${value(0)}</bdi></button>
                    <small>${headers[3]} · ${value(3)}${cells[9] ? ' · ' + text('Archived', 'مؤرشفة') : ''}</small>
                    ${state.reason && state.reason!=='none'?`<small>${follow.reasons()[state.reason]}</small>`:''}
                    ${idle?`<small>${text('No activity for 3 workdays','لا يوجد نشاط منذ ٣ أيام عمل')}</small>`:''}
                </td>
                <td><small>${headers[1]}</small><bdi>${value(1)}</bdi></td>
                <td><span class="tr-badge">${['overdue','late','ontime'].includes(outcome)?follow.outcomes()[outcome]:value(2)}</span></td>
                <td><small>${headers[dateIndex]}</small><bdi>${value(dateIndex)}</bdi></td>
            </tr><tr class="tr-detail" hidden><td colspan="4"><dl>
                ${metadata.map(i => '<div><dt>' + headers[i] + '</dt><dd><bdi>' + value(i) + '</bdi></dd></div>').join('')}
            </dl></td></tr>`;
        }

        function showPanel(row) {
            selectedId=row?.id || '';
            root.querySelectorAll('[data-report-id]').forEach(tr=>tr.setAttribute('aria-current',tr.dataset.reportId===selectedId));
            follow.panel(el('#fuPanel'),row,current,()=>load());
        }
        function draw() {
            results.hidden = !rows.length;
            const found = searched();
            const list = found.filter(row => matches(row, status));
            const overdue = list.filter(r=>r.editable && r.group==='overdue' && r.assignees.some(p=>p.id!==id));
            bulk.hidden = !overdue.length;
            bulk.onclick = () => {
                const stamp=revision;
                const active=()=>current() && revision===stamp && !busy;
                if (active() && overdue.length) follow.bulk(root,overdue,active,()=>load());
            };
            lockExports(busy || !list.length);
            el('#trExport span').hidden = !list.length;
            el('#trExport span').textContent = list.length;
            if (!rows.length) return list;
            for (const button of badges) {
                const key = button.dataset.group;
                button.setAttribute('aria-pressed', key === status);
                button.querySelector('strong').textContent = found.filter(row => matches(row, key)).length;
            }
            const rate = follow.measures(found).completion;
            follow.summary(el('#fuSummary'),found,searched(prior),status,
                key=>{status=status===key?'all':key;refilter();},
                person=>{employee.value=person;employee.onchange();});
            el('.tr-ring').style.setProperty('--rate', (rate||0) + '%');
            el('.tr-all small').textContent = text(follow.percent(rate)+' completed', 'نسبة الإنجاز '+follow.percent(rate));
            el('#trReset').hidden = !employeeId && !search.value && status === 'all';
            el('#trCount').textContent = (groups[status]||extra[status]) + ' · ' + list.length;
            el('.tr-scroll').hidden = !list.length;
            el('#trEmpty').hidden = !!list.length;
            const first = page * size, dateIndex = 4 + fields.indexOf(controls.basis.value);
            el('#trDateHeading').textContent = headers[dateIndex];
            const visible=list.slice(first,first+size);
            el('tbody').innerHTML = visible.map(row => preview(row, dateIndex)).join('');
            showPanel(visible.find(r=>r.id===selectedId) || visible.find(r=>r.attention) || visible[0]);
            el('footer').hidden = list.length <= size;
            el('footer span').textContent = (first + 1) + '–' + Math.min(first + size, list.length) + ' / ' + list.length;
            el('#trPrev').disabled = !page;
            el('#trNext').disabled = first + size >= list.length;
            return list;
        }

        function refilter() {
            if (busy) {
                revision++;
                busy = false;
                notice.textContent = '';
            }
            page = 0;
            draw();
        }
        search.oninput = refilter;
        employee.onchange = () => {
            employeeId = employee.value;
            refilter();
        };
        for (const button of badges) button.onclick = () => {
            status = status === button.dataset.group ? 'all' : button.dataset.group;
            refilter();
        };
        el('#trReset').onclick = () => {
            status = 'all';
            search.value = '';
            employeeId = '';
            refreshEmployees();
            refilter();
            search.focus();
        };
        el('tbody').onclick = event => {
            const button = event.target.closest('tr')?.querySelector('.tr-expand');
            if (!button || (event.detail && window.getSelection()?.toString())) return;
            const detail = button.closest('tr').nextElementSibling;
            showPanel(rows.find(r=>r.id===button.closest('tr').dataset.reportId));
            if (root.clientWidth<940) el('#fuPanel').scrollIntoView({block:'nearest'});
            detail.hidden = !detail.hidden;
            button.setAttribute('aria-expanded', !detail.hidden);
        };

        const dates = el('#trDates');
        dates.onclick = () => dates.setAttribute('aria-expanded', dates.getAttribute('aria-expanded') !== 'true');
        function periodDates(period,now) {
            const last=weekEnd(now);
            if (period==='week') return [shift(last,-6),last];
            if (period==='current') return [shift(last,1),shift(last,7)];
            return [period==='month'?now.slice(0,8)+'01':shift(now,1-Number(period)),now];
        }
        function clear() {
            revision++;
            el('#fuBulk')?.remove();
            bulk.onclick=null;
            rows = [];
            prior = [];
            el('#fuSummary').replaceChildren();
            el('#fuSummary').onclick=null;
            el('#fuPanel').replaceChildren();
            page = 0;
            busy = false;
            results.hidden = true;
            el('tbody').replaceChildren();
            employee.replaceChildren();
            el('#trExport span').hidden = true;
            const { field, from, to } = selection();
            const interval = document.createElement('bdi');
            interval.dir = 'ltr';
            interval.textContent = from === to ? from : [from, to].filter(Boolean).join(' – ');
            dates.querySelector('span').replaceChildren(headers[4 + fields.indexOf(field)] + ' · ', interval);
            const now = getRiyadhDateISO();
            for (const button of form.querySelectorAll('[data-period]')) {
                const period = button.dataset.period;
                const [start,finish]=periodDates(period,now);
                button.setAttribute('aria-pressed', controls.from.value === start && controls.to.value === finish);
            }
            lockExports(true);
            notice.textContent = '';
        }

        async function load(exporting = false) {
            if (!current() || busy || (exporting && !rows.length)) return;
            const filter = selection();
            if (!exporting) clear();
            if (![filter.from, filter.to].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day)) ||
                filter.from > filter.to || filter.to === '9999-12-31') {
                notice.textContent = text('Choose both dates. The end date must be on or after the start date.', 'حدد التاريخين. يجب ألا يسبق تاريخ النهاية تاريخ البداية.');
                return;
            }
            const token = ++revision;
            const valid = () => token === revision && current();
            busy = true;
            lockExports(true);
            notice.textContent = exporting ? text('Checking access and updating totals…', 'جارٍ التحقق من الصلاحيات وتحديث الأعداد…') :
                text('Loading tasks…', 'جارٍ تحميل المهام…');
            try {
                const client = window.supabaseClient;
                const fresh = await checkedScope(client, id);
                if (!valid()) return;
                if ((filter.active && !fresh.tasks) || (filter.archive && !fresh.archived_tasks)) {
                    clear();
                    notice.textContent = text('Your access changed. Reopen Tasks Follow-Up.', 'تغيرت صلاحياتك. أعد فتح متابعة المهام.');
                    return;
                }
                const updated = await readRows(client, filter, valid);
                if (!valid()) return;
                const days=follow.span(filter.from,filter.to)+1;
                const earlier=shift(filter.from,-days);
                const comparison=earlier.length===10 && earlier>'0000-12-31' ? await readRows(client,
                    {...filter,from:earlier,to:shift(filter.from,-1)},valid) : [];
                if (!valid()) return;
                const changed = exporting && (JSON.stringify(rows)!==JSON.stringify(updated)||JSON.stringify(prior)!==JSON.stringify(comparison));
                prior=comparison;
                rows = updated;
                if (!exporting || changed) refreshEmployees();
                if (!exporting || changed) page = 0;
                busy = false;
                const list = draw();
                notice.textContent = !rows.length ? text('No tasks match these dates.', 'لا توجد مهام ضمن هذه الفترة.') :
                    changed ? text('The task list changed. Review the updated report before downloading.', 'تغيرت المهام. راجع التقرير المحدث قبل التنزيل.') : '';
                if (exporting && !changed && list.length) {
                    busy=true;
                    lockExports(true);
                    await download(headers, list, filter, [
                        [text('Date basis', 'التصفية حسب'), headers[4 + fields.indexOf(filter.field)]],
                        [text('From', 'من'), filter.from], [text('To', 'إلى'), filter.to],
                        [text('Time zone', 'المنطقة الزمنية'), 'Asia/Riyadh'],
                        [text('Archived tasks', 'المهام المؤرشفة'), !filter.active ? text('Only', 'فقط') : filter.archive ? text('Included', 'مشمولة') : text('Excluded', 'مستبعدة')],
                        ...totals(list),
                        [headers[2], groups[status]||extra[status]],
                        [text('Search', 'البحث'), search.value.trim()],
                        [headers[1], employee.selectedOptions[0].text]
                    ],exporting,valid,searched(prior).filter(r=>matches(r,status)));
                    if (valid()) {busy=false;lockExports(false);}
                }
            } catch {
                if (!valid()) return;
                clear();
                notice.textContent = text('Could not prepare the report. Use Update report to try again.', 'تعذر إعداد التقرير. اضغط على تحديث التقرير للمحاولة مجددًا.');
            }
        }

        form.oninput = clear;
        form.onchange = () => load();
        form.onsubmit = e => { e.preventDefault(); load(); };
        for (const button of form.querySelectorAll('[data-period]')) button.onclick = () => {
            const now = getRiyadhDateISO(), period = button.dataset.period;
            [controls.from.value,controls.to.value]=periodDates(period,now);
            clear();
            load();
        };
        function goTo(next) {
            page = next;
            draw();
            el('#trCount').scrollIntoView({ block: 'start' });
            el('.tr-expand')?.focus({ preventScroll: true });
        }
        el('#trPrev').onclick = () => goTo(page - 1);
        el('#trNext').onclick = () => goTo(page + 1);
        save.onclick = () => load('xlsx');
        el('#trPrint').onclick = () => load('print');
        el('#trPdf').onclick = () => load('pdf');
        load();
    }

    return { allowed, mount,
        // Reuse the same task visibility, co-assignees and date boundaries for Performance.
        adminRows: async (filter,valid) => {
            if (!valid() || !isAdminRole(currentUserRole) || !allowed()) throw Error('Access changed');
            return readRows(window.supabaseClient,{...filter,active:true,archive:true},valid);
        }
    };
})();
