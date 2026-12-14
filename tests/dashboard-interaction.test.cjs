const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const { root, loadShell } = require('./web-shell-fixture.cjs');

async function scenario(page, role, lang, theme, width, mode) {
    await page.setViewport({ width, height: width < 500 ? 840 : 960, hasTouch: width < 500 });
    const result = await page.evaluate(async (role, lang, theme, mode) => {
        const restricted = mode === 'restricted';
        const offline = mode === 'offline';
        const ar = lang === 'ar';
        currentUser = { id: 'self' };
        currentUserProfile = { id: 'self', full_name: 'Dana', display_name_ar: 'دانا', role, annual_leave_allowance: role === 'EMPLOYEE' ? null : 24 };
        currentUserRole = role;
        currentLang = window.currentLang = lang;
        document.documentElement.lang = lang;
        document.documentElement.dir = ar ? 'rtl' : 'ltr';
        document.documentElement.dataset.theme = theme;
        if (innerWidth < 500) document.documentElement.dataset.platform = 'android';
        else delete document.documentElement.dataset.platform;
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display = 'flex';
        document.querySelector('.sidebar').style.display = '';
        updateTranslations();
        updateTopbarProfile({ ...currentUserProfile, avatar_url: '/images/favicon.png' });
        window.appUserPermissions = restricted ? ['dashboard', 'tasks'] : ['dashboard', 'requests', 'tasks', 'time', 'documents'];
        window.appUserDisabledFeatures = restricted ? ['attendance_clock','dashboard_employees_radar','dashboard_announcements','dashboard_quick_actions'] : [];
        await updateSidebarVisibility();
        const calls = [];
        const date = offset => new Date(Date.parse(getRiyadhDateISO()) + offset * 86400000).toISOString().slice(0, 10);
        const work = [-1, 0, 1, 2, 3, 6, 7].map((days, i) => ({
            id: String(i), title: ar ? 'مراجعة جدول الفريق' : 'Review team schedule', priority: 'medium',
            due_date: date(days), assignee_id: 'self'
        }));
        work.push(
            { id: 'urgent', title: 'Design review', priority: 'urgent', assignee_ids: ['self'], due_date: 'invalid' },
            { id: 'other', title: 'Other team', assignee_id: 'other' },
            { id: 'old', title: 'Archived', assignee_id: 'self', archived_at: date(-3) },
            { id: 'closed', status: 'Canceled', assignee_id: 'self' }
        );
        Object.assign(db, {
            getUserProfile: async () => currentUserProfile,
            fetchUsers: async () => [],
            fetchAllProfiles: async () => [currentUserProfile],
            fetchAnnouncements: async () => {
                calls.push('announcements');
                return offline ? null : [{ title: ar ? 'اجتماع الفريق' : 'Team meeting', content: ar ? 'جدول الأعمال متاح الآن.' : 'The agenda is ready.', created_at: date(0) }];
            },
            fetchTasks: async () => offline ? null : work,
            fetchGenericRequests: async id => {
                calls.push('requests-' + id);
                return offline ? null : [{ employee_id:'self', status:'PENDING' }, { employee_id:'other', status:'PENDING' }];
            },
            fetchLeaveRequests: async () => [],
            fetchTodayAttendance: async () => offline ? false : { id: 'punch', employee_id:'self', date:date(0), clock_in_time: date(0) + 'T05:30:00Z' },
            fetchEmployeesRadarAttendance: async () => { calls.push('radar'); return []; },
            fetchDashboardKpiCounts: async () => null
        });
        window.supabaseClient = { from(table) {
            calls.push(table);
            const data = table === 'employee_documents' && role === 'ADMIN'
                ? Array.from({ length: 20 }, (_, i) => ({ doc_name: 'Certificate ' + i, expiration_date: date(i - 3) })) : [];
            const response = { data, error: offline ? new Error('Unavailable') : null };
            return { select: () => ({ ...response, eq: (_, id) => { calls.push('documents-' + id); return response; } }) };
        }};
        await renderView('dashboard');
        document.getElementById('viewContainer').scrollTop = 0;
        return { calls, rendered: !!document.querySelector('.ui02-dashboard-shell'), error: document.querySelector('#viewContainer pre')?.textContent };
    }, role, lang, theme, mode);
    assert.ok(result.rendered, result.error || 'Dashboard failed to render');
    const view = async selector => page.$eval(selector, el => el.textContent.trim());
    assert.ok(await page.$eval('#viewContainer', el => el.scrollWidth <= el.clientWidth + 1), 'Dashboard fits at ' + width);
    if (mode === 'restricted') {
        for (const selector of ['.ui02-quick-actions', '.ui02-dashboard-announcements', '.ui02-expiry-card', '#employeesRadarWidget', '#attendanceClockButton', '.short-leave-card']) {
            assert.equal(await page.$(selector), null, selector);
        }
        assert.ok(await page.$('.ui02-dashboard-work-focus'));
        assert.deepEqual(result.calls, ['requests-self']);
    } else if (mode === 'offline') {
        assert.equal(await page.$('#attendanceClockButton'), null);
        assert.equal(await view('.ui02-command-card--amber strong'), '—');
        assert.equal(await view('.ui02-command-card--teal strong'), '—');
        assert.match(await view('.ui02-expiry-card'), /could not be loaded/);
        assert.match(await view('.ui02-dashboard-work-focus'), /could not be loaded/);
        assert.match(await view('.annual-leave-widget'), /Balance unavailable/);
    } else {
        assert.equal(await view('.ui02-command-card--amber strong'), '1');
        assert.deepEqual(await page.$$eval('.ui02-operating-metrics button strong', nodes => nodes.map(el => el.textContent)),
            [role === 'ADMIN' ? '9' : '8', '7', '5']);
        assert.equal((await page.$$('#focus-attention .ui02-focus-task')).length, 4);
        assert.equal(await page.$eval('#focus-attention .ui02-focus-task', el => el.dataset.taskId), '0');
        if (role === 'EMPLOYEE') {
            assert.equal(await view('.annual-leave-widget-balance strong'), '—');
            assert.ok(result.calls.includes('documents-self'));
            assert.equal(await page.$('.ui02-quick-actions [onclick*="employees"]'), null);
        }
        if (role === 'ADMIN') {
            assert.ok(await page.$('#dashboardKpiOverview'));
            assert.equal(await view('.document-expiry-summary--expired strong'), '4');
            assert.equal(await view('.document-expiry-summary--expiring strong'), '16');
            assert.equal(await page.$eval('.dashboard-document-list', el => el.open), false);
        }
        await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))));
        if (process.env.DASH_SCREENSHOTS) {
            fs.mkdirSync(path.join(root, 'outputs'), { recursive: true });
            await page.screenshot({ path: path.join(root, 'outputs', `dashboard-${lang}-${theme}-${width}.png`) });
        }
        if (role === 'EMPLOYEE') {
            const clearance = await page.evaluate(() => {
                const nav = document.querySelector('.sidebar').getBoundingClientRect();
                const bottom = document.getElementById('attendanceClockButton').getBoundingClientRect().bottom;
                return (innerWidth < 500 ? nav.top : innerHeight) - bottom;
            });
            assert.ok(clearance >= 0, 'Attendance button must clear the bottom navigation');
        }
        if (role === 'ADMIN') {
            await page.click('.dashboard-document-list summary');
            assert.ok(await page.$eval('.document-expiry-name-table-wrap', el => el.scrollHeight > el.clientHeight));
        }
        await page.click('[aria-controls="focus-soon"]');
        assert.equal(await page.$eval('#focus-soon', el => el.hidden), false);
        assert.equal(await page.$eval('#focus-attention', el => el.hidden), true);
        await page.click('.ui02-command-card--teal button');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'dashboardAnnouncements');
        await page.evaluate(async () => {
            requestRequiredAttendanceLocation = async () => ({label:'24.7,46.6'});
            db.clockOut = async () => ({success:true, data:{...currentTodayAttendance, clock_out_time:new Date().toISOString()}});
            handleClockOutPrompt('punch');
            await executeClockOut('OFFICE');
        });
        assert.equal(await view('.ui02-command-card--attendance strong'), lang === 'ar' ? 'تم الانصراف' : 'Clocked out');
        assert.equal(await page.$eval('#attendanceClockButton', el => el.disabled), false);
        assert.equal(await page.$eval('#attendanceClockButton', el => el.getAttribute('onclick')), 'handleClockIn()');
    }
    console.log('PASS', role, lang, width, mode);
}

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(6000);
        const errors = [];
        page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
        await loadShell(page);
        for (const args of [
            ['EMPLOYEE', 'en', 'light', 1280, 'normal'], ['EMPLOYEE', 'ar', 'dark', 390, 'normal'],
            ['ADMIN', 'en', 'dark', 1440, 'normal'], ['MANAGER', 'ar', 'light', 768, 'normal'],
            ['MANAGER', 'en', 'light', 320, 'restricted'], ['EMPLOYEE', 'en', 'light', 390, 'offline']
        ]) await scenario(page, ...args);
        assert.equal(await page.evaluate(() => employeesRadarTimer), null);
        assert.deepEqual(errors, []);
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
