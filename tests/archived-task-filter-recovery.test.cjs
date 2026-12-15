const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { loadShell } = require('./web-shell-fixture.cjs');

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        for (const [lang, width] of [['en', 1360], ['ar', 370]]) {
            const page = await browser.newPage();
            page.setDefaultTimeout(6000);
            const errors = [];
            page.on('pageerror', e => errors.push(e.message));
            await page.setViewport({ width, height: 860 });
            await loadShell(page);
            await page.evaluate(async lang => {
                currentLang = window.currentLang = lang;
                currentView = 'archived_tasks';
                currentUser = { id: 'viewer' };
                document.body.classList.remove('login-screen');
                document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
                const node = document.createElement('section');
                node.id = 'fixture';
                document.querySelector('.login-screen-shell').replaceWith(node);
                const task = { id:'a', archived_at:'2026-12-08T08:00:00Z', title:'Prepare reports',
                    title_i18n:{ ar:'إعداد التقارير' }, assignee_id:'one', assignee_ids:['one','two'], created_by:'three', status:'completed' };
                const other = { ...task, id:'b', assignee_id:'two', assignee_ids:[], created_by:'one', status:'approved', title:'Meeting', title_i18n:{} };
                let removed = false;
                window.calls = [];
                window.showToast = () => {};
                db.fetchArchivePeople = async () => [
                    {id:'one',full_name:'Mona', display_name_ar:'منى'},
                    {id:'two',full_name:'Ahmad Ali',display_name_ar:'أحمد علي',emp_index:7},
                    {id:'three',full_name:'Sam Smith',display_name_ar:'سام',is_active:false}
                ];
                db.fetchArchivedTasks = async () => removed ? [other] : [task,other];
                db.fetchArchiveBin = async () => removed ? [{...task,task_id:'a',removal_id:'version',removed_at:task.archived_at}] : [];
                db.changeArchiveEntry = async (...args) => { calls.push(args); removed = args[2] === 'delete'; };
                window.renderView = async () => { node.innerHTML = await renderArchivedTasks(); };
                window.asRole = async role => {
                    currentUserRole = role;
                    currentUserProfile = { role, is_active:true };
                    await renderView();
                };
                await asRole('MANAGER');
            }, lang);
            assert.equal(await page.$('#archiveBin, .archive-delete, .archive-pick, #archiveSelectAll'), null);
            await page.evaluate(() => asRole('ADMIN'));
            const field = async (key,value) => page.$eval('#archivedTask'+key,(el,v)=>{
                el.value=v;
                el.dispatchEvent(new Event(el.type==='search'?'input':'change'));
                return document.getElementById('archivedTaskVisibleCount').textContent;
            },value);
            assert.equal(await field('Employee','SAM'), '1');
            assert.equal(await field('Employee','احمد'), '2');
            assert.equal(await field('Employee','MQ-07'), '2');
            assert.equal(await field('Search','reports'), '1');
            assert.equal(await field('Status','approved'), '0');
            assert.equal(await field('Status','completed'), '1');
            assert.equal(await field('Date','2026-12-09'), '0');
            assert.equal(await field('Date','2026-12-08'), '1');
            assert.ok(await page.$eval('.archived-task-filters', el=>el.scrollWidth<=el.clientWidth+1));
            const remove = '.archived-task-row:not([hidden]) .archive-delete';
            await page.click(remove);
            await page.waitForSelector('#confirmModal.show');
            await page.evaluate(() => closeConfirmModal());
            assert.equal(await page.evaluate(() => calls.length),0);
            await page.click(remove);
            await page.click('#confirmModal.show #confirmModalBtn');
            await page.waitForFunction(()=>calls.length===1 && document.querySelector('#archivedTaskVisibleCount').textContent==='0');
            assert.equal(await page.$eval('#archivedTaskEmployee',el=>el.value),'MQ-07');
            assert.equal(await page.evaluate(()=>!!taskCache.a),false);
            await page.click('#archiveBin summary');
            await page.waitForSelector('#archiveBin button',{visible:true});
            await page.click('#archiveBin button');
            await page.click('#confirmModal.show #confirmModalBtn');
            await page.waitForFunction(()=>calls.length===2 && document.querySelector('#archivedTaskVisibleCount').textContent==='1');
            assert.deepEqual(await page.evaluate(()=>calls),[
                ['a','2026-12-08T08:00:00Z','delete',null],['a','2026-12-08T08:00:00Z','restore','version']
            ]);
            await page.evaluate(async () => {
                const current = await db.fetchArchivedTasks();
                current.push({ ...current[0], id:'c', title:'Another task', title_i18n:{} });
                window.batches = [];
                db.fetchArchivedTasks = async () => current.filter(t=>!batches.flat().some(b=>b.task_id===t.id));
                db.deleteArchivedTasks = async items => { batches.push(items); return items.length; };
                await renderView();
            });
            const selected = () => page.$$eval('.archive-pick:checked', boxes => boxes.map(box => box.value));
            const bulk = '#archiveDeleteSelected';
            assert.equal(await page.$eval(bulk, el=>el.disabled),true);
            assert.ok(await page.$eval('.archive-bulk', el=>el.scrollWidth<=el.clientWidth+1));
            await page.click('.archive-pick[value=a]');
            assert.equal(await page.$eval('#archiveSelectAll',el=>el.indeterminate),true);
            await page.click('#archiveClear');
            assert.deepEqual(await selected(),[]);
            await page.click('#archiveSelectAll');
            assert.deepEqual(await selected(),['a','b','c']);
            await field('Status','completed');
            assert.deepEqual(await selected(),['a','c']);
            await page.click(bulk);
            assert.match(await page.$eval('#confirmModalTitle',el=>el.innerText),/2/);
            await page.evaluate(()=>closeConfirmModal());
            assert.equal(await page.evaluate(()=>batches.length),0);
            await page.click(bulk);
            await page.evaluate(()=>{
                document.querySelector('.archive-pick[value=c]').closest('tr').classList.add('page-filter-excluded');
                syncArchiveSelection();
            });
            await page.click('#confirmModal.show #confirmModalBtn');
            assert.equal(await page.evaluate(()=>batches.length),0);
            assert.deepEqual(await selected(),['a']);
            await page.evaluate(()=>{
                document.querySelector('.archive-pick[value=c]').closest('tr').classList.remove('page-filter-excluded');
                syncArchiveSelection();
            });
            await page.click('#archiveSelectAll');
            assert.deepEqual(await selected(),['a','c']);
            await page.click(bulk);
            await page.click('#confirmModal.show #confirmModalBtn');
            await page.waitForFunction(()=>batches.length===1 && document.querySelector('#archivedTaskVisibleCount').textContent==='0');
            assert.deepEqual(await page.evaluate(()=>batches),[[
                { task_id:'a',archived_at:'2026-12-08T08:00:00Z' },
                { task_id:'c',archived_at:'2026-12-08T08:00:00Z' }
            ]]);
            assert.equal(await field('Status',''), '1');
            assert.equal(await page.$eval('.archive-pick',el=>el.value),'b');
            assert.deepEqual(errors,[]);
            await page.close();
            console.log('PASS archive filters and recovery',lang,width);
        }
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
