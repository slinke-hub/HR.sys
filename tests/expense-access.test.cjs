const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({headless: true});
    try {
        const page = await browser.newPage();
        await loadShell(page);
        const results = await page.evaluate(async () => {
            window.ExpensesV2 = {reset() {}};
            let allowed = false;
            window.supabaseClient = {rpc: async name => {
                if (name !== 'can_open_expenses') throw Error('Unknown RPC');
                return {data:allowed};
            }};
            const results = [];
            for (const role of ['ADMIN','EMPLOYEE']) {
                currentUser = {id:role};
                currentUserRole = role;
                currentUserProfile = {id:role,role,emp_index:4};
                for (allowed of [false,true]) {
                    db.fetchUserPermissions = async () => allowed ? [] : ['expenses_beta','expenses'];
                    await loadUserPermissions(role);
                    await updateSidebarVisibility();
                    const nav = document.querySelector('.sidebar-nav [data-view="expenses_beta"]');
                    results.push([nav.style.display === 'flex',hasExplicitPageGrant('expenses'),await canCurrentUserAccessView('expenses_beta')]);
                }
            }
            window.supabaseClient.rpc = async () => ({data:true,error:{message:'offline'}});
            results.push(await canCurrentUserAccessView('expenses'));
            let finish;
            window.supabaseClient.rpc = () => new Promise(done => {finish=done;});
            const request = loadExpenseAccess(currentUser.id);
            clearSessionViewState();
            finish({data:true});
            await request;
            results.push(hasExplicitPageGrant('expenses_beta'));
            return results;
        });
        const denied = [false,false,false], granted = [true,true,true];
        assert.deepEqual(results,[denied,granted,denied,granted,false,false]);
        console.log('PASS: self-only Expenses navigation, aliases, denied grants and session isolation');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
