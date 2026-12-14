// Each attendance record represents one shift. A midnight auto-close stays on
// its original work date, even though the out punch occurs on the next day.
const attendanceLog = (() => {
    const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Riyadh', dateStyle: 'short' });
    const dayKey = value => Number.isFinite(Date.parse(value)) ? dayFormat.format(new Date(value)) : '';
    const label = (en, ar) => currentLang === 'ar' ? ar : en;
    const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit' });
    const time = value => dayKey(value) ? timeFormat.format(new Date(value)) : '—';
    const date = day => day ? new Date(day + 'T12:00:00+03:00').toLocaleDateString(
        currentLang === 'ar' ? 'ar-SA-u-ca-gregory' : 'en-GB',
        { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Riyadh' }) : '—';
    const duration = ms => {
        const mins = Math.round(ms / 60000);
        return `${Math.floor(mins / 60)}${label('h', 'س')} ${String(mins % 60).padStart(2, '0')}${label('m', 'د')}`;
    };
    const status = key => ({
        active: label('On shift', 'على رأس العمل'),
        closed: label('Completed', 'مكتمل'),
        auto: label('Automatic clock-out', 'انصراف تلقائي'),
        missing: label('Missing clock-out', 'انصراف غير مسجل'),
        invalid: label('Check times', 'تحقق من الوقت')
    })[key];

    function group(punches, today, employees) {
        const records = new Map();
        for (const p of punches) {
            const key = p.employee_id + '/' + p.attendance_id;
            if (!records.has(key)) records.set(key, { employee: employees[p.employee_id] });
            const item = records.get(key);
            if (p.punch_type === 'IN') item.start = p;
            if (p.punch_type === 'OUT') item.end = p;
        }
        const result = [];
        for (const record of records.values()) {
            const { start, end, employee } = record;
            const first = Date.parse(start?.punch_time);
            const last = Date.parse(end?.punch_time);
            const day = start?.attendance_date || end?.attendance_date || dayKey(start?.punch_time);
            const invalid = !Number.isFinite(first) || !dayKey(day) || day > today || (end && (!Number.isFinite(last) || last < first));
            const state = invalid ? 'invalid' : !end ? (day === today ? 'active' : 'missing') :
                end.clock_out_type === 'AUTO' ? 'auto' : 'closed';
            const complete = state === 'closed' || state === 'auto';
            const overtimeHours = Number(end?.overtime_hours);
            const search = employee ? directorySearchKey([employee.full_name, employee.full_name_en,
                employee.display_name_ar, employee.emp_index, directoryId(employee)].join(' ')) : '';
            result.push({ ...record, search, day: dayKey(day) ? day : '', state, review: !['active', 'closed'].includes(state),
                elapsed: complete ? last - first : null,
                overtime: complete && Number.isFinite(overtimeHours) && overtimeHours > 0 ? overtimeHours * 3600000 : 0 });
        }
        return result.sort((a, b) => b.day.localeCompare(a.day) || Date.parse(b.start?.punch_time) - Date.parse(a.start?.punch_time));
    }

    const pageSize = 20;
    let records = [];
    let page = 0;
    let filters = {};
    function clear() {
        records = [];
        page = 0;
        filters = {};
        window.attendanceEmployeeCache = {};
        window.attendancePunchCache = {};
        document.getElementById('attendanceEditModal')?.remove();
    }
    function load(shifts) {
        records = shifts;
    }
    function apply(action = 'filter') {
        const root = document.querySelector('#attendanceWorkspace');
        if (!root || currentView !== 'time') return;
        const form = root.querySelector('form');
        if (!form) return;
        if (action === 'restore') {
            for (const [key, value] of Object.entries(filters)) {
                if (form.elements[key]) form.elements[key].value = value;
            }
        } else if (action === 'reset') form.reset();
        else if (action === 'review') form.elements.state.value = 'review';
        if (action === 'next') page++;
        else if (action === 'prev') page--;
        else if (action !== 'restore') page = 0;

        filters = Object.fromEntries(new FormData(form));
        const terms = directorySearchKey(filters.person || '').split(/\s+/);
        const matches = records.filter(r => (!filters.day || r.day === filters.day)
            && (!filters.state || filters.state === r.state || (filters.state === 'review' && r.review)
                || (filters.state === 'overtime' && r.overtime > 0))
            && terms.every(term => r.search.includes(term)));
        const count = matches.length;
        page = Math.max(0, Math.min(page, Math.ceil(count / pageSize) - 1));
        const offset = page * pageSize;
        const visible = matches.slice(offset, offset + pageSize);
        const set = (selector, text) => { root.querySelector(selector).textContent = text; };
        set('[data-log-hours]', duration(matches.reduce((sum, r) => sum + (r.elapsed || 0), 0)));
        set('[data-log-extra]', duration(matches.reduce((sum, r) => sum + r.overtime, 0)));
        set('[data-log-review]', matches.filter(r => r.review).length);
        set('[data-log-count]', count);
        set('#attendanceRange', count ? label(`${offset + 1}–${offset + visible.length} of ${count}`, `${offset + 1}–${offset + visible.length} من ${count}`) : '');
        root.querySelector('[data-log-prev]').disabled = page === 0;
        root.querySelector('[data-log-next]').disabled = offset + pageSize >= count;
        root.querySelector('[data-log-pages]').hidden = count <= pageSize;
        root.querySelector('#attendanceNoFilterResults').hidden = count > 0;
        const table = root.querySelector('table');
        table.hidden = !count;
        table.tBodies[0].innerHTML = visible.map(record => renderAttendanceRow(record, root.dataset.company === 'true', root.dataset.edit === 'true')).join('');
        window.lucide?.createIcons({ root: table.tBodies[0] });
        if (action === 'next' || action === 'prev') root.querySelector('form').scrollIntoView({block:'start'});
    }
    return { group, time, date, dayKey, label, duration, status, clear, load, apply };
})();
