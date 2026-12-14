const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');

// Serve the real shell entirely in memory. No external scripts, sessions or HR records.
const root = path.resolve(__dirname, '..');
const origin = 'http://navigation.test';
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
const database = `const db = {
    getSession: async () => ({ data: { session: null } }),
    onAuthStateChange: callback => { window.sessionChanged = callback; },
    fetchSystemTranslations: async () => [],
    fetchUserPermissions: async () => ['dashboard', 'requests', 'documents', 'time', 'projects'],
    fetchAllRolePermissions: async () => [{role:'EMPLOYEE', allowed_pages:['tasks']}],
    fetchDocuments: async () => [],
    fetchEmployeeDocuments: async () => []
};`;

async function loadShell(page) {
    await page.setRequestInterception(true);
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.origin !== origin) return request.abort();
        const file = url.pathname === '/' ? '/index.html' : url.pathname;
        const contentType = contentTypes[path.extname(file)];
        if (!contentType) return request.abort();
        if (file === '/js/db.js') return request.respond({ contentType, body: database });
        if (file === '/runtime-config.js') return request.respond({ contentType, body: '' });
        if (!/^\/(index\.html$|js\/|css\/|images\/)/.test(file)) return request.abort();
        const body = fs.readFileSync(path.join(root, file));
        return request.respond({ contentType: contentType + '; charset=utf-8', body });
    });
    await page.goto(origin);
    await page.waitForSelector('body.login-screen #email');
}

async function shortcut(page) {
    await page.keyboard.down('Control');
    await page.keyboard.press('k');
    await page.keyboard.up('Control');
}

async function run(page, lang, theme, width) {
    await page.setViewport({ width, height: width < 400 ? 740 : 860, hasTouch: width < 400 });
    await page.evaluate(async (lang, theme) => {
        currentUser = { id: 'test-employee' };
        currentUserRole = 'EMPLOYEE';
        currentView = 'dashboard';
        currentLang = window.currentLang = lang;
        document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
        document.documentElement.lang = lang;
        document.documentElement.dataset.theme = theme;
        if (innerWidth < 400) document.documentElement.dataset.platform = 'android';
        else delete document.documentElement.dataset.platform;
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display = 'flex';
        document.querySelector('.sidebar').style.display = '';
        updateTranslations();
        await loadUserPermissions(currentUser.id);
        await loadRolePermissions();
        await updateSidebarVisibility();
        // A stale visible link must still fail the permission check.
        document.querySelector('[data-view="payroll"]').style.display = 'flex';
        document.querySelector('[data-view="projects"]').hidden = true;
        document.getElementById('viewContainer').innerHTML =
            '<div id="alpha" class="card" style="display:grid">Alpha</div>' +
            '<div id="beta" class="card">Beta</div>' +
            '<div id="hidden" class="card" style="display:none">Alpha</div>';
    }, lang, theme);
    const visiblePages = () => page.$$eval('#navigationPages button', buttons =>
        buttons.filter(button => button.getClientRects().length).map(button => button.dataset.view));
    const active = () => page.evaluate(() => document.activeElement.id);
    await page.focus('#appNavigationToggle');
    await shortcut(page);
    await page.waitForSelector('#navigationSearch:focus');
    assert.deepEqual(await visiblePages(), ['dashboard', 'tasks', 'time', 'requests', 'documents']);
    assert.equal(await page.$('#navigationPages [data-view="payroll"]'), null);
    assert.equal(await page.$('#navigationPages [data-view="projects"]'), null);
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.target.matches('.app-navigation-drawer')).map(a => a.finished)));
    assert.ok(await page.$eval('.app-navigation-drawer', el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(await page.$eval('#navigationSearch', el => getComputedStyle(el).outlineStyle), 'none');
    const contrast = await page.$eval('[data-filter-page]', button => {
        const luminance = color => {
            const [r, g, b] = color.match(/\d+/g).map(n => n / 255)
                .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
            return .2126 * r + .7152 * g + .0722 * b;
        };
        const text = luminance(getComputedStyle(button).color);
        const surface = luminance(getComputedStyle(button.closest('aside')).backgroundColor);
        return (Math.max(text, surface) + .05) / (Math.min(text, surface) + .05);
    });
    assert.ok(contrast >= 4.5, 'Filter button must remain legible on the drawer');
    if (process.env.NAV_SCREENSHOTS) {
        fs.mkdirSync(path.join(root, 'outputs'), { recursive: true });
        const drawer = await page.$('.app-navigation-drawer');
        await drawer.screenshot({ path: path.join(root, 'outputs', `drawer-${lang}-${theme}.png`) });
    }
    await page.keyboard.sendCharacter('لا توجد نتائج');
    assert.deepEqual(await visiblePages(), []);
    assert.equal(await page.$eval('.navigation-search-status', el => el.textContent),
        lang === 'ar' ? 'لا توجد صفحات مطابقة' : 'No matching pages');
    await page.click('[data-clear-search]');
    assert.equal(await active(), 'navigationSearch');
    await page.keyboard.sendCharacter('ادَارَة المـهام');
    assert.deepEqual(await visiblePages(), ['tasks']);
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.view), 'tasks');
    await page.keyboard.press('ArrowUp');
    assert.equal(await active(), 'navigationSearch');
    await page.keyboard.press('Escape');
    assert.equal(await active(), 'appNavigationToggle');
    assert.equal(await page.$eval('.app-container', el => el.inert), false);

    await page.click('#appNavigationToggle');
    await page.waitForSelector('.is-open .navigation-drawer-close:focus');
    await page.keyboard.press('Tab');
    assert.equal(await active(), 'navigationSearch');
    await page.keyboard.type('alpha');
    await page.locator('[data-filter-page]').click();
    assert.equal(await active(), 'headerSearchInput');
    assert.equal(await page.$eval('#beta', el => el.getClientRects().length), 0);
    assert.equal(await page.$eval('#alpha', el => el.style.display), 'grid');
    assert.equal(await page.$eval('#hidden', el => el.style.display), 'none');
    assert.equal(await page.$eval('#headerSearchCount', el => el.textContent), lang === 'ar' ? '1 من 2' : '1 of 2');
    assert.ok(await page.$eval('#headerSearchModal', el => el.scrollWidth <= el.clientWidth + 1));
    await page.keyboard.type('z');
    assert.equal(await page.$$eval('.page-filter-excluded', els => els.length), 2);
    await page.keyboard.press('Backspace');
    assert.equal(await page.$$eval('.page-filter-excluded', els => els.length), 1);
    await page.keyboard.press('Escape');
    assert.equal(await page.$('.page-filter-excluded'), null);
    assert.equal(await page.$eval('#headerSearchInput', el => el.value), '');
    assert.ok(await page.$eval('#beta', el => el.getClientRects().length));
    await page.evaluate(() => toggleHeaderSearch(true, 'beta'));
    await page.click('#headerSearchModal button');
    assert.equal(await page.$('.page-filter-excluded'), null);
    assert.equal(await page.$eval('#alpha', el => el.style.display), 'grid');
    await shortcut(page);
    await page.waitForSelector('#navigationSearch:focus');
    await page.keyboard.type('DoCuMeNts');
    assert.deepEqual(await visiblePages(), ['documents']);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#viewContainer .document-upload-launcher');
    await page.waitForSelector('#appNavigationDrawerOverlay', { hidden: true });
    assert.equal(new URL(page.url()).searchParams.get('view'), 'documents');
    console.log('PASS', lang, theme, width);
}

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
        await loadShell(page);
        const untranslated = await page.evaluate(() => [...document.querySelectorAll('.sidebar-nav > [data-view]')]
            .filter(link => {
                const key = link.querySelector('span')?.dataset.i18n;
                return !i18n.en[key] || !i18n.ar[key];
            }).map(link => link.dataset.view));
        assert.deepEqual(untranslated, []);
        await shortcut(page);
        assert.equal(await page.$('#appNavigationDrawerOverlay'), null);
        for (const scenario of [['en', 'light', 1280], ['ar', 'dark', 390], ['en', 'dark', 320], ['ar', 'light', 1024]]) {
            await run(page, ...scenario);
        }
        await page.evaluate(async () => {
            const pending = openMobileNavigation();
            sessionChanged('SIGNED_OUT', null);
            await pending;
        });
        await page.waitForSelector('body.login-screen #email');
        assert.equal(await page.$('#appNavigationDrawerOverlay'), null);
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
