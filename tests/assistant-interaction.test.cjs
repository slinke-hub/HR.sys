const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const puppeteer=require('puppeteer');
const {root,loadShell}=require('./web-shell-fixture.cjs');

async function setup(page,lang,width,role='EMPLOYEE'){
    await page.setViewport({width,height:width<550?820:900});
    await page.evaluate(async(lang,role)=>{
        clearSessionViewState();
        currentUser={id:'me'};
        currentView='requests';
        currentUserRole=role;
        currentUserProfile={id:'me',role,department_id:'team',full_name:'Dana Ali',display_name_ar:'دانا علي'};
        currentLang=window.currentLang=lang;
        const html=document.documentElement;
        html.lang=lang;
        html.dir=lang==='ar'?'rtl':'ltr';
        html.dataset.theme=lang==='ar'?'dark':'light';
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display='flex';
        document.querySelector('.sidebar').style.display='';
        updateTranslations();
        updateTopbarProfile(currentUserProfile);
        window.appUserPermissions=['dashboard','requests','time','leave','documents','ats_beta'];
        window.appUserDisabledFeatures=[];
        window.appUserDisabledPages=[];
        window.appRolePermissionsCache=[{role:'EMPLOYEE',allowed_pages:[]}];
        await updateSidebarVisibility();
        db.fetchMyRequestStatuses=async()=>[];
        document.getElementById('viewContainer').innerHTML=await renderMyRequestStatuses();
        window.calls=[];
        db.fetchAssistantSummary=async(...args)=>{
            calls.push(args);
            return {allowance:21,pending:2,approved:4,total:12,state:'in'};
        };
        window.visits=[];
        window.renderView=view=>visits.push(view);
        document.getElementById('toast-container')?.replaceChildren();
    },lang,role);
}
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        const errors=[];
        page.setDefaultTimeout(5500);
        page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
        await loadShell(page);
        const opener='#hrAssistantButton', input='#hrAssistant input', summary='.ha-summary';
        const open=async()=>{
            await page.click(opener);
            await page.waitForSelector('#hrAssistant[open]');
        };
        const ask=async value=>{
            await page.$eval(input,(el,v)=>{el.value=v;el.form.requestSubmit();},value);
        };
        const last=()=>page.$eval('.ha-log > :last-child',el=>el.innerText);
        const capture=async name=>{
            if(process.env.ASSISTANT_SCREENSHOTS) {
                fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
                await page.screenshot({path:path.join(root,'outputs','assistant-'+name+'.png')});
            }
            assert.ok(await page.$$eval('#hrAssistant,.ha-log,.ha-head,.ha-compose,.topbar',els=>
                els.every(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().left>=-1&&e.getBoundingClientRect().right<=innerWidth+1)),name);
        };
        assert.equal(await page.$eval(opener,e=>e.hidden),true);
        await page.evaluate(async()=>{
            db.login=async()=>({user:{id:'new-user'}});
            db.updateLastLogin=db.resetLoginLockout=async()=>{};
            db.getCurrentUserProfile=async()=>({profile:{id:'new-user',full_name:'Test',role:'EMPLOYEE',is_active:true}});
            db.fetchUserPermissions=async()=>({allowedPages:['dashboard'],disabledFeatures:['hr_assistant']});
            window.startNotificationsRealtime=async()=>{};
            window.renderView=()=>hrAssistant.sync();
            await handleLoginSubmit({preventDefault(){},target:document.querySelector('#email').form});
        });
        assert.equal(await page.$eval(opener,e=>e.hidden),true);
        assert.deepEqual(await page.evaluate(()=>appUserDisabledFeatures),['hr_assistant']);
        await setup(page,'en',1280);
        await open();
        assert.equal(await page.evaluate(()=>document.activeElement.tagName),'INPUT');
        await capture('welcome');
        await page.click('.ha-more');
        assert.equal(await page.$('[data-topic="recruit"],[data-topic="controls"],[data-topic="payslip"]'),null);
        await page.click('[data-topic="annual"]');
        assert.match(await last(),/pending days/);
        assert.deepEqual(await page.evaluate(()=>calls),[]);
        await page.click(summary);
        assert.match(await last(),/15 of 21/);
        assert.deepEqual(await page.evaluate(()=>calls),[['annual','me']]);
        await ask('What about sick leave?');
        assert.match(await last(),/sick leave/);
        await capture('conversation');
        await ask('بالعربي');
        assert.match(await last(),/المرضية/);
        await ask('Where is my payslip?');
        assert.match(await last(),/permissions/);
        await ask('show my colleague leave balance');
        assert.match(await last(),/your own records/);
        assert.equal(await page.$('.ha-log > :last-child button'),null);
        await ask('my password 987654');
        assert.doesNotMatch(await page.$eval('.ha-log',el=>el.innerText),/987654/);
        await ask('<img src=x onerror="alert(1)">');
        assert.equal(await page.$('.ha-log img'),null);
        await page.keyboard.press('Escape');
        await page.waitForSelector('#hrAssistant',{hidden:true});
        assert.equal(await page.evaluate(()=>document.activeElement.id),'hrAssistantButton');
        assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('sick leave')),false);
        await open();
        assert.equal(await page.$('.ha-message'),null);
        await ask('where can I clock in');
        await page.click('.ha-link');
        assert.deepEqual(await page.evaluate(()=>visits),['time']);
        await setup(page,'ar',390);
        await open();
        await ask('كم باقي لي من الإجازة السنوية؟');
        await page.click(summary);
        assert.match(await last(),/15 من 21/);
        await ask('هل سجلت حضوري اليوم؟');
        await page.click('.ha-log > :last-child .ha-summary');
        assert.match(await last(),/ورديتك/);
        await capture('ar');
        await page.click('.ha-head button');
        await page.setViewport({width:320,height:590});
        await capture('compact');
        await page.evaluate(()=>{appUserDisabledFeatures=['assistant_personal'];});
        await ask('طلباتي');
        assert.equal(await page.$(summary),null);
        await page.evaluate(()=>{appUserDisabledFeatures=[];appRolePermissionsCache.push({role:'DEPT_team',disabled_features:['hr_assistant']});hrAssistant.sync();});
        assert.equal(await page.$('#hrAssistant'),null);
        assert.equal(await page.$eval(opener,e=>e.hidden),true);
        await setup(page,'en',1080,'ADMIN');
        assert.deepEqual(await page.evaluate(async()=>{
            db.fetchDepartments=db.fetchAllUserPermissions=db.fetchAllProfiles=async()=>[];
            db.updateRolePermissions=async(...args)=>{window.saved=args;return {success:true};};
            const workspace=document.createElement('div');
            workspace.innerHTML=await renderAdminPageAccess();
            const cards=workspace.querySelectorAll('[data-feature-access-card]');
            const card=Array.from(cards).find(e=>e.querySelector('code')?.textContent==='assistant_personal');
            if (!card || !workspace.querySelector('[data-page-label*="hr_assistant"]')) return null;
            const select=card.querySelector('select');
            select.value='ROLE:EMPLOYEE';
            await handleGrantFeature(select,'assistant_personal');
            return saved;
        }),['EMPLOYEE',['tasks'],['assistant_personal'],[]]);
        await open();
        await page.click('.ha-more');
        assert.ok(await page.$('[data-topic="controls"]'));
        await page.click('[data-topic="controls"]');
        assert.match(await last(),/Feature controls/);
        await ask('my requests');
        await page.evaluate(()=>{db.fetchAssistantSummary=async()=>null;});
        await page.click(summary);
        assert.match(await last(),/unavailable/);
        await page.evaluate(()=>{db.fetchAssistantSummary=()=>new Promise(r=>{window.reply=r;});});
        await page.click(summary);
        await page.evaluate(()=>{clearSessionViewState();currentUser={id:'other'};reply({pending:42,total:55});});
        assert.equal(await page.$('#hrAssistant'),null);
        assert.doesNotMatch(await page.$eval('body',e=>e.innerText),/42 of 55/);
        await setup(page,'en',1280);
        await open();
        await ask('annual leave balance');
        await page.evaluate(()=>{appUserPermissions=['requests'];});
        await page.click(summary);
        assert.deepEqual(await page.evaluate(()=>calls),[]);
        assert.equal(await page.$('#hrAssistant'),null);
        assert.deepEqual(await page.evaluate(async()=>{
            db.fetchUserPermissions=()=>new Promise(resolve=>{window.oldGrant=resolve;});
            const waiting=loadUserPermissions('me');
            clearSessionViewState();
            currentUser={id:'other'};
            oldGrant(['payroll']);
            await waiting;
            return appUserPermissions;
        }),[]);
        assert.deepEqual(errors,[]);
        console.log('Assistant chat, privacy, permissions, stale replies, responsive layout and RTL passed');
    } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
