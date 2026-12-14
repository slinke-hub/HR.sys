const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    const errors = [];
    try {
        const page = await browser.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await loadShell(page);
        await page.evaluate(() => {
            window.signOutCalls = 0;
            window.actor = { id: 'a' };
            window.profileA = { id: 'a', role: 'EMPLOYEE', full_name: 'Fixture A', is_active: true };
            window.submit = () => handleLoginSubmit({ preventDefault() {}, target: document.querySelector('#email').form });
            db.login = async () => {
                sessionChanged('SIGNED_IN', { user: actor });
                return { user: actor };
            };
            db.logout = async () => { signOutCalls++; sessionChanged('SIGNED_OUT', null); };
            db.updateLastLogin = db.resetLoginLockout = async () => {};
            window.startNotificationsRealtime = async () => {};
            window.deferProfile = () => {
                db.getCurrentUserProfile = () => new Promise(resolve => {
                    window.finishProfile = () => resolve({ profile: profileA });
                });
            };
        });
        async function checkLogin() {
            await page.waitForSelector('body.login-screen #email');
            assert.deepEqual(await page.evaluate(() => [
                currentUser, currentUserRole, currentUserProfile, currentView,
                getComputedStyle(document.querySelector('.topbar')).display,
                getComputedStyle(document.querySelector('.sidebar')).display,
                document.getElementById('topbarAvatar').hasAttribute('src'),
                document.getElementById('topbarName').textContent.includes('Fixture A'),
                window.appUserPermissions.length, window.companyEmployeeNameDirectory.length,
                window.businessFinancialAccess.allowed
            ]), [null, null, null, 'login', 'none', 'none', false, false, 0, 0, false]);
        }

        for (const width of [1440, 390]) {
            await page.setViewport({ width, height: 900 });
            assert.deepEqual(await page.$$eval('.topbar, .sidebar', controls =>
                controls.map(control => getComputedStyle(control).display)), ['none', 'none']);
        }
        for (const restore of [false, true]) {
            await page.evaluate(restore => {
                delete window.finishProfile;
                deferProfile();
                db.getSession = async () => ({ data: { session: { user: actor } } });
                window.pending = restore ? initApp() : submit();
            }, restore);
            await page.waitForFunction(() => Boolean(window.finishProfile));
            await page.evaluate(async restore => {
                if (restore) sessionChanged('SIGNED_IN', { user: { id: 'b' } });
                else sessionChanged('SIGNED_OUT', null);
                finishProfile();
                await pending;
            }, restore);
            await checkLogin();
        }
        assert.equal(await page.evaluate(() => signOutCalls), 0);

        for (const change of [{ id: 'wrong' }, { is_active: false }]) {
            await page.evaluate(async change => {
                db.getCurrentUserProfile = async () => ({ profile: { ...profileA, ...change } });
                await submit();
            }, change);
            await checkLogin();
        }
        assert.equal(await page.evaluate(() => signOutCalls), 2);

        await page.evaluate(async () => {
            const render = window.renderView;
            window.renderView = view => view === 'login' ? render(view) : undefined;
            db.getCurrentUserProfile = async () => ({ profile: profileA });
            await submit();
            sessionChanged('TOKEN_REFRESHED', { user: actor });
        });
        assert.equal(await page.evaluate(() => currentUserProfile?.id), 'a');
        assert.equal(await page.evaluate(() => {
            previewRole('MANAGER');
            return currentUserRole;
        }), 'EMPLOYEE');
        await page.evaluate(async () => {
            currentUserRole = 'ADMIN';
            previewRole('EMPLOYEE');
            window.oldPreviewButton = document.querySelector('#revertRoleBtn');
            document.querySelector('#adminPasswordResetUserId').value = 'private';
            document.querySelector('#adminPasswordResetUserName').textContent = 'Private';
            document.querySelector('#adminNewPassword').type = 'text';
            document.querySelector('#adminNewPassword').value = 'synthetic';
            document.querySelector('#addUserModal').classList.add('show');
            document.querySelector('#newEmployeeId').value = 'private';
            window.companyEmployeeNameDirectory = [profileA];
            db.canViewBusinessFinancials = () => new Promise(done => { window.allow = done; });
            db.fetchUserPermissions = () => new Promise(done => { window.grant = done; });
            const financial = ensureBusinessFinancialAccess(true);
            const permissions = loadUserPermissions(actor.id);
            sessionChanged('SIGNED_IN', { user: { id: 'b' } });
            allow(true);
            grant(['payroll']);
            await Promise.all([financial, permissions]);
        });
        await checkLogin();
        assert.deepEqual(await page.evaluate(() => {
            oldPreviewButton.click();
            return [oldPreviewButton.isConnected, currentUserRole, window.originalUserRole,
                document.querySelector('#adminPasswordResetUserId').value,
                document.querySelector('#adminPasswordResetUserName').textContent,
                document.querySelector('#adminNewPassword').value,
                document.querySelector('#adminNewPassword').type];
        }), [false, null, null, '', '', '', 'password']);
        assert.deepEqual(await page.evaluate(() => [
            document.querySelector('#addUserModal').classList.contains('show'),
            document.querySelector('#newEmployeeId').value, signOutCalls
        ]), [false, '', 2]);
        await page.evaluate(() => {
            currentUser = actor;
            currentUserProfile = profileA;
            db.logout = () => new Promise(resolve => { window.finishLogout = resolve; });
            window.pending = handleLogout();
        });
        await checkLogin();
        await page.evaluate(async () => { finishLogout(); await pending; });
        assert.deepEqual(errors, []);
        console.log('PASS session restoration, delayed replies, account changes, inactive profiles and logout');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
