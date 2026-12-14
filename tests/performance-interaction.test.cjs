const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const {root,loadShell} = require('./web-shell-fixture.cjs');

async function setup(page,role='ADMIN',lang='en',width=1280,title='') {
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
        window.appUserPermissions=['dashboard','performance','appraisals_beta','lms_beta'];
        window.appUserDisabledFeatures=[];
        await updateSidebarVisibility();
        const due=n=>getRiyadhDateISO(new Date(Date.now()+n*86400000));
        const goal=(id,employee_id,title,v,target,n)=>({id,employee_id,title,current_value:v,target_value:target,metric_unit:ar?'حالة':'cases',
            due_date:due(n),status:v>=target?'COMPLETED':'ACTIVE',revision:0});
        window.fixture={
            goals:[goal('g1','direct',ar?'تحسين زمن الاستجابة':'Improve response time',30,50,-1),
                goal('g2','me',ar?'مراجعة ملفات الموظفين':'Review employee files',24,40,7),
                goal('g3','direct',ar?'إغلاق طلبات الدعم':'Resolve support cases',80,80,20),
                goal('g4','peer','Outside team',12,20,1)],
            tasks:[{assignee_id:'direct',status:'DONE'},{assignee_id:'direct',status:'IN_PROGRESS',due_date:due(-1)},
                {assignee_id:'peer',status:'DONE'}],
            reviews:[
                {id:'r1',employee_id:'direct',reviewer_id:'me',review_period:'2026 Q4',rating:4,comments:'Private notes',status:'DRAFT',revision:0},
                {id:'r2',employee_id:'me',reviewer_id:'boss',review_period:'2026 Q3',rating:4,comments:ar?'تقدم جيد':'Good progress',status:'PUBLISHED',revision:1},
                {id:'r3',employee_id:'me',reviewer_id:'boss',review_period:'Hidden draft',status:'DRAFT'},
                {id:'r4',employee_id:'peer',reviewer_id:'me',review_period:'Outside team',status:'PUBLISHED'}],
            learning:[
                {id:'a1',employee_id:'me',activity_title:ar?'أساسيات إدارة المشاريع':'Project fundamentals',due_date:due(7),
                    required_training:true,status:'ENROLLED',revision:0},
                {id:'a2',employee_id:'direct',training_courses:{title:ar?'مهارات التواصل':'Communication skills'},due_date:due(12),status:'IN_PROGRESS',revision:0}]
        };
        window.calls={read:[],saved:[]};
        Object.assign(db,{
            fetchPerformanceRows:async(kind,ids)=>{
                if (kind==='people') return {rows:[currentUserProfile,
                    {id:'direct',full_name:'Amal Said',display_name_ar:'أمل سعيد',manager_id:'me',emp_index:2},
                    {id:'peer',full_name:'Omar Ali',emp_index:3}]};
                calls.read.push([kind,ids]);
                return {rows:structuredClone(fixture[kind])};
            },
            savePerformanceAction:async(action,id,data)=>{
                calls.saved.push([action,id,data]);
                const row=Object.values(fixture).flat().find(r=>r.id && r.id===data.id);
                if (row) {
                    row.revision++;
                    if (action==='start') row.status='IN_PROGRESS';
                    if (action==='complete') row.status='COMPLETED';
                    if (action==='publish') row.status='PUBLISHED';
                    if (action==='acknowledge') row.status='ACKNOWLEDGED';
                }
                return true;
            }
        });
        await renderView('performance',true);
    },role,lang,title);
    assert.ok(await page.$('#pfSearch'),await page.evaluate(()=>document.body.innerText.slice(-400)));
    assert.equal(await page.evaluate(()=>window.viewHTMLCache.performance),undefined);
}
async function capture(page,name){
    await page.evaluate(()=>document.getElementById('toast-container')?.replaceChildren());
    if(process.env.PERFORMANCE_SCREENSHOTS){
        fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
        await page.screenshot({path:path.join(root,'outputs','performance-'+name+'.png')});
    }
    assert.equal(await page.$eval('#performanceCenter',el=>el.scrollWidth<=el.clientWidth+1),true);
    assert.ok(await page.$$eval('.pf-stats button',els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)));
    assert.ok(await page.$$eval('.pf-primary',els=>els.every(el=>getComputedStyle(el).color!==getComputedStyle(el).backgroundColor)));
}
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        const errors=[];
        page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
        await loadShell(page);
        const body=()=>page.$eval('#performanceCenter',el=>el.innerText);
        const calls=()=>page.evaluate(()=>calls.saved);
        const tab=k=>page.evaluate(k=>performanceCenter.tab(k),k);
        const open=i=>page.evaluate(i=>performanceCenter.open('item',i),i);
        const submit=async act=>{
            await page.$eval('#pfDialog button[value="'+act+'"]',el=>el.click());
            await page.waitForSelector('#pfDialog',{hidden:true,timeout:3000});
        };
        await setup(page,'MANAGER');
        assert.doesNotMatch(await body(),/Outside team|Private notes/);
        assert.deepEqual(await page.evaluate(()=>calls.read[0]),['goals',['me','direct']]);
        await capture(page,'manager-en');
        await page.select('#pfPerson','direct');
        assert.doesNotMatch(await page.$eval('#pfRows',el=>el.innerText),/Dana Ali/);
        await page.select('#pfFilter','OVERDUE');
        assert.equal(await page.$$eval('.pf-list article',els=>els.length),1);
        await page.click('.pf-tools .pf-primary');
        await page.type('#pfDialog [name=title]','Finish onboarding');
        await page.type('#pfDialog [name=value]','12');
        await page.type('#pfDialog [name=unit]','cases');
        await page.$eval('#pfDialog [name=due]',el=>el.value=el.min);
        await submit('goal');
        assert.deepEqual((await calls())[0].slice(0,2),['goal','direct']);
        await tab('reviews');
        await page.click('.pf-tools .pf-primary');
        await page.select('#pfDialog select[name=rating]','4');
        await page.type('#pfDialog textarea','Progress');
        await submit('draft');
        assert.equal((await calls()).at(-1)[0],'draft');
        await page.click('.pf-list button');
        assert.equal(await page.$eval('#pfDialog [value=publish]',el=>el.disabled),true);
        await page.click('#pfDialog [name=confirm]');
        await submit('publish');
        assert.equal((await calls()).at(-1)[2].id,'r1');
        await tab('learning');
        await page.click('.pf-tools .pf-primary');
        await page.type('#pfDialog [name=title]','Service basics');
        await page.click('#pfDialog input[type=checkbox]');
        await page.$eval('#pfDialog [name=due]',el=>el.value=el.min);
        await submit('assign');
        assert.equal((await calls()).at(-1)[2].required,true);
        await page.select('#pfPerson','');
        await tab('report');
        assert.match(await body(),/45 \/ 100/);
        assert.doesNotMatch(await body(),/Omar Ali/);
        await capture(page,'report-en');
        const exported=await page.evaluate(()=>{
            let rows;
            XLSX.writeFile=b=>{rows=XLSX.utils.sheet_to_json(b.Sheets.Performance);};
            performanceCenter.download();
            return rows;
        });
        assert.equal(exported.length,2);
        assert.doesNotMatch(JSON.stringify(exported),/Private notes|Good progress/);
        const print=await page.evaluate(()=>{
            let contents;
            const original=window.printWithLetterhead;
            window.printWithLetterhead=(_,html)=>{contents=html;};
            performanceCenter.print();
            window.printWithLetterhead=original;
            return contents;
        });
        assert.match(print,/Amal Said/);
        assert.doesNotMatch(print,/Private notes|Good progress|Omar Ali/);
        await setup(page,'EMPLOYEE','ar',390);
        await capture(page,'employee-ar');
        assert.equal(await page.$('#pfPerson'),null);
        await page.$eval('.pf-list button',el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.click('.pf-list button');
        await page.$eval('#pfDialog input[name=value]',el=>el.value='28');
        await submit('progress');
        assert.equal((await calls()).at(-1)[2].value,'28');
        await page.evaluate(()=>renderView('appraisals_beta',true));
        assert.doesNotMatch(await body(),/Hidden draft|Private notes|Outside team/);
        assert.equal(await page.$('.pf-tools .pf-primary'),null);
        await open(0);
        await capture(page,'review-ar');
        await page.type('#pfDialog textarea','Thank you');
        await submit('acknowledge');
        assert.equal((await calls()).at(-1)[2].notes,'Thank you');
        await page.evaluate(()=>renderView('lms_beta',true));
        await open(0);
        await submit('start');
        await open(0);
        await submit('complete');
        assert.equal((await calls()).at(-1)[2].revision,1);
        await page.evaluate(async()=>{
            window.appUserPermissions=['performance'];
            calls.read=[];
            await renderView('performance',true);
        });
        assert.deepEqual(await page.evaluate(()=>calls.read.map(c=>c[0])),['goals','tasks']);
        await page.evaluate(async()=>{
            fixture.goals[1].title='<img src=x onerror="throw Error()">';
            db.savePerformanceAction=async()=>false;
            await renderView('performance',true);
        });
        assert.equal(await page.$('#pfRows img'),null);
        await open(0);
        await page.click('#pfDialog [value=progress]');
        assert.ok(await page.$eval('#pfError',el=>el.innerText.length>0));
        await page.evaluate(()=>performanceCenter.close());
        await page.evaluate(async()=>{
            db.fetchPerformanceRows=async()=>null;
            await renderView('performance',true);
        });
        assert.equal(await page.$('#pfSearch'),null);
        await setup(page,'ADMIN','en',320);
        await tab('report');
        await capture(page,'report-compact');
        await page.evaluate(async()=>{
            db.fetchPerformanceRows=async kind=>kind==='reviews'?new Promise(resolve=>{window.finish=resolve;}):{rows:[]};
            const pending=performanceCenter.render('performance');
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
            clearSessionViewState();
            finish({rows:fixture.reviews});
            await pending;
        });
        assert.equal(await page.$('#pfDialog,#performanceCenter'),null);
        assert.deepEqual(errors,[]);
        console.log('Performance scope, KPI updates, review privacy, feedback, training, reporting, RTL and session checks passed');
    } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
