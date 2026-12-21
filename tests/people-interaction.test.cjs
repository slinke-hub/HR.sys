const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const { root, loadShell } = require('./web-shell-fixture.cjs');

async function scenario(page, role, lang, width, title, preview = true) {
    await page.setViewport({ width, height: width < 500 ? 850 : 960 });
    return page.evaluate(async (role, lang, title, preview) => {
        const ar = lang === 'ar';
        document.getElementById('toast-container')?.replaceChildren();
        currentUser = { id: 'self', email: 'dana@example.test' };
        currentUserRole = role;
        currentLang = window.currentLang = lang;
        const html = document.documentElement;
        html.lang = lang;
        html.dir = ar ? 'rtl' : 'ltr';
        html.dataset.theme = ar ? 'dark' : 'light';
        if (innerWidth < 500) html.dataset.platform = 'android';
        else delete html.dataset.platform;
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display = 'flex';
        document.querySelector('.sidebar').style.display = '';
        const records = [
            { id: 'self', emp_index: 1, full_name: 'Dana Ali', display_name_ar: 'دانا علي', role, department_id: 'ops', job_title: title || 'Operations lead' },
            { id: 'direct', emp_index: 2, full_name: 'Amal Said', display_name_ar: 'أمل سعيد', manager_id: 'self', role: 'EMPLOYEE', department_id: 'design', job_title: 'Product designer', job_title_ar: 'مصممة منتجات' },
            { id: 'peer', emp_index: 3, full_name: 'Yusuf Omar', display_name_ar: 'يوسف عمر', role: 'MANAGER', department_id: 'design', job_title: 'Design manager' },
            { id: 'vacant', emp_index: 4, full_name: 'Reem <Saleh>', display_name_ar: 'ريم صالح', role: null },
            { id: 'inactive', emp_index: 5, full_name: 'Leaver', is_active: false }
        ];
        for (const row of records) {
            row.full_name_en = row.full_name;
            row.job_title_en = row.job_title;
            if (ar && title === 'HR MANAGER' && row.id === 'self') row.job_title = 'مدير الموارد البشرية';
            if (ar && row.job_title_ar) row.job_title = row.job_title_ar;
        }
        const profile = { ...records[0], iqama_number: '0000000000', phone_number: '0500000000' };
        currentUserProfile = profile;
        updateTranslations();
        updateTopbarProfile(profile);
        window.appUserPermissions = ['dashboard', 'employees', 'profile', ...(preview ? ['contract_preview'] : [])];
        window.appUserDisabledFeatures = [];
        await updateSidebarVisibility();
        window.calls = { reads: [], contacts: [], files: [], emails: [] };
        Object.assign(db, {
            getUserLoginEmail: async id => {
                calls.emails.push(id);
                return id === 'vacant' ? {success:false} : {success:true, data:id+'.very.long.address.for.testing.mobile.layouts@example.test'};
            },
            fetchDepartments: async () => [{id:'ops', name:'Operations', name_ar:'العمليات'}, {id:'design', name:'Design', name_ar:'التصميم'}],
            fetchEmployeeDirectory: async (id, scope) => { calls.scope = scope; return records; },
            fetchContractPrintRequests: async filters => filters.managerId && role === 'SUPERVISOR'
                ? [{ id: 'allowed', employee_id: 'direct' }, { id: 'outside', employee_id: 'peer' }] : [],
            fetchContracts: async () => [{ id: 'own', job_title: 'Operations lead', status: 'Active', start_date: '2026-01-01' }],
            getUserProfile: async id => { calls.reads.push(id); return profile; },
            getMyNotificationSoundPreference: async () => ({enabled:true}),
            getMyEmailNotificationPreference: async () => ({enabled:false}),
            updateUserProfileDetails: async (...args) => {
                calls.saved = args;
                profile.display_name = args[1];
                return {success: true, data: profile};
            },
            fetchDirectoryExportContacts: async ids => {
                calls.contacts.push(ids);
                return ids.map(id => ({id, iqama_number:'private', phone_number:'mobile'}));
            }
        });
        window.XLSX = { utils: { json_to_sheet: rows => rows, book_new: () => ({}),
            book_append_sheet: (book, sheet) => { book.rows = [...sheet]; } },
            writeFile: book => calls.files.push(book.rows) };
        await renderView('employees');
        if (!document.querySelector('#employeeDirectoryTable')) throw Error(document.querySelector('#viewContainer').innerText.slice(0,400));
        return [calls.scope, window.currentAdminUsers.map(row => row.id)];
    }, role, lang, title, preview);
}

async function checkLayout(page, selector, name) {
    await page.waitForSelector(selector, { visible: true });
    await page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1).forEach(a => a.finish()));
    if (process.env.PEOPLE_SCREENSHOTS) {
        fs.mkdirSync(path.join(root, 'outputs'), {recursive:true});
        await page.screenshot({path: path.join(root, 'outputs', 'people-' + name + '.png')});
    }
    const overflowing = await page.$eval(selector, root => [root, ...root.querySelectorAll('input:not([type=file]), select, button, td, table, .card')]
        .filter(el => el.getClientRects().length && (el.getBoundingClientRect().right > innerWidth + 1 ||
            el.getBoundingClientRect().left < -1 || (!el.matches('input,select') && el.scrollWidth > el.clientWidth + 2)))
        .map(el => [el.id || el.className, el.scrollWidth, el.clientWidth]));
    assert.deepEqual(overflowing, [], name + ' overflow ' + JSON.stringify(overflowing));
}

(async () => {
    const browser = await puppeteer.launch({headless:true});
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.setDefaultTimeout(6000);
        await loadShell(page);
        const rows = () => page.$$eval('#employeeDirectoryTable tbody tr:not([hidden])', items => items.map(row => row.dataset.userRow));
        const all = ['company', ['self','direct','peer','vacant']];
        const team = ['team', ['self','direct']];
        assert.deepEqual(await scenario(page,'ADMIN','en',1366), all);
        await checkLayout(page, '.people-directory', 'directory-en');
        assert.equal(await page.evaluate(() => calls.contacts.length + calls.reads.length), 0);
        await page.click('[data-user-row="vacant"] .primary');
        await checkLayout(page, '.people-preview', 'preview');
        assert.match(await page.$eval('.people-preview', d => d.innerText), /Not assigned/);
        assert.equal(await page.$eval('.employee-details-email bdi', e=>e.textContent),'Unavailable');
        assert.deepEqual(await page.evaluate(()=>calls.emails),['vacant']);
        assert.equal(await page.$('saleh'), null);
        await page.keyboard.press('Escape');
        await page.waitForSelector('dialog.people-preview', {hidden:true});
        await page.evaluate(async () => {
            currentView = 'users';
            await showEmployeeDetailsCard('direct');
        });
        assert.equal(await page.$eval('.employee-details-email bdi', e=>e.textContent),
            'direct.very.long.address.for.testing.mobile.layouts@example.test');
        assert.equal(await page.evaluate(()=>currentAdminUsers.some(u=>u.email)),false);
        await page.evaluate(async () => {
            closeEmployeeDetailsCard();
            const lookup = db.getUserLoginEmail;
            db.getUserLoginEmail = () => new Promise(resolve=>{ window.finishEmail = resolve; });
            const pending = showEmployeeDetailsCard('peer');
            await Promise.resolve();
            closeEmployeeDetailsCard();
            await showEmployeeDetailsCard('self');
            finishEmail({success:true,data:'stale@example.test'});
            await pending;
            db.getUserLoginEmail = lookup;
            currentView = 'employees';
        });
        assert.equal(await page.$eval('.employee-details-email bdi', e=>e.textContent),'dana@example.test');
        await page.evaluate(()=>closeEmployeeDetailsCard());
        await page.select('#employeeOrder','name');
        assert.deepEqual(await rows(), ['direct','self','vacant','peer']);
        await page.select('#employeeDepartment','Design');
        await page.select('#employeeRole','EMPLOYEE');
        assert.deepEqual(await rows(), ['direct']);
        await page.click('#directoryExport');
        await page.waitForFunction(() => calls.files.length);
        const { contacts, files } = await page.evaluate(() => calls);
        assert.deepEqual(contacts, [['direct']]);
        assert.equal(files[0].length, 1);
        assert.equal(files[0][0]['Assigned Manager'], 'Dana Ali');
        assert.equal(files[0][0]['Phone Number'], 'mobile');
        assert.equal(files[0][0].Email,'');
        await page.type('#employeeSearchInput','no-match');
        assert.deepEqual(await rows(), []);
        assert.ok(await page.$eval('#directoryExport', b => b.disabled));
        await page.click('#directoryReset');
        assert.deepEqual(await rows(), all[1]);
        await page.type('#employeeSearchInput','أمل');
        assert.deepEqual(await rows(), ['direct']);
        assert.deepEqual(await scenario(page,'ADMIN','ar',390), all);
        await checkLayout(page, '.people-directory', 'directory-ar');
        await page.type('#employeeSearchInput','MQ ٠٢');
        assert.deepEqual(await rows(), ['direct']);
        await page.click('[data-user-row="direct"] .primary');
        await checkLayout(page,'.people-preview','preview-ar');
        assert.equal(await page.$eval('.employee-details-email span', e=>e.textContent),'البريد الإلكتروني');
        assert.ok(await page.$eval('.employee-details-email bdi', e=>e.dir==='ltr' &&
            e.textContent.startsWith('direct.') && e.parentElement.scrollWidth<=e.parentElement.clientWidth+1));
        await page.click('.employee-details-close');
        assert.deepEqual(await scenario(page,'MANAGER','ar',768), team);
        await checkLayout(page,'.people-directory','team-ar');
        assert.equal(await page.$('#directoryExport, .people-action.compact'), null);
        assert.equal((await page.$$('[data-user-row="direct"] button')).length, 2);
        await page.evaluate(async () => { await showEmployeeDetailsCard('peer'); await downloadUserDirectoryExcel(); });
        assert.equal(await page.$('dialog[open]'), null);
        await page.evaluate(()=>showEmployeeDetailsCard('direct'));
        assert.ok(await page.$('dialog.people-preview[open]'));
        assert.equal(await page.$('.employee-details-email'),null);
        assert.deepEqual(await page.evaluate(()=>calls.emails),[]);
        await page.evaluate(()=>closeEmployeeDetailsCard());
        assert.deepEqual(await page.evaluate(() => calls.contacts), []);
        assert.deepEqual(await scenario(page,'SUPERVISOR','en',320,'Lead',false), team);
        assert.deepEqual(await page.$$eval('.contract-print-request-row', rows => rows.map(row => row.dataset.request)), ['allowed']);
        assert.equal((await page.$$('[data-user-row="direct"] button')).length, 1);
        await checkLayout(page,'.people-directory','team-small');
        assert.deepEqual(await scenario(page,'MANAGER','ar',1100,'HR MANAGER'), all);
        assert.ok(await page.$('.people-action.danger'));
        assert.equal(await page.$('#directoryExport'), null);
        await checkLayout(page,'.people-directory','hr');
        await page.evaluate(async () => {
            calls.scopes = [];
            db.fetchEmployeeDirectory = async (id, scope) => {
                calls.scopes.push(scope);
                return [{ id, role:'MANAGER', job_title:'Operations lead' }];
            };
            await renderView('employees');
        });
        assert.deepEqual(await page.evaluate(() => calls.scopes), ['self']);
        assert.ok(await page.$('.people-empty button'));
        for (const [lang,width] of [['en',1366],['ar',390]]) {
            assert.deepEqual(await scenario(page,'EMPLOYEE',lang,width), ['self',['self']]);
            await page.click('[data-user-row="self"] .primary');
            await page.waitForSelector('.people-preview[open]');
            assert.equal(await page.$eval('.employee-details-email bdi', e=>e.textContent),'dana@example.test');
            assert.deepEqual(await page.evaluate(()=>calls.emails),[]);
            assert.doesNotMatch(await page.$eval('.people-preview', d => d.innerText), /0000000000|0500000000/);
            assert.deepEqual(await page.evaluate(() => calls.reads), []);
            await page.click('.people-preview .btn');
            await checkLayout(page,'.people-account','profile-' + lang);
            assert.equal(await page.$eval('#profileCompanyEmployeeId', el => el.readOnly && el.value), 'MQ-01');
            assert.match(await page.$eval('.profile-photo-summary img', img => img.src), /^data:image\/svg/);
            assert.equal(await page.evaluate(() => !!viewHTMLCache.profile || !!viewHTMLCache.employees), false);
            await page.$eval('#profileDisplayName', el => { el.value = 'Dani'; el.form.requestSubmit(); });
            await page.waitForFunction(() => document.querySelector('.profile-photo-summary h2')?.textContent === 'Dani');
            assert.deepEqual(await page.evaluate(() => calls.saved), ['self','Dani','0000000000','0500000000']);
            assert.equal(await page.$eval('#topbarName', el => el.textContent), 'Dani');
            await page.evaluate(() => renderView('employees'));
            await page.click('.people-actions button:nth-child(2)');
            await page.waitForFunction(() => document.activeElement.matches('.profile-contract-card'));
        }
        await page.evaluate(async () => {
            db.getUserProfile = async () => ({profileUnavailable:true});
            await renderView('profile');
        });
        assert.ok(await page.$('.people-empty button'));
        assert.equal(await page.$('#profileDisplayName'), null);
        await page.evaluate(async () => {
            db.fetchEmployeeDirectory = async () => null;
            await renderView('employees');
        });
        assert.ok(await page.$('.people-empty button'));
        assert.deepEqual(await page.evaluate(() => window.currentAdminUsers), []);
        assert.deepEqual(errors, []);
        console.log('Directory, profile, role scope, export, responsive layout and RTL checks passed.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
