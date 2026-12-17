// Run after the Vercel build. Keep all test data, including releases, in memory.
const assert=require('node:assert/strict');
const path=require('node:path');
const puppeteer=require('puppeteer');
const {loadShell,root}=require('./web-shell-fixture.cjs');
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await loadShell(page,path.join(root,'www-vercel'));
        for (const ar of [false,true]) {
            await page.setViewport({width:1480,height:890});
            await page.evaluate(async ar=>{
                currentUser={id:'manager'};
                currentUserRole='ADMIN';
                currentUserProfile={id:'manager',role:'ADMIN',emp_index:1,full_name:'Payroll Test'};
                currentLang=window.currentLang=ar?'ar':'en';
                document.documentElement.dir=ar?'rtl':'ltr';
                document.documentElement.lang=currentLang;
                document.documentElement.dataset.theme=ar?'dark':'light';
                document.getElementById("toast-container")?.replaceChildren();
                document.body.classList.remove('login-screen');
                window.appUserPermissions=['dashboard','payroll'];
                window.appUserDisabledFeatures=[];
                const month=getRiyadhDateISO().slice(0,7);
                const people=[{employee_id:'first',employee_code:'MQ-901',employee_name:'Demo One',payroll_name_ar:'موظف تجريبي',base_salary:3000,previous_loan:1565},
                    {employee_id:'second',employee_code:'MQ-902',employee_name:'Demo Two',payroll_name_ar:'موظف آخر',base_salary:7000.01,previous_loan:null}];
                for(let i=0;i<6;i++)people.push({employee_id:'sample'+i,employee_code:'MQ-90'+(i+3),
                    employee_name:'Sample '+(i+3),payroll_name_ar:'موظف تجريبي '+(i+3),base_salary:2500+i*350,previous_loan:i%2?750:0});
                window.slips=[];
                Object.assign(db,{fetchReleasedPayslips:async()=>slips,fetchPayrollInputs:async()=>people,
                    releaseReviewedPayslips:async(m,rows)=>{slips.push(...rows);return true;}});
                await renderView('payroll',true);
                window.saved={revision:null,items:[]};
                window.writes=0;
                db.payrollDraft=async(m,action,rev,rows)=>{
                    if(m!==month)throw Error();
                    if(action==='load')return structuredClone(saved);
                    if(rev!==saved.revision)throw Error('DRAFT_CHANGED');
                    if(action==='save'){
                        window.writes++;
                        window.saved={revision:crypto.randomUUID?.()||String(Math.random()),items:structuredClone(rows)};
                        return {revision:saved.revision};
                    }
                    if(action==='release'){slips.push(...rows);return {released:rows.length};}
                    throw Error();
                };
                await payroll.editPayroll();
            },ar);
            const edit=async(key,value,index=0)=>page.evaluate((k,v,i)=>{
                const input=document.querySelectorAll('[data-key="'+k+'"]')[i];
                input.value=v;input.dispatchEvent(new Event('input',{bubbles:true}));
            },key,value,index);
            const read=(key,index=0)=>page.$eval('[data-index="'+index+'"] [data-result="'+key+'"]',n=>n.innerText);
            assert.ok(await page.$('#peReview'),await page.$eval('#prBody',n=>n.innerText.slice(-360)));
            assert.ok(await page.$eval('#peReview',n=>n.disabled));
            assert.ok(await page.$eval('[data-key="previous_loan"]',n=>n.readOnly));
            const total=key=>page.$eval('[data-total="'+key+'"]',el=>el.innerText);
            assert.equal(await total('net_pay'),'30,250.01');
            const hiddenDelete=()=>page.$eval('#peDelete',n=>n.hidden);
            const deletePrompt=async()=>{
                await page.click('#peDelete');
                await page.waitForSelector('#peDecision[open]',{timeout:3000});
                assert.ok(await page.$eval('#peDecision',d=>d.innerText.includes(document.querySelector('#payrollMonth').value)&&
                    d.scrollWidth<=d.clientWidth+1&&document.activeElement.value==='cancel'));
            };
            const closePrompt=async choice=>{
                if(choice==='escape')await page.keyboard.press('Escape');
                else await page.click('#peDecision [value='+choice+']');
                await page.waitForSelector('#peDecision',{hidden:true,timeout:3000});
            };
            const removeRow=async(code,choice)=>{
                await page.click('.pe-delete-row[aria-label*="'+code+'"]');
                await page.waitForSelector('#peDecision[open]',{timeout:3000});
                assert.ok(await page.$eval('#peDecision',(d,code)=>d.innerText.includes(code)&&
                    d.innerText.includes(document.querySelector('#payrollMonth').value)&&document.activeElement.value==='cancel',code));
                await closePrompt(choice);
            };
            await edit('bonus','50');
            await edit('bonus','150',1);
            await page.click('#peSave');
            await edit('bonus','80');
            const beforeRemoval=await page.evaluate(()=>structuredClone(saved));
            await removeRow('MQ-902','cancel');
            assert.deepEqual(await page.evaluate(()=>saved),beforeRemoval);
            await removeRow('MQ-902','accept');
            assert.deepEqual(await page.evaluate(()=>saved.items.find(r=>r.employee_id==='second')),{employee_id:'second',selected:false});
            assert.equal(await page.evaluate(()=>saved.items.find(r=>r.employee_id==='first').bonus),'50');
            assert.equal(await read('net_pay'),'3,080.00');
            assert.equal(await total('net_pay'),'23,330.00');
            await page.click('#peSave');
            await page.click('#peExit');
            await page.waitForSelector('#prFind');
            await page.click('[onclick="payroll.editPayroll()"]');
            await page.waitForSelector('#peFields');
            assert.equal(await total('net_pay'),'23,330.00');
            assert.equal(await page.$$eval('.pe-delete-row',nodes=>nodes.length),7);
            await page.select('#peRemoved','0');
            await page.click('#peRestore');
            assert.equal(await total('net_pay'),'30,330.01');
            assert.equal(await page.$eval('[data-index="1"] [data-key=bonus]',n=>n.value),'');
            assert.equal(await page.$eval('[data-index="1"] input',n=>n.checked),false);
            await edit('bonus','20',1);
            await page.click('#peReview');
            await page.waitForSelector('#prApprove');
            await page.click('#prApprove');
            await page.type('#prFind','902');
            await removeRow('MQ-902','escape');
            assert.ok(await page.$eval('#prApprove',n=>n.checked));
            await removeRow('MQ-902','accept');
            assert.equal(await page.$eval('#prFind',n=>n.value),'902');
            assert.equal(await page.$eval('#prApprove',n=>n.checked),false);
            assert.ok(await page.$eval('#prRelease',n=>n.disabled));
            assert.ok(await page.$eval('.pr-review label',n=>n.innerText.includes('(1)')&&n.innerText.includes('3,080.00')));
            await page.evaluate(()=>{document.getElementById('prFind').value='';payroll.filter();});
            assert.equal(await page.$$eval('.pe-delete-row',nodes=>nodes.length),1);
            await removeRow('MQ-901','accept');
            await page.waitForSelector('#peFields');
            assert.equal(await page.$('#prRelease'),null);
            assert.equal(await page.evaluate(()=>slips.length),0);
            await deletePrompt();
            await closePrompt('accept');
            const bulk=async(selector,expected,choice)=>{
                const before=await page.evaluate(()=>writes);
                await page.click(selector);
                await page.waitForSelector('#peDecision[open]',{timeout:3000});
                assert.ok(await page.$eval('#peDecision',d=>d.innerText.includes(document.querySelector('#payrollMonth').value)&&
                    d.scrollWidth<=d.clientWidth+1&&document.activeElement.value==='cancel'));
                assert.deepEqual(await page.$$eval('.pe-delete-list li',nodes=>nodes.map(n=>n.innerText.split(' · ')[0])),expected);
                await closePrompt(choice);
                assert.equal(await page.evaluate(()=>writes),before+Number(choice==='accept'));
            };
            assert.ok(await page.$eval('#peDeleteSelected',n=>n.disabled));
            await edit('bonus','10');
            await edit('bonus','20',1);
            await edit('bonus','30',2);
            await page.click('#peSave');
            await edit('bonus','40',2);
            await page.type('#peSearch','Demo');
            await page.setViewport({width:320,height:650});
            const two=['MQ-901','MQ-902'];
            await bulk('#peDeleteSelected',two,'cancel');
            assert.equal(await page.$$eval('#peFields tr',ns=>ns.length),8);
            await bulk('#peDeleteSelected',two,'accept');
            assert.equal(await page.$$eval('#peFields tr',ns=>ns.length),6);
            assert.deepEqual(await page.evaluate(()=>saved.items.filter(r=>!r.selected)),[
                {employee_id:'first',selected:false},{employee_id:'second',selected:false}]);
            assert.equal(await page.evaluate(()=>saved.items.find(r=>r.employee_id==='sample0').bonus),'30');
            assert.ok(await page.$eval('#peDeleteSelected',n=>n.disabled));
            await page.evaluate(()=>{const input=document.getElementById('peSearch');input.value='';input.dispatchEvent(new Event('input'));});
            assert.equal(await total('net_pay'),'20,290.00');
            assert.ok(await page.$eval('#payrollWorkspace',n=>n.scrollWidth<=n.clientWidth+1));
            await deletePrompt();
            await closePrompt('accept');
            await page.setViewport({width:1480,height:890});
            await page.click('#peAll');
            await page.click('#peReview');
            await page.waitForSelector('#prApprove');
            assert.ok(await page.$eval('#prDeleteSelected',n=>n.disabled));
            await page.click('#prApprove');
            await page.click('.pr-remove[aria-label*="MQ-903"]');
            assert.ok(await page.$eval('#prRemoveAll',n=>n.indeterminate));
            assert.ok(await page.$eval('#prApprove',n=>!n.checked&&n.disabled));
            await page.evaluate(()=>payroll.release());
            assert.equal(await page.evaluate(()=>slips.length),0);
            await page.type('#prFind','Demo');
            assert.ok(await page.$eval('#prDeleteSelected',n=>n.disabled));
            await page.click('#prRemoveAll');
            await bulk('#prDeleteSelected',two,'escape');
            await bulk('#prDeleteSelected',two,'accept');
            assert.equal(await page.$eval('#prFind',n=>n.value),'Demo');
            assert.ok(await page.$eval('#prApprove',n=>!n.checked&&!n.disabled));
            assert.ok(await page.$eval('#prRelease',n=>n.disabled));
            assert.ok(await page.$eval('.pr-review label',n=>n.innerText.includes('(6)')&&n.innerText.includes('20,250.00')));
            await page.evaluate(()=>{document.getElementById('prFind').value='';payroll.filter();});
            await page.setViewport({width:320,height:650});
            // The fixed mobile navigation covers the bottom edge after the viewport change.
            await page.$eval('#prRemoveAll',n=>n.scrollIntoView({block:'center',behavior:'instant'}));
            await page.click('#prRemoveAll');
            await bulk('#prDeleteSelected',['MQ-903','MQ-904','MQ-905','MQ-906','MQ-907','MQ-908'],'accept');
            await page.waitForSelector('#peFields');
            assert.equal(await page.$('#prRelease'),null);
            assert.equal(await page.$$eval('#peFields tr',ns=>ns.length),0);
            assert.equal(await page.evaluate(()=>saved.items.filter(r=>Object.keys(r).length===2&&!r.selected).length),8);
            await deletePrompt();
            await closePrompt('accept');
            await page.setViewport({width:1480,height:890});
            assert.ok(await hiddenDelete());
            await edit('bonus','100');
            await edit('bonus','120',1);
            await page.click('#peSave');
            assert.equal(await hiddenDelete(),false);
            const previous=await page.evaluate(()=>saved.revision);
            await edit('bonus','200');
            await page.type('#peSearch','901');
            await page.setViewport({width:320,height:650});
            for(const choice of ['escape','cancel','accept']){
                await deletePrompt();
                assert.ok(await page.$eval('#peDecisionDetails',(d,ar)=>d.innerText.includes('2')&&
                    d.innerText.includes(ar?'غير المحفوظة':'unsaved'),ar));
                await closePrompt(choice);
                if(choice!=='accept'){
                    assert.equal(await page.evaluate(()=>saved.revision),previous);
                    assert.equal(await read('net_pay'),'3,200.00');
                }
            }
            assert.ok(await hiddenDelete());
            assert.deepEqual(await page.evaluate(()=>saved.items),[]);
            assert.notEqual(await page.evaluate(()=>saved.revision),previous);
            assert.equal(await total('net_pay'),'30,250.01');
            assert.equal(await page.$eval('#peSearch',n=>n.value),'');
            await page.click('#peExit');
            await page.waitForSelector('#prFind');
            await page.click('[onclick="payroll.editPayroll()"]');
            await page.waitForSelector('#peFields');
            assert.ok(await hiddenDelete());
            assert.equal(await total('net_pay'),'30,250.01');
            await page.setViewport({width:1480,height:890});
            await edit('days',ar?'١٥':'15');
            assert.equal(await read('actual_salary'),'1,500.00');
            await edit('base_salary','6000');
            await edit('new_loan','500');
            await edit('loan_deduction','700');
            await edit('bonus','200');
            await edit('deductions','100');
            await edit('modad','400');
            await edit('payment_method','Cash');
            await edit('payroll_note',ar?'مكافأة أداء':'Performance bonus');
            assert.equal(await read('actual_salary'),'3,000.00');
            assert.equal(await read('remaining_loan'),'1,365.00');
            assert.equal(await read('net_pay'),'2,000.00');
            assert.deepEqual(await page.$$eval('#peSums [data-total]',cells=>cells.map(c=>c.innerText)),[
                '225','33,250.01','30,250.01','3,815.00','500.00','700.00','3,615.00','200.00','100.00','400.00','29,250.01'
            ]);
            assert.equal(await page.$eval('#peTotal',n=>n.innerText),'2,000.00 SAR');
            assert.equal(await page.$eval('#peSums th',n=>n.innerText),ar?'الإجمالي':'Total');
            for(const key of ['days','base_salary','payment_method']){
                const tone=await page.$eval('[data-key="'+key+'"]',n=>[getComputedStyle(n).backgroundColor,getComputedStyle(n.parentElement).backgroundColor]);
                assert.equal(tone[0],'rgba(0, 0, 0, 0)');
                assert.equal(tone[1],key==='days'?'rgb(220, 231, 255)':'rgb(222, 237, 200)');
            }
            if(process.env.PAYROLL_SCREENSHOTS) await (await page.$('#payrollWorkspace')).screenshot({path:path.join(process.env.PAYROLL_SCREENSHOTS,ar?'totals-ar.png':'totals-en.png')});
            assert.equal(await page.$$eval('.pe-sheet thead th',n=>n.length),15);
            assert.equal(await page.$$eval('#peFields tr',n=>n.length),8);
            await page.focus('[data-key=days]');
            await page.keyboard.press('Enter');
            assert.equal(await page.evaluate(()=>document.activeElement.closest('tr').dataset.index),'1');
            assert.equal(await page.$eval('[data-index="1"] [data-key="previous_loan"]',n=>n.readOnly),false);
            await edit('previous_loan','100',1);
            await edit('loan_deduction','101',1);
            assert.ok(await page.$('#peSums .pr-partial'));
            assert.equal(await total('net_pay'),'22,250.00');
            await page.click('#peReview');
            assert.equal(await page.$('#prRelease'),null);
            assert.ok(await page.$eval('#peNotice',n=>!n.hidden));
            await edit('loan_deduction','50',1);
            await edit('days','15',1);
            assert.equal(await read('net_pay',1),'3,450.01');
            await page.click('[data-index="1"] input[type=checkbox]');
            await page.click('#peSave');
            assert.equal(await page.evaluate(()=>saved.items.length),2);
            assert.equal(await page.evaluate(()=>slips.length),0);
            await page.click('#peExit');
            await page.waitForSelector('#prFind');
            await page.click('[onclick="payroll.editPayroll()"]');
            await page.waitForSelector('#peFields');
            assert.equal(await read('net_pay'),'2,000.00');
            assert.equal(await total('net_pay'),'25,700.01');
            assert.equal(await page.$('#peSums .pr-partial'),null);
            await page.type('#peSearch','902x');
            assert.equal(await page.$('#peSums tr'),null);
            await page.keyboard.press('Backspace');
            assert.equal(await total('net_pay'),'3,450.01');
            assert.equal(await read('remaining_loan',1),'50.00');
            await page.click('#peAll');
            assert.equal(await page.$eval('#peTotal',n=>n.innerText),'5,450.01 SAR');
            await page.click('#peAll');
            await page.click('#peReview');
            await page.waitForSelector('#prApprove');
            assert.equal(await page.$$eval('.pr-sheet tbody tr',nodes=>nodes.length),1);
            assert.equal(await total('net_pay'),'2,000.00');
            for(const width of [320,768,1360]){
                await page.setViewport({width,height:650});
                assert.ok(await page.$eval('.pr-review',panel=>{
                    const results=document.getElementById('prResults');
                    return results.querySelector('.pr-sheet tfoot')&&results.nextElementSibling===panel&&
                        panel.getBoundingClientRect().top>=results.getBoundingClientRect().bottom&&
                        panel.contains(document.getElementById('prApprove'))&&panel.contains(document.getElementById('prRelease'));
                }),'Review controls below payroll totals at '+width);
            }
            await page.click('#prApprove');
            await page.click('[onclick="payroll.editPayroll()"]');
            await page.waitForSelector('#peFields');
            await edit('bonus','300');
            assert.equal(await read('net_pay'),'2,100.00');
            assert.equal(await total('net_pay'),'25,800.01');
            for(const width of [320,390,768,1360]){
                await page.setViewport({width,height:650});
                assert.ok(await page.$eval('.pe-scroll',el=>{
                    const footer=el.querySelector('tfoot [data-total=days]');
                    const visible=()=>Math.abs(el.getBoundingClientRect().bottom-footer.getBoundingClientRect().bottom)<3;
                    if(!visible())return false;
                    el.scrollTop=el.scrollHeight;
                    return visible()&&el.querySelector('tbody tr:last-child').getBoundingClientRect().bottom<=footer.getBoundingClientRect().top+1;
                }),'Sticky footer '+width);
                assert.ok(await page.$eval('#payrollWorkspace',n=>n.scrollWidth<=n.clientWidth+1),String(width));
            }
            await page.click('#peReview');
            await page.waitForSelector('#prApprove');
            assert.ok(await page.$eval('#prRelease',n=>n.disabled));
            await page.click('#prApprove');
            await page.evaluate(()=>Promise.all([payroll.release(),payroll.release()]));
            assert.deepEqual(await page.evaluate(()=>slips.map(r=>r.net_pay)),[2100]);
            await page.evaluate(async()=>{await payroll.editPayroll();window.saved.revision='newer';});
            await page.click('#peSave');
            assert.ok(await page.$eval('#peNotice',n=>n.classList.contains('pr-error')));
            const newer=await page.evaluate(()=>structuredClone(saved));
            await edit('bonus','10');
            await edit('bonus','20',1);
            await page.click('#peDeleteSelected');
            await page.waitForSelector('#peDecision[open]',{timeout:3000});
            await closePrompt('accept');
            assert.ok(await page.$eval('#peNotice',n=>n.classList.contains('pr-error')));
            assert.deepEqual(await page.evaluate(()=>saved),newer);
            assert.equal(await page.$$eval('#peFields tr',ns=>ns.length),8);
            await removeRow('MQ-901','accept');
            assert.ok(await page.$eval('#peNotice',n=>n.classList.contains('pr-error')));
            assert.deepEqual(await page.evaluate(()=>saved),newer);
            await deletePrompt();
            await closePrompt('accept');
            assert.ok(await page.$eval('#peNotice',n=>n.classList.contains('pr-error')));
            assert.deepEqual(await page.evaluate(()=>saved),newer);
            assert.deepEqual(await page.evaluate(()=>slips.map(r=>r.net_pay)),[2100]);
            await deletePrompt();
            await page.evaluate(()=>clearSessionViewState());
            assert.equal(await page.$('#peDecision'),null);
            assert.deepEqual(await page.evaluate(()=>saved),newer);
            assert.equal(await page.$('#peFields'),null);
        }
        assert.deepEqual(errors,[]);
        console.log('PASS direct entry, English and Arabic live results, partial batch, save, resume, review, edit and isolation');
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
