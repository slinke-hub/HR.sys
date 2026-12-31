const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await loadShell(page, process.env.CRM_BUILD_DIR);
        for (const [lang, width] of [['en', 1280], ['ar', 768], ['ar', 360], ['en', 320]]) {
            await page.setViewport({ width, height: 800 });
            await page.evaluate(async language => {
                currentUser = { id:'viewer' };
                currentUserRole = 'EMPLOYEE';
                currentUserProfile = { ...currentUser, role:'EMPLOYEE', is_active:true };
                currentLang = window.currentLang = language;
                currentView = 'crm';
                document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
                document.body.classList.remove('login-screen');
                window.appUserPermissions = ['crm'];
                window.appUserDisabledFeatures = [];
                window.ensureBusinessFinancialAccess = async () => false;
                window.canCurrentUserUseCRM = async () => true;
                const deals = ['allowed', 'denied'].map(id => ({ id, title:'Demo deal ' + 'A'.repeat(65), stage:'DISCUSSION' }));
                const comments = Array.from({length:12}, (_,n) => ({
                    id:'seed-' + n, profiles:{full_name:'Demo'}, content:'History ' + n
                }));
                window.posts = [];
                db.fetchDeals = async () => deals;
                db.fetchUsers = async () => [];
                db.getDealCollaboration = async id => ({ can_comment:id==='allowed', comments:[...comments], watchers:[] });
                db.fetchDealWorkflow = async id => ({
                    attachments:[], activity:[], designFiles:[], collaboration:await db.getDealCollaboration(id)
                });
                db.addCrmDealComment = async (id, content, parent) => {
                    posts.push([id, content, parent]);
                    if (content === 'retry') return { success:false };
                    if (content === 'pending') await new Promise(resolve => {window.completePost = resolve;});
                    const data = {id:'posted-'+posts.length,content,parent_comment_id:parent,profiles:{full_name:'Demo'}};
                    comments.push(data);
                    return {success:true,data};
                };
                await openDealWorkflowModal('allowed');
            }, lang);
            const header = await page.$eval('#dealCommentJump',button => {
                const parent = button.closest('.modal-header');
                return [parent.scrollWidth <= parent.clientWidth + 1, button.textContent.trim()];
            });
            assert.equal(header[0], true);
            assert.match(header[1], lang === 'ar' ? /أضف/ : /Add a comment/);
            await page.click('#dealCommentJump');
            const state = await page.evaluate(() => {
                const el = document.getElementById('dealCommentInput');
                const form = el.form.getBoundingClientRect();
                const modal = el.closest('.modal-content').getBoundingClientRect();
                return [document.activeElement === el, form.left >= modal.left && form.right <= modal.right,
                    form.top >= modal.top && form.bottom <= modal.bottom, el.maxLength];
            });
            assert.deepEqual(state,[true,true,true,4000]);
            await page.evaluate(() => {
                const field = document.getElementById('dealCommentInput');
                field.value = '   ';
                field.form.requestSubmit();
                field.value = 'retry';
                field.form.requestSubmit();
            });
            assert.equal(await page.$eval('#dealCommentInput',field => field.value),'retry');
            await page.$eval('#dealCommentInput',field => {field.value = '  مرحباً <b>test</b>  ';});
            await page.click('#dealCommentSubmit');
            await page.waitForFunction(() => document.querySelectorAll('#dealCommentsList article').length===13,{timeout:3000});
            const last = '#dealCommentsList > article:last-child';
            assert.equal(await page.$eval(last+' > p',p => getComputedStyle(p).direction),'rtl');
            assert.equal(await page.$('#dealCommentsList b'),null);
            assert.equal(await page.$eval('#dealCommentInput',field => field.value),'');
            await page.$eval('#dealCommentInput',field => {field.value='draft';});
            await page.click(last+' summary');
            await page.type(last+' textarea','Reply');
            await page.click(last+' button');
            await page.waitForSelector(last+' article > p',{timeout:3000});
            assert.equal(await page.$eval(last+' article > p',p => getComputedStyle(p).direction),'ltr');
            assert.equal(await page.$eval('#dealCommentInput',field => field.value),'draft');
            const checks = await page.evaluate(async () => {
                const field = document.getElementById('dealCommentInput');
                field.value='pending';
                field.form.requestSubmit();
                field.form.requestSubmit();
                await openDealWorkflowModal('denied');
                completePost();
                await new Promise(resolve => requestAnimationFrame(resolve));
                field.value='denied';
                field.form.requestSubmit();
                const hidden = id => getComputedStyle(document.getElementById(id)).display==='none';
                const result = [posts,hidden('dealCommentJump'),hidden('dealCommentForm'),
                    document.querySelectorAll('#dealCommentsList article').length];
                closeDealWorkflowModal();
                return result;
            });
            assert.deepEqual(checks,[[['allowed','retry',null],['allowed','مرحباً <b>test</b>',null],
                ['allowed','Reply','posted-2'],['allowed','pending',null]],true,true,0]);
            assert.deepEqual(errors,[]);
            console.log('PASS workflow comments, replies, retry, access and switching',lang,width);
        }
    } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
