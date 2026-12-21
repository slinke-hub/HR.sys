const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const {root, loadShell} = require('./web-shell-fixture.cjs');

async function fixture(page, lang) {
    await page.evaluate(async lang => {
        clearSessionViewState();
        currentLang = window.currentLang = lang;
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
        document.documentElement.dataset.theme = lang === 'ar' ? 'dark' : 'light';
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display = 'flex';
        document.querySelector('.sidebar').style.display = '';
        updateTranslations();
        currentUser = {id:'viewer'};
        currentView = 'tasks';
        window.asRole = async (role, pages = ['tasks','archived_tasks']) => {
            currentUserRole = role;
            currentUserProfile = { id:'viewer', role, is_active:true };
            window.appUserPermissions = pages;
            await updateSidebarVisibility();
        };
        window.calls = [];
        window.downloads = [];
        const people = [{id:'one', full_name:'Dana Lee', display_name_ar:'دانا'},
            {id:'two', full_name:'Jo Allen', display_name_ar:'جمانة'}];
        const task = { id:'a', title:'Review project timeline', title_i18n:{ar:'مراجعة الجدول الزمني للمشروع'},
            status:'in_progress', priority:'high', created_at:'2026-06-30T21:00:00Z',
            due_date:'2026-07-01', completed_at:null, archived_at:null, created_by:'two', supervisor_id:'two',
            assignee_id:'one', assignee_ids:['one','two'] };
        window.records = [task,
            {...task, id:'b', title:'=2+2', title_i18n:{}, created_at:'2026-07-01T20:59:59.999Z', status:'completed',
                assignee_ids:['one'],
                completed_at:'2026-07-01T20:00:00Z', archived_at:'2026-07-03T00:00:00Z'},
            {...task, id:'c', title:'Outside interval', created_at:'2026-07-01T21:00:00Z', due_date:null},
        ];
        db.getCurrentUserProfile = async () => ({user:currentUser, profile:window.fresh || currentUserProfile});
        window.plans={};
        window.batches=[];
        window.supabaseClient = {async rpc(name,args) {
            if (name==='bulk_overdue_requests') {
                if (args.p_send) batches.push(args);
                if (window.rejectBatch && args.p_send) return {error:'Selection changed'};
                return {data:Object.fromEntries(args.p_items.filter(item=>item.id!==window.omitId)
                    .map(item=>[item.id,item.members]))};
            }
            if (name==='task_follow_up_state') return {data:Object.fromEntries(args.p_ids.map(id=>[id,plans[id]||{}]))};
            if (name==='save_task_follow_up') {
                window.followArgs=args;
                plans[args.p_task]={version:'changed',step:args.p_text,follow:args.p_date,requested:new Date().toISOString()};
                return {data:'changed'};
            }
            throw Error('Unexpected RPC');
        },from(table) {
            let rows = records;
            const q = {
                select(columns) { calls.push([table, columns]); return q; },
                eq() { return q; },
                maybeSingle: async () => ({data: {allowed_pages:appUserPermissions, disabled_features:window.blocks || []}}),
                in: async (_, ids) => ({data:people.filter(p=>ids.includes(p.id))}),
                gte(f, d) { rows = rows.filter(t => t[f] && Date.parse(t[f]) >= Date.parse(d)); return q; },
                lt(f, d) { rows = rows.filter(t => Date.parse(t[f]) < Date.parse(d)); return q; },
                is() { rows = rows.filter(t => !t.archived_at); return q; },
                not() { rows = rows.filter(t => !!t.archived_at); return q; },
                order() { return q; },
                async range(first,last) {
                    if (window.fail) return {error:'offline'};
                    if (window.pause) await new Promise(done=>{ window.release=done; });
                    return {data:rows.slice(first,Math.min(last+1, first+12)), count:rows.length};
                },
                data: []
            };
            return q;
        }};
        const inspect = (bytes,file) => {
            const copy = XLSX.read(bytes,{type:'array',cellNF:true});
            const [sheet,summary] = copy.SheetNames.map(n=>copy.Sheets[n]);
            downloads.push({file, values:XLSX.utils.sheet_to_json(sheet,{header:1,raw:false}),
                info:XLSX.utils.sheet_to_json(summary,{header:1}), first:sheet.A3, date:sheet.E2});
        };
        XLSX.writeFile = (book,file) => inspect(XLSX.write(book,{type:'array',bookType:'xlsx'}),file);
        if (window.TaskReportFiles) {
            const original = URL.createObjectURL.bind(URL);
            const blobs = new Map();
            URL.createObjectURL = blob => {
                const url=original(blob); blobs.set(url,blob); return url;
            };
            HTMLAnchorElement.prototype.click = async function() {
                const bytes = await blobs.get(this.href).arrayBuffer();
                if (this.download.endsWith('.pdf')) window.pdfHeader=new TextDecoder().decode(bytes.slice(0,8));
                else inspect(bytes,this.download);
            };
        }
        window.range = (start='2026-07-01', end=start) => {
            const form = document.querySelector('#taskReports form');
            form.elements.basis.value='created_at';
            form.elements.from.value = start;
            form.elements.to.value = end;
            form.dispatchEvent(new Event('input'));
            form.requestSubmit();
        };
        await asRole('EMPLOYEE');
    },lang);
}

(async () => {
    const browser = await puppeteer.launch({headless:true});
    try {
        for (const [lang,width,role] of [['en',1400,'MANAGER'],['ar',375,'SUPERVISOR']]) {
            const page = await browser.newPage();
            page.setDefaultTimeout(6500);
            const errors = [];
            page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
            await page.setViewport({width,height:900});
            await loadShell(page,process.env.REPORT_BUILD || root);
            await fixture(page,lang);
            assert.equal(await page.evaluate(async () => {
                appUserPermissions.push('task_reports');
                return (await canCurrentUserAccessView('task_reports')) || taskReports.allowed();
            }),false);
            await page.evaluate(async role => {
                await asRole(role,[]);
                if (taskReports.allowed()) throw Error('Task access required');
                await asRole(role,['tasks']);
                window.appUserDisabledFeatures=['reports'];
                if (taskReports.allowed()) throw Error('Disabled reports');
                window.appUserDisabledFeatures=[];
                await asRole(role);
                await openMobileNavigation(document.getElementById('appNavigationToggle'));
            },role);
            const nav = '#navigationPages [data-view="task_reports"]';
            await page.waitForSelector(nav,{visible:true});
            assert.equal(await page.$eval(nav + ' span', node=>node.textContent.trim()),lang==='ar'?'متابعة المهام':'Tasks Follow-Up');
            await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
            await page.click(nav);
            await page.waitForSelector('#taskReports form');
            assert.deepEqual(await page.evaluate(()=>{
                const f=document.querySelector('#trFields').closest('form').elements;
                return [f.basis.value,new Date(f.from.value).getUTCDay(),new Date(f.to.value).getUTCDay(),
                    taskFollowUp.span(f.from.value,f.to.value)];
            }),['due_date',0,6,6]);
            assert.deepEqual(await page.evaluate(()=>{
                const calc=(group,due,finished,day='2026-12-20')=>taskFollowUp.classify({
                    group,cells:['','','','','2026-12-16',due,finished],state:{}
                },day);
                const set=[calc('done','2026-12-16','2026-12-16'),calc('done','2026-12-16','2026-12-17'),
                    calc('overdue','2026-12-16'),calc('open','2026-12-26'),calc('canceled'),calc('done','2026-12-19')];
                const m=taskFollowUp.measures(set);
                return [m.rate,m.completion,m.counts.late,m.counts.unknown,set[2].idle,
                    calc('open',null,null,'2026-12-19').idle];
            }),[33,60,1,1,true,false]);
            await page.evaluate(()=>range());
            const ready = () => page.waitForSelector('#trExport:enabled');
            await ready();
            assert.equal(await page.evaluate(()=>document.querySelector('.sidebar-nav [data-view="task_reports"]').style.display),'flex');
            assert.equal(await page.evaluate(()=>document.querySelectorAll('#taskReports tbody tr:not(.tr-detail)').length),2);
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
            if (process.env.REPORT_BUILD) {
                await page.click('#trPdf');
                await page.waitForFunction(()=>window.pdfHeader==='%PDF-1.4');
                await ready();
                await page.evaluate(()=>{
                    const append = document.body.append.bind(document.body);
                    document.body.append = (...nodes)=>{
                        append(...nodes);
                        const frame=nodes.find(node=>node.tagName==='IFRAME');
                        if (frame) frame.contentWindow.print=()=>{
                            window.printedPages=frame.contentDocument.images.length;
                            frame.contentWindow.dispatchEvent(new Event('afterprint'));
                        };
                    };
                });
                await page.click('#trPrint');
                await page.waitForFunction(()=>window.printedPages>=2);
                await ready();
            }
            if (process.env.REPORT_CAPTURE) {
                await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
                await page.screenshot({path:'tmp/tasks-'+lang+'.png',fullPage:true});
            }
            await page.click('#trExport');
            await page.waitForFunction(()=>downloads.length===1);
            const book = await page.evaluate(()=>downloads[0]);
            assert.equal(book.values.length,3);
            assert.equal(book.values[1][1],lang==='ar'?'دانا، جمانة':'Dana Lee, Jo Allen');
            assert.equal(book.first.t,'s');
            assert.equal(book.first.f,undefined);
            assert.equal(book.date.t,'n');
            assert.equal(book.values[1][4],'2026-07-01');
            assert.equal(book.info[5][1],2);
            assert.match(book.file,/2026-07-01_2026-07-01.xlsx$/);
            assert.equal(await page.evaluate(()=>calls.some(([table,cols])=>table==='tasks' && /description|watcher|\*/.test(cols))),false);
            const employees = () => page.$$eval('#trEmployee option',opts=>opts.map(o=>o.text));
            const all = lang==='ar'?'جميع الموظفين':'All employees';
            const jo = lang==='ar'?'جمانة':'Jo Allen';
            const dana = lang==='ar'?'دانا':'Dana Lee';
            assert.deepEqual(await employees(),[all,...[dana,jo].sort((a,b)=>a.localeCompare(b,lang))]);
            // Jo is a secondary assignee on one task and only creator/supervisor on the other.
            await page.select('#trEmployee','two');
            assert.equal(await page.$eval('#taskReports .tr-all strong',e=>e.textContent),'1');
            assert.equal(await page.$eval('#taskReports .tr-done strong',e=>e.textContent),'0');
            await page.click('#taskReports [data-group=done]');
            assert.ok(await page.$('#trBulk[hidden]'));
            assert.ok(await page.$('#trExport:disabled'));
            await page.click('#taskReports [data-group=all]');
            await page.click('#trExport');
            await page.waitForFunction(()=>downloads.length===2);
            const byEmployee = await page.evaluate(()=>downloads.pop());
            assert.equal(byEmployee.values.length,2);
            assert.equal(byEmployee.info.at(-1)[1],jo);
            assert.equal(byEmployee.info[5][1],1);
            assert.equal(byEmployee.values[1][1],book.values[1][1]);
            await page.select('#taskReports select[name=basis]','completed_at');
            await page.waitForSelector('#trEmpty',{visible:true});
            assert.ok(await page.$('#trExport:disabled'));
            assert.ok(!(await employees()).includes(jo));
            await page.select('#taskReports select[name=basis]','created_at');
            await ready();
            assert.equal(await page.$eval('#trEmployee',node=>node.value),'two');
            await page.click('#trReset');
            assert.equal(await page.$eval('#trEmployee',node=>node.value),'');
            const types = lang==='ar' ? 'دانا' : 'dana';
            await page.type('#trQuery',types);
            await page.click('#taskReports [data-group=done]');
            assert.equal(await page.$$eval('#taskReports .tr-expand',nodes=>nodes.length),1);
            await page.click('#trExport');
            await page.waitForFunction(()=>downloads.length===2);
            const filtered = await page.evaluate(()=>downloads.pop());
            assert.equal(filtered.info[5][1],1);
            assert.equal(filtered.values.length,2);
            assert.equal(filtered.values[1][0],'=2+2');
            await page.type('#trQuery','absent');
            assert.ok(await page.$('#trExport:disabled'));
            await page.click('#trReset');
            await page.click('#taskReports .tr-expand');
            assert.ok(await page.$('#taskReports .tr-detail:not([hidden]) dd'));
            await page.click('.fu-team summary');
            await page.click('.fu-team [data-person]');
            assert.ok(await page.$eval('#trEmployee',s=>s.value));
            await page.click('#trReset');
            await page.click('.fu-signals [data-focus="attention"]');
            assert.equal(await page.$$eval('#taskReports .tr-expand',n=>n.length),1);
            await page.click('#trBulk');
            await page.waitForSelector('#fuAll',{visible:true});
            assert.equal(await page.$$eval('.fu-choices input',nodes=>nodes.length),1);
            await page.click('#fuCancel');
            await page.waitForSelector('#fuBulk',{hidden:true});
            assert.equal(await page.evaluate(()=>batches.length),0);
            await page.type('#fuPanel textarea','Review proof');
            await page.click('#fuPanel [value=request]');
            await page.waitForSelector('#fuPanel [value=request]:disabled');
            await ready();
            assert.deepEqual(await page.evaluate(()=>[followArgs.p_task,followArgs.p_action,followArgs.p_members,
                followArgs.p_text]),['a','request',['one','two'],'Review proof']);
            await page.click('#trReset');
            for (const w of [320,375,430,600,768,900,1024,1400,width]) {
                await page.setViewport({width:w,height:900});
                await page.evaluate(()=>{
                    const toggle = document.querySelector('#trDates');
                    if (toggle.offsetWidth && toggle.getAttribute('aria-expanded')==='false') toggle.click();
                });
                const centeredDates = await page.$$eval('#trFields input[type=date]', inputs=>inputs.map(input=>{
                    const style = getComputedStyle(input);
                    return input.clientWidth > 0 && input.scrollWidth <= input.clientWidth + 1 &&
                        getComputedStyle(input.parentElement).textAlign === 'center' &&
                        style.justifyContent === 'center' && style.alignContent === 'center';
                }));
                assert.deepEqual(centeredDates,[true,true],lang+' '+w+' date alignment');
                const clipped = await page.evaluate(()=>[...document.querySelectorAll('#taskReports, #taskReports :is(.tr-fields,.tr-panel,.tr-scroll,table,td,button,.tr-totals,.tr-toolbar,#trEmployee)')]
                    .filter(e=>e.scrollWidth > e.clientWidth+2 || e.getBoundingClientRect().right > innerWidth+1 || e.getBoundingClientRect().left < -1)
                    .map(e=>[e.className||e.id||e.textContent.slice(0,20),e.scrollWidth,e.clientWidth]));
                if (process.env.REPORT_CAPTURE && [320,375,768].includes(w))
                    await page.screenshot({path:'tmp/tasks-'+lang+w+'.png'});
                assert.deepEqual(clipped,[],lang+' '+w+' '+JSON.stringify(clipped));
            }
            await page.evaluate(()=>range('2026-07-02','2026-07-01'));
            assert.ok(await page.$('#trExport:disabled'));
            await page.evaluate(()=>range());
            await ready();
            await page.select('#taskReports select','completed_at');
            await ready();
            assert.equal(await page.evaluate(()=>document.querySelectorAll('#taskReports tbody tr:not(.tr-detail)').length),1);
            await page.click('#taskReports input[type=checkbox]');
            await page.waitForSelector('#trExport:disabled');
            await page.select('#taskReports select','due_date');
            await ready();
            assert.equal(await page.evaluate(()=>document.querySelectorAll('#taskReports tbody tr:not(.tr-detail)').length),1);
            await page.evaluate(()=>{ window.blocks=['reports']; });
            await page.click('#trExport');
            await page.waitForSelector('#taskReports .tr-results[hidden]');
            assert.deepEqual(await employees(),[]);
            assert.equal(await page.evaluate(()=>downloads.length),1);
            await page.evaluate(async role => {
                window.blocks=[];
                await asRole(role,['tasks']);
                await renderView('task_reports');
                range();
            }, role);
            await ready();
            assert.equal(await page.$('#taskReports input[type=checkbox]'),null);
            assert.equal(await page.evaluate(()=>document.querySelectorAll('#taskReports tbody tr:not(.tr-detail)').length),1);
            await page.evaluate(()=>{ window.fresh={id:'viewer', role:'EMPLOYEE', is_active:true}; });
            await page.click('#trExport');
            await page.waitForSelector('#taskReports .tr-results[hidden]');
            assert.equal(await page.evaluate(()=>downloads.length),1);
            await page.evaluate(async () => {
                window.fresh=null;
                window.blocks=[];
                await asRole('ADMIN',[]);
                records = Array.from({length:25},(_,i)=>({...records[0],id:String(i),due_date:'2020-01-01',
                    assignee_ids:i<21?['one','two']:['one'],
                    title: i<22 ? 'Project '+i : 'Misc', title_i18n:{} }));
                await renderView('task_reports');
                range();
            });
            await ready();
            await page.type('#trQuery','project');
            await page.select('#trEmployee','two');
            await page.click('#trBulk');
            await page.waitForSelector('#fuAll',{visible:true});
            assert.equal(await page.$$eval('.fu-choices input',nodes=>nodes.length),21);
            assert.ok(await page.$('#fuProceed:disabled'));
            await page.click('#fuAll');
            await page.click('#fuProceed');
            assert.deepEqual(await page.$eval('#fuBulk [role=status]',el=>el.textContent.match(/[0-9]+/g)),['21','2','42']);
            await page.click('#fuBack');
            await page.keyboard.press('Escape');
            await page.waitForSelector('#fuBulk',{hidden:true});
            assert.equal(await page.evaluate(()=>batches.length),0);
            await page.evaluate(()=>window.omitId='2');
            await page.click('#trBulk');
            await page.waitForSelector('#fuAll',{visible:true});
            assert.equal(await page.$$eval('.fu-choices input',nodes=>nodes.length),20);
            await page.click('.fu-choices label:first-child');
            await page.click('.fu-choices label:nth-child(3)');
            assert.ok(await page.$eval('#fuAll',el=>el.indeterminate));
            await page.click('#fuProceed');
            assert.deepEqual(await page.$eval('#fuBulk [role=status]',el=>el.textContent.match(/[0-9]+/g)),['2','2','4']);
            assert.equal(await page.$eval('#fuBulk',el=>el.scrollWidth>el.clientWidth),false);
            if (process.env.REPORT_CAPTURE) await page.screenshot({path:'tmp/bulk-'+lang+'.png'});
            await page.$eval('#fuProceed',b=>{b.click();b.click();});
            await page.waitForSelector('#fuProceed[hidden]');
            assert.deepEqual(await page.evaluate(()=>[batches.length,batches[0].p_items.map(i=>[i.id,i.notify])]),
                [1,[['0',['one','two']],['3',['one','two']]]]);
            await page.click('#fuCancel');
            await page.waitForSelector('#fuBulk',{hidden:true});
            await ready();
            await page.evaluate(()=>window.rejectBatch=true);
            await page.click('#trBulk');
            await page.click('#fuAll');
            await page.click('#fuProceed');
            await page.click('#fuProceed');
            await page.waitForSelector('#fuProceed[hidden]');
            assert.match(await page.$eval('#fuBulk [role=status]',el=>el.textContent),/Could not confirm|تعذر تأكيد/);
            await page.click('#fuCancel');
            await page.waitForSelector('#fuBulk',{hidden:true});
            await ready();
            await page.click('#trExport');
            await page.waitForFunction(()=>downloads.length===2);
            assert.equal(await page.evaluate(()=>downloads.pop().values.length),22);
            await page.click('#trReset');
            await page.click('#trNext');
            assert.equal(await page.evaluate(()=>document.querySelectorAll('#taskReports tbody tr:not(.tr-detail)').length),5);
            await page.click('#trExport');
            await page.waitForFunction(()=>downloads.length===2);
            assert.equal(await page.evaluate(()=>downloads[1].values.length),26);
            await page.evaluate(()=>{ records.pop(); });
            await page.click('#trExport');
            await ready();
            assert.equal(await page.evaluate(()=>downloads.length),2);
            await page.evaluate(()=>{window.fail = true; range();});
            await page.waitForFunction(()=>/Could not|تعذر/.test(document.querySelector('#trNotice').textContent));
            await page.evaluate(()=>{window.fail=false; range();});
            await ready();
            await page.evaluate(()=>{window.pause=true;});
            await page.click('#trExport');
            await page.waitForFunction(()=>!!window.release);
            await page.select('#trEmployee','two');
            await page.evaluate(()=>{ window.release(); delete window.release; });
            await page.click('#trReset');
            assert.equal(await page.evaluate(()=>downloads.length),2);
            await page.click('#trExport');
            await page.waitForFunction(()=>!!window.release);
            await page.evaluate(()=>{clearSessionViewState(); window.release();});
            assert.equal(await page.evaluate(()=>downloads.length),2);
            assert.deepEqual(errors,[]);
            await page.evaluate(async role=>{
                currentUser={id:'viewer'};
                window.pause=false;
                window.rejectBatch=false;
                await asRole(role,['tasks']);
                records=Array.from({length:101},(_,i)=>({...records[0],id:'multi-'+i}));
                await renderView('task_reports');
                range();
            },role);
            await ready();
            await page.click('#trBulk');
            await page.waitForSelector('#fuAll',{visible:true});
            await page.click('#fuAll');
            assert.equal(await page.$$eval('.fu-choices input:checked',boxes=>boxes.length),100);
            assert.equal(await page.$$eval('.fu-choices input:disabled',boxes=>boxes.length),1);
            await page.click('#fuAll');
            assert.ok(await page.$('#fuProceed:disabled'));
            await page.click('#fuCancel');
            await page.waitForSelector('#fuBulk',{hidden:true});
            assert.equal(await page.evaluate(()=>batches.length),2);
            assert.deepEqual(errors,[]);
            assert.deepEqual(await page.evaluate(async()=>{
                const host=document.createElement('div');
                document.body.append(host);
                currentUser={id:'one'};
                currentUserRole='EMPLOYEE';
                currentUserProfile={id:'one',role:'EMPLOYEE',is_active:true};
                currentView='tasks';
                window.appUserPermissions=['tasks'];
                window.activeTaskDetail={id:'a',assignee_id:'one',assignee_ids:['one','two'],status:'todo'};
                await taskFollowUp.assignee(host,activeTaskDetail);
                const opened=host.querySelector('details').open;
                host.querySelector('select').value='client';
                host.querySelector('textarea').value='Awaiting confirmation';
                host.querySelector('form').requestSubmit();
                return [opened,followArgs.p_action,followArgs.p_reason,followArgs.p_version,taskReports.allowed()];
            }),[true,'reply','client','changed',false]);
            await page.close();
        }
        console.log('Task report roles, date boundaries, archive scope, RTL, Excel, pagination and stale exports passed.');
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
