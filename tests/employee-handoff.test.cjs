const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        for (const [lang, width] of [['en', 1280], ['ar', 360]]) {
            const page = await browser.newPage();
            page.setDefaultTimeout(5500);
            await page.setViewport({ width, height: 800 });
            await loadShell(page);
            await page.evaluate(async lang => {
                currentLang = lang;
                currentUser = { id: 'admin' };
                currentUserProfile = { id: 'admin', role: 'ADMIN' };
                currentUserRole = 'ADMIN';
                currentView = 'users';
                window.calls = [];
                window.showToast = () => {};
                window.renderView = async () => {};
                window.sample = { name: '<img src=x>', ar: 'موظف', number: 9, tasks: 2, deals: 1, snapshot: 'first',
                    candidates: [{ id: 'sales', name: 'Sales', crm: true }, { id: 'staff', name: 'Staff', crm: false }] };
                db.employeeHandoff = async (...args) => {
                    calls.push(args);
                    if (!args[1]) return { ...sample };
                    if (args[1] === 'first') {
                        sample.snapshot = 'new';
                        throw { code: 'P1001' };
                    }
                    return { deactivated: true };
                };
                await toggleUserLock('departing', true);
            }, lang);
            const submit = '#employeeHandoff [type=submit]';
            const check = () => page.$eval(submit, b => b.disabled);
            assert.equal(await check(), true);
            assert.deepEqual(await page.$eval('#employeeHandoff', d => [
                d.dir, d.scrollWidth <= d.clientWidth + 1, d.querySelectorAll('img').length,
                d.querySelectorAll('[name=deals] option').length, d.querySelectorAll('[name=tasks] option').length
            ]), [lang === 'ar' ? 'rtl' : 'ltr', true, 0, 2, 3]);
            async function choose() {
                await page.select('#employeeHandoff [name=tasks]', 'staff');
                assert.equal(await check(), true);
                await page.select('#employeeHandoff [name=deals]', 'sales');
                assert.equal(await check(), false);
                await page.click(submit);
            }
            await choose();
            await page.waitForFunction(() => calls.length === 3);
            assert.equal(await check(), true);
            await choose();
            await page.waitForSelector('#employeeHandoff', { hidden: true });
            assert.deepEqual(await page.evaluate(() => calls.at(-1)), ['departing', 'new', 'staff', 'sales']);
            await page.evaluate(async () => {
                sample.tasks = sample.deals = 0;
                await toggleUserLock('empty', true);
            });
            assert.equal(await check(), false);
            await page.click('#employeeHandoff [type=button]');
            await page.waitForSelector('#employeeHandoff', { hidden: true });
            assert.deepEqual(await page.evaluate(() => calls.at(-1)), ['empty']);
            await page.evaluate(async () => {
                db.employeeHandoff = async () => { throw Error('Unavailable'); };
                await toggleUserLock('error', true);
            });
            assert.equal(await check(), true);
            await page.evaluate(() => clearSessionViewState());
            await page.waitForSelector('#employeeHandoff', { hidden: true });
            await page.close();
        }
        console.log('Employee handoff passed in English and Arabic');
    } finally {
        await browser.close();
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
