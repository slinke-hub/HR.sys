const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const page = await browser.newPage();
        await loadShell(page, process.env.RADAR_BUILD_DIR);
        for (const [index, role, visible, lang, width] of [
            [1, 'ADMIN', true, 'en', 1440], [2, 'ADMIN', true, 'ar', 390],
            [3, 'ADMIN', true, 'ar', 768], [6, 'ADMIN', true, 'en', 360],
            [4, 'MANAGER', false, 'en', 1440], [5, 'SUPERVISOR', false, 'ar', 390],
            [18, 'ADMIN', false, 'ar', 768], [30, 'ADMIN', false, 'en', 360]
        ]) {
            await page.setViewport({ width, height: 850 });
            const result = await page.evaluate(async (index, role, lang, visible) => {
                window.stopEmployeesRadar();
                stopDashboardKpiRealtime();
                currentUser = { id: 'viewer' };
                currentUserRole = role;
                currentUserProfile = { id: 'viewer', role, is_active: true, emp_index: index,
                    employee_id: index === 2 ? null : 'MQ-' + String(index).padStart(2, '0') };
                currentLang = window.currentLang = lang;
                currentView = 'dashboard';
                document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
                const subscriptions = [];
                window.supabaseClient = {
                    channel(name) {
                        return {
                            on(_, config) { subscriptions.push(name + '/' + config.table); return this; },
                            subscribe() { return this; }
                        };
                    },
                    removeChannel() {}
                };
                const rows = ['Alpha','Beta'].map((name,i) => ({
                    full_name: name, employee_id: 'person-' + i, attendance_id: 'row-' + i,
                    clocked_out: !!i, clock_in_time: visible ? '2026-12-01T06:21:00Z' : null,
                    clock_out_time: visible && i ? '2026-12-01T16:48:00Z' : null
                }));
                db.fetchDashboardKpiCounts = async () => null;
                const view = document.getElementById('viewContainer');
                view.innerHTML = '<div id="dashboardKpiOverview"></div><div id="employeesRadarCount"></div><div id="employeesRadarOutCount"></div><div id="employeesRadarList"></div>';
                const byId = id => document.getElementById(id);
                const group = () => renderEmployeesRadarGroups(rows);
                const before = group();
                window.initializeEmployeesRadar(rows);
                startDashboardKpiRealtime();
                await window.refreshEmployeesRadar(rows);
                const state = {
                    inCount: byId('employeesRadarCount').textContent,
                    outCount: byId('employeesRadarClockedOutCount').textContent,
                    initialTimes: (before.match(/<time>/g) || []).length,
                    times: view.querySelectorAll('#employeesRadarList time').length,
                    names: [...view.querySelectorAll('.employees-radar-name')].map(n => n.textContent),
                    buttons: view.querySelectorAll('.employees-radar-clockout').length,
                    raw: subscriptions.some(s => s.endsWith('/attendance')),
                    cachedTimes: /clock_in_time|clock_out_time|T06:21/.test(JSON.stringify(window.employeesRadarAttendanceCache))
                };
                if (!visible) {
                    const stale = [{ full_name: 'Old', clock_in_time: '2026-12-01T11:22:00Z' }];
                    state.staleTime = renderEmployeesRadarGroups(stale).includes('<time>');
                }
                if (role === 'ADMIN' && !visible) {
                    const calls = [];
                    db.clockOutFromRadar = async (...args) => { calls.push(args); return {success:true}; };
                    db.fetchEmployeesRadarAttendance = async () => [{...rows[0],clocked_out:true}, rows[1]];
                    window.openEmployeesRadarClockOut('row-0');
                    byId('employeesRadarClockOutLocation').value = 'https://maps.google.com/?q=24,46';
                    await window.handleEmployeesRadarClockOut({ preventDefault() {} });
                    state.calls = calls;
                    state.after = [byId('employeesRadarCount').textContent,byId('employeesRadarClockedOutCount').textContent,
                        view.querySelectorAll('#employeesRadarList time, .employees-radar-clockout').length];
                }
                window.stopEmployeesRadar();
                stopDashboardKpiRealtime();
                return state;
            }, index, role, lang, visible);
            assert.equal(result.inCount, '1');
            assert.equal(result.outCount, '1');
            assert.deepEqual(result.names, ['Alpha','Beta']);
            assert.equal(result.initialTimes, visible ? 2 : 0);
            assert.equal(result.times, result.initialTimes);
            assert.equal(result.raw, visible);
            assert.equal(result.cachedTimes, false);
            assert.equal(result.buttons, role === 'ADMIN' ? 1 : 0);
            if (!visible) assert.equal(result.staleTime, false);
            if (!visible && role === 'ADMIN') {
                assert.deepEqual(result.calls, [['row-0','https://maps.google.com/?q=24,46']]);
                assert.deepEqual(result.after, ['0','2',0]);
            }
            console.log('PASS', index, role, lang, width);
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
