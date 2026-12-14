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
        window.appUserPermissions=['dashboard','ats_beta'];
        window.appUserDisabledFeatures=[];
        await updateSidebarVisibility();
        window.hiringCalls={reads:[],details:[],writes:[],accounts:0};
        const day=n=>getRiyadhDateISO(new Date(Date.now()+n*86400000));
        const applicant=(id,first_name,last_name,status,extra={})=>({
            id,job_id:'analyst',first_name,last_name,status,created_at:day(-Number(id)),revision:0,onboarding:[],...extra
        });
        window.hiringData={
            jobs:[{id:'analyst',title:ar?'محلل بيانات':'Data analyst',status:'OPEN',recruiter_id:'me',closing_date:day(15),revision:0},
                {id:'other',title:ar?'أخصائي تسويق':'Marketing specialist',status:'OPEN',recruiter_id:'other',revision:1}],
            candidates:[
                applicant('1',ar?'أمل':'Amal',ar?'سعيد':'Said','APPLIED'),
                applicant('2',ar?'يوسف':'Yousef',ar?'علي':'Ali','SCREENING'),
                applicant('3',ar?'ريم':'Reem',ar?'فهد':'Fahad','INTERVIEW',{interview_at:day(2)+'T10:00:00Z'}),
                applicant('4',ar?'سارة':'Sarah',ar?'حسن':'Hasan','INTERVIEW',
                    {interview_at:day(-1)+'T10:00:00Z',rating:4,requested_by:'other',evaluated_by:'other',approval:'PENDING'}),
                applicant('5',ar?'ليان':'Layan',ar?'عادل':'Adel','HIRED',{job_id:'other',start_date:day(8),onboarding:['contract']}),
                applicant('6',ar?'عمر':'Omar',ar?'وليد':'Waleed','OFFERED',{job_id:'other',approval:'APPROVED'})
            ]
        };
        Object.assign(db,{
            fetchDepartments:async()=>[{id:'it',name:'IT'}],
            fetchRecruitment:async(...args)=>{hiringCalls.reads.push(args);return structuredClone(hiringData);},
            fetchRecruitmentDetails:async(...args)=>{
                hiringCalls.details.push(args);
                return {email:'example@example.test',phone:'100',interview_location:'Office',
                    assessment:args[0]==='4'?'Evidence reviewed':null};
            },
            saveRecruitmentAction:async(a,p)=>{
                hiringCalls.writes.push([a,p]);
                const c=hiringData.candidates.find(v=>v.id===p.id);
                if (c) {
                    c.revision++;
                    if (a==='approve') c.approval='APPROVED';
                    if (a==='screen') c.status='SCREENING';
                    if (a==='evaluate') Object.assign(c,{rating:Number(p.rating),evaluated_by:'me',approval:null});
                    if (a==='request') Object.assign(c,{requested_by:'me',approval:'PENDING'});
                    if (a==='schedule') Object.assign(c,{status:'INTERVIEW',interview_at:p.interview_at});
                    if (a==='offer') c.status='OFFERED';
                    if (a==='hire') Object.assign(c,{status:'HIRED',start_date:p.start_date});
                    if (a==='check') c.onboarding=p.done?[...c.onboarding,p.step]:c.onboarding.filter(k=>k!==p.step);
                }
                return {success:true,id:p.id||'new'};
            },
            createUser:async()=>{hiringCalls.accounts++;return {error:{}};}
        });
        await renderView('ats_beta',true);
    },role,lang,title);
    assert.ok(await page.$(role==='EMPLOYEE'?'.rc-notice':'#recruitmentDesk'),await page.evaluate(()=>document.body.innerText.slice(-400)));
    assert.equal(await page.evaluate(()=>window.viewHTMLCache.ats_beta),undefined);
}
async function capture(page,name) {
    await page.evaluate(()=>document.getElementById('toast-container')?.replaceChildren());
    if(process.env.RECRUITMENT_SCREENSHOTS) {
        fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
        await page.screenshot({path:path.join(root,'outputs','recruitment-'+name+'.png')});
    }
    assert.ok(await page.$$eval('#recruitmentDesk,.rc-stats button,#rcDialog,.rc-panel',els=>els.every(e=>e.scrollWidth<=e.clientWidth+1)));
}
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        page.setDefaultTimeout(6000);
        const errors=[];
        page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
        await loadShell(page);
        const body=()=>page.$eval('#recruitmentDesk',el=>el.innerText);
        const calls=()=>page.evaluate(()=>hiringCalls);
        const tab=k=>page.evaluate(k=>recruitmentDesk.tab(k),k);
        const open=(kind,index)=>page.evaluate((kind,i)=>recruitmentDesk.open(kind,i),kind,index);
        const choose=action=>page.evaluate(a=>recruitmentDesk.choose(a),action);
        const submit=async ()=>{
            await page.click('#rcDialog [type=submit]');
            await page.waitForSelector('#rcDialog',{hidden:true});
        };
        await setup(page);
        assert.deepEqual((await calls()).reads,[['company','me']]);
        assert.equal((await calls()).details.length,0);
        assert.doesNotMatch(await body(),/example@example|Evidence reviewed/);
        await capture(page,'admin-en');
        await page.type('#rcFind','Reem');
        assert.equal(await page.$$eval('.rc-list article',el=>el.length),1);
        await tab('jobs');
        await open('create');
        await page.type('#rcDialog [name=title]','Designer');
        await page.select('#rcDialog [name=department_id]','it');
        await submit();
        assert.equal((await calls()).writes.at(-1)[1].status,'DRAFT');
        await open('apply');
        await page.select('#rcDialog [name=job_id]','analyst');
        for (const [field,value] of [['first_name','Ali'],['last_name','Ahmed'],['email','ali@example.test']])
            await page.type('#rcDialog [name='+field+']',value);
        await submit();
        assert.equal((await calls()).writes.at(-1)[0],'apply');
        await page.click('.rc-list button');
        await page.waitForSelector('#rcDialog .rc-info');
        await choose('screen');
        await submit();
        await open('candidate',1);
        await choose('schedule');
        const date=await page.$eval('[name=interview_at]',el=>{
            el.value=getRiyadhDateISO(new Date(Date.now()+172800000))+'T11:15';
            return el.value.slice(0,10);
        });
        await page.type('#rcDialog textarea','Meeting room');
        await submit();
        assert.equal((await calls()).writes.at(-1)[1].interview_at,date+'T08:15:00.000Z');
        await tab('approvals');
        await open('candidate',3);
        await choose('approve');
        await submit();
        await open('candidate',3);
        await choose('offer');
        await submit();
        await open('candidate',3);
        await choose('hire');
        await page.$eval('[name=start_date]',el=>el.value=getRiyadhDateISO());
        await submit();
        assert.equal((await calls()).accounts,0);
        await open('candidate',3);
        await page.click('#rcDialog [type=checkbox]');
        await page.waitForFunction(()=>document.querySelector('#rcDialog h3')?.innerText.includes('1 / 5'));
        assert.equal((await calls()).writes.at(-1)[1].revision,3);
        await page.click('#rcDialog [type=checkbox]');
        await choose('account');
        assert.equal(await page.$eval('#newEmail',el=>el.value),'example@example.test');
        assert.equal(await page.$eval('#newFullName',el=>el.value),'Sarah Hasan');
        assert.equal(await page.$eval('#newPassword',el=>el.value),'');
        await page.evaluate(()=>closeAddUserModal());
        assert.equal(await page.$eval('#newEmail',el=>el.value),'');
        assert.equal((await calls()).accounts,0);
        await tab('report');
        await capture(page,'analytics-en');
        const report=await page.evaluate(()=>{
            let rows;
            XLSX.writeFile=b=>{rows=XLSX.utils.sheet_to_json(b.Sheets.Recruitment);};
            recruitmentDesk.download();
            return rows;
        });
        assert.equal(report[0].Hired,1);
        assert.doesNotMatch(JSON.stringify(report),/Amal|Sarah|example@test|Evidence reviewed/);
        await setup(page,'HR_MANAGER','ar',390);
        await capture(page,'dashboard-ar');
        await tab('onboarding');
        await open('candidate',4);
        await capture(page,'checklist-ar');
        assert.equal(await page.$eval('#rcDialog .rc-HIRED',el=>getComputedStyle(el).color),'rgb(18, 99, 67)');
        assert.equal(await page.$('#rcDialog .rc-checks + button'),null);
        await page.evaluate(()=>recruitmentDesk.dismiss());
        await page.waitForSelector('#rcDialog',{hidden:true});
        await setup(page,'MANAGER','en',320);
        assert.deepEqual((await calls()).reads,[['own','me']]);
        assert.doesNotMatch(await body(),/Marketing specialist|Layan/);
        await capture(page,'manager-compact');
        await open('candidate',3);
        await choose('approve');
        assert.equal(await page.$('#rcDialog form'),null);
        await page.evaluate(()=>clearSessionViewState());
        assert.equal(await page.$('#rcDialog,#recruitmentDesk'),null);
        await setup(page,'HR_MANAGER');
        await page.evaluate(async()=>{
            hiringData.candidates[2].interview_at=new Date(Date.now()-3600000).toISOString();
            await recruitmentDesk.refresh();
        });
        await open('candidate',2);
        await choose('evaluate');
        await page.select('#rcDialog [name=rating]','4');
        await page.type('#rcDialog textarea','Examples reviewed');
        await submit();
        await open('candidate',2);
        await choose('request');
        await submit();
        assert.equal((await calls()).writes.at(-1)[0],'request');
        await open('candidate',2);
        await choose('approve');
        assert.equal(await page.$('#rcDialog form'),null);
        await page.evaluate(()=>recruitmentDesk.dismiss());
        await page.waitForSelector('#rcDialog',{hidden:true});
        await open('candidate',4);
        await page.evaluate(()=>{db.saveRecruitmentAction=async()=>({success:false,reason:'stale'});});
        await page.click('#rcDialog [type=checkbox]');
        assert.equal(await page.$eval('#rcDialog [type=checkbox]',el=>el.checked),false);
        assert.match(await page.$eval('#rcError',e=>e.textContent),/refresh/);
        await setup(page,'EMPLOYEE');
        assert.equal((await calls()).reads.length,0);
        assert.equal(await page.$('#rcJob'),null);
        await setup(page,'ADMIN');
        await page.evaluate(async()=>{
            db.fetchRecruitmentDetails=()=>new Promise(resolve=>{window.finish=resolve;});
            const pending=recruitmentDesk.open('candidate',0);
            clearSessionViewState();
            finish({email:'private@example.test'});
            await pending;
        });
        assert.equal(await page.$('#rcDialog,#recruitmentDesk'),null);
        assert.deepEqual(errors,[]);
        console.log('Recruitment intake, access, scheduling, approvals, checklist, account handoff, analytics, RTL and sessions passed');
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
