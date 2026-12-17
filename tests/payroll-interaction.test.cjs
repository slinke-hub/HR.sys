const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const {root,loadShell} = require('./web-shell-fixture.cjs');

async function checkUnconfigured(page,choice){
    await page.evaluate(async()=>{
        window.originalSettings={fetchPayrollSettings:db.fetchPayrollSettings,updatePayrollSettings:db.updatePayrollSettings};
        window.preference=null;
        window.settingWrites=[];
        db.fetchPayrollSettings=async()=>({is_overtime_enabled:preference,missing:preference===null});
        db.updatePayrollSettings=async(values,missing)=>{
            settingWrites.push([values.is_overtime_enabled,missing]);
            preference=values.is_overtime_enabled;
            return {success:true};
        };
        await payroll.tab('settings');
    });
    const save='#prBody [onclick="payroll.overtime()"]';
    assert.equal(await page.$eval('#prOvertimeChoice',el=>el.value),'');
    await page.click(save);
    assert.deepEqual(await page.evaluate(()=>settingWrites),[]);
    await page.select('#prOvertimeChoice',choice);
    await page.click(save);
    const checkbox='#prBody input[type=checkbox]';
    await page.waitForSelector(checkbox,{timeout:3000});
    assert.equal(await page.$eval(checkbox,el=>el.checked),choice==='yes');
    assert.deepEqual(await page.evaluate(()=>settingWrites),[[choice==='yes',true]]);
    await page.click(checkbox);
    assert.deepEqual(await page.evaluate(()=>settingWrites.at(-1)),[choice!=='yes',false]);
    await page.evaluate(async()=>{
        db.fetchPayrollSettings=async()=>null;
        await payroll.refresh();
    });
    assert.ok(await page.$('#prBody .pr-error'));
    assert.equal(await page.$('#prOvertimeChoice'),null);
    await page.evaluate(()=>{
        Object.assign(db,originalSettings);
        delete window.originalSettings;
        return payroll.tab('dashboard');
    });
}
async function setup(page,role='ADMIN',lang='en',width=1360,title='') {
    await page.setViewport({width,height:width<500?880:960});
    await page.evaluate(async(role,lang,title)=>{
        document.getElementById('toast-container')?.replaceChildren();
        const ar = lang==='ar';
        currentUser = {id:'me',email:'test@example.test'};
        currentUserRole = role;
        currentLang = window.currentLang = lang;
        const html = document.documentElement;
        html.lang = lang;
        html.dir = ar?'rtl':'ltr';
        html.dataset.theme = ar?'dark':'light';
        if(innerWidth<500) html.dataset.platform='android';
        else delete html.dataset.platform;
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display='flex';
        document.querySelector('.sidebar').style.display='';
        currentUserProfile = {id:'me',role,emp_index:1,full_name:'Dana Ali',display_name_ar:'دانا علي',job_title:title};
        updateTranslations();
        updateTopbarProfile(currentUserProfile);
        window.appUserPermissions=['dashboard','payroll'];
        window.appUserDisabledFeatures=[];
        await updateSidebarVisibility();
        const month = getRiyadhDateISO().slice(0,7);
        const record = {month_year:month,base_salary:8000.01,housing_allowance:1200,transportation_allowance:500,
            other_allowances:0,commission:150,overtime_pay:150,overtime_hours:2,deductions:250.12,net_pay:9749.89};
        window.historyRows = [
            {...record,employee_id:'me',employee_name:ar?'دانا علي':'Dana Ali'},
            {...record,employee_id:'other',employee_name:'Ahmed Said',base_salary:9000.01,net_pay:10749.89},
            {...record,employee_id:'third',employee_name:'Maha Adel',base_salary:7500.01,net_pay:9249.89},
            {...record,employee_id:'me',employee_name:'Do not show',status:'DRAFT'}
        ];
        window.reviews = [{employee_id:'new',employee_name:'Sami Ali',base_salary:2500.21,overtime_hours:2,overtime_enabled:true,released:false}];
        window.writes=[];
        window.reads=[];
        Object.assign(db,{
            fetchReleasedPayslips:async(...args)=>{ reads.push(args); return historyRows; },
            fetchPayrollInputs:async()=>reviews,
            releaseReviewedPayslips:async(period,rows)=>{writes.push([period,rows]);historyRows.push(...rows);return true;},
            fetchPayrollSettings:async()=>({is_overtime_enabled:true}),
            fetchEmployeeDirectory:async()=>[{id:'me',full_name:'Dana Ali'}],
            fetchAbsences:async()=>[],fetchCommissionTiers:async()=>[],fetchMonthlySales:async()=>[],fetchEmployeeLoans:async()=>[]
        });
        await renderView('payroll',true);
    },role,lang,title);
    const result=await page.evaluate(()=>document.getElementById('payrollWorkspace')?.innerText || document.body.innerText.slice(-450));
    assert.ok(await page.$('#prFind'),result);
    assert.equal(await page.evaluate(()=>window.viewHTMLCache.payroll),undefined);
}
async function capture(page,name){
    for (const b of await page.$$('.pr-primary')) {
        assert.ok(await b.evaluate(e=>getComputedStyle(e).color!==getComputedStyle(e).backgroundColor && e.innerText.trim().length>0));
    }
    if(process.env.PAYROLL_SCREENSHOTS){
        fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
        await page.screenshot({path:path.join(root,'outputs','payroll-'+name+'.png')});
    }
    assert.equal(await page.$eval('#payrollWorkspace',e=>e.scrollWidth<=e.clientWidth+1),true);
}

(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        const errors=[];
        page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
        await loadShell(page);
        await setup(page);
        const body=()=>page.$eval('#prBody',e=>e.innerText);
        assert.match(await body(),/29,749.67/);
        assert.doesNotMatch(await body(),/Do not show/);
        await capture(page,'admin-en');
        await page.type('#prFind','Ahmed');
        assert.doesNotMatch(await body(),/Dana/);
        await page.evaluate(()=>{
            XLSX.writeFile=book=>{window.bookRows=XLSX.utils.sheet_to_json(book.Sheets.Payroll,{defval:null});};
            payroll.report();
        });
        assert.deepEqual(await page.evaluate(()=>bookRows.map(r=>r.Employee)),['Ahmed Said']);
        await page.evaluate(async()=>{
            await payroll.template();
            window.fileTest=async(changes={},duplicate=false,formula=false)=>{
                const row={...bookRows[0],Housing:500,Transport:120,'Other Allowances':0,Commission:0,'Overtime Pay':102.20,Deductions:22.11,...changes};
                const wb=XLSX.utils.book_new();
                const sheet=XLSX.utils.json_to_sheet(duplicate?[row,row]:[row]);
                if(formula) sheet.D2.f='1+2';
                XLSX.utils.book_append_sheet(wb,sheet,'Payroll');
                const file=new File([XLSX.write(wb,{bookType:'xlsx',type:'array'})],'payroll.xlsx');
                await payroll.upload({files:[file]});
                return document.querySelector('#prFeedback').innerText;
            };
        });
        for(const args of [[{'Base Salary':'12oops'}],[{Housing:null}],[{Commission:-1}],[{Deductions:5000}],
            [{'Employee ID':'missing'}],[{'Month (YYYY-MM)':'2001-01'}],[{'Recorded OT Hours':1}],
            [{},true],[{},false,true]]){
            assert.ok(await page.evaluate(args=>fileTest(...args),args));
            assert.equal(await page.$('#prRelease'),null);
        }
        await page.evaluate(()=>fileTest());
        assert.match(await body(),/3,200.30/);
        await capture(page,'review-en');
        await page.evaluate(()=>payroll.release());
        assert.equal(await page.evaluate(()=>writes.length),0);
        await page.evaluate(()=>payroll.cancel());
        assert.equal(await page.$('#prApprove'),null);
        await page.evaluate(async()=>{
            const save=db.releaseReviewedPayslips;
            db.releaseReviewedPayslips=async()=>{throw Error('offline');};
            await fileTest();
            document.getElementById('prApprove').click();
            await payroll.release();
            db.releaseReviewedPayslips=save;
        });
        assert.doesNotMatch(await body(),/Sami Ali/);
        assert.equal(await page.$('#prRelease'),null);
        await page.evaluate(()=>fileTest());
        await page.click('#prApprove');
        await page.evaluate(()=>Promise.all([payroll.release(),payroll.release()]));
        assert.deepEqual(await page.evaluate(()=>writes.map(w=>w[1][0].net_pay)),[3200.30]);
        assert.match(await body(),/Sami Ali/);
        await page.evaluate(async()=>{
            const input=document.getElementById('payrollMonth');
            input.value='2020-12';
            await payroll.month(input);
        });
        assert.doesNotMatch(await body(),/Sami Ali/);
        assert.deepEqual(await page.evaluate(()=>reads.at(-1)),['2020-12']);
        await checkUnconfigured(page,'no');
        for(const key of ['settings','eos','loans','attendance','commissions']){
            await page.evaluate(key=>payroll.tab(key),key);
            assert.doesNotMatch(await body(),/Unable to load/);
        }
        await page.evaluate(()=>payroll.entry());
        assert.equal(await page.$eval('#payrollSalesEmployeeId',e=>e.options.length),2);
        await setup(page,'EMPLOYEE','ar',390,'Area Manager');
        assert.equal(await page.$('#payrollMonth'),null);
        assert.deepEqual(await page.evaluate(()=>reads),[[null,'me']]);
        assert.doesNotMatch(await body(),/Ahmed|Do not show/);
        await capture(page,'employee-ar');
        await page.click('.pr-table button');
        assert.match(await page.$eval('#payrollSlip',e=>e.innerText),/9,749.89/);
        await capture(page,'slip-ar');
        await page.emulateMediaType('print');
        assert.equal(await page.$eval('#payrollWorkspace',e=>e.getClientRects().length),0);
        assert.equal(await page.$eval('#payrollSlip',e=>e.getClientRects().length),1);
        await page.emulateMediaType('screen');
        await page.evaluate(()=>clearSessionViewState());
        assert.equal(await page.$('#payrollSlip, #payrollWorkspace'),null);
        assert.equal(await page.$eval('#payrollSalesEmployeeId',e=>e.options.length),0);
        await setup(page,'MANAGER','ar',390,'Finance Manager');
        assert.ok(await page.$('#payrollMonth'));
        await capture(page,'manager-ar');
        await checkUnconfigured(page,'yes');
        await page.evaluate(async()=>{
            historyRows[0].employee_name='<img onerror="throw Error()" src="x">';
            historyRows[0].housing_allowance=null;
            await payroll.refresh();
            payroll.open(0);
        });
        assert.equal(await page.$('#payrollSlip img'),null);
        assert.ok(await page.$('#payrollSlip .pr-error'));
        await page.evaluate(async()=>{
            payroll.close();
            db.fetchReleasedPayslips=async()=>null;
            await payroll.refresh();
        });
        assert.equal(await page.$('#prFile'),null);
        assert.ok(await page.$('#prBody .pr-error'));
        await page.evaluate(async()=>{
            db.fetchReleasedPayslips=()=>new Promise(resolve=>{window.finish=resolve;});
            const request=payroll.refresh();
            clearSessionViewState();
            finish(historyRows);
            await request;
        });
        assert.equal(await page.$('#payrollWorkspace'),null);
        assert.deepEqual(errors,[]);
        console.log('Payroll interaction tests passed');
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
