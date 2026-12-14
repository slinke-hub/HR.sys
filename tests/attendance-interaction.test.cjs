const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const { root, loadShell } = require('./web-shell-fixture.cjs');

async function scenario(page, role, lang, width, mode = '') {
    await page.setViewport({width, height:width < 500 ? 870 : 980});
    await page.evaluate(async (role,lang,mode) => {
        attendanceLog.clear();
        const ar = lang === 'ar';
        currentUser = {id:'me',email:'test@example.test'};
        currentUserRole = role;
        currentLang = window.currentLang = lang;
        const html = document.documentElement;
        html.lang = lang;
        html.dir = ar ? 'rtl' : 'ltr';
        html.dataset.theme = ar ? 'dark' : 'light';
        if (innerWidth < 500) html.dataset.platform = 'android';
        else delete html.dataset.platform;
        document.body.classList.remove('login-screen');
        document.getElementById('toast-container')?.replaceChildren();
        document.querySelector('.topbar').style.display = 'flex';
        document.querySelector('.sidebar').style.display = '';
        const me = {id:'me', role, full_name:'Dana Ali', emp_index:1, display_name_ar:'دانا علي',
            job_title_en:mode === 'hr' ? 'HR MANAGER' : 'Designer', job_title:mode === 'hr' ? 'مدير الموارد البشرية' : 'Designer'};
        const other = {id:'other', full_name:'Amal Said', emp_index:2, display_name_ar:'أمل سعيد'};
        currentUserProfile = me;
        updateTranslations();
        updateTopbarProfile(me);
        window.appUserPermissions = ['time','dashboard'];
        window.appUserDisabledFeatures = mode === 'blocked' ? ['attendance_clock'] : [];
        await updateSidebarVisibility();

        const day = n => new Date(Date.parse(getRiyadhDateISO()) - n * 86400000).toISOString().slice(0,10);
        const date = (n,h) => day(n) + 'T' + h + ':00+03:00';
        const punches = [];
        window.logCalls = {ins:0,outs:0,photos:0,edit:[],read:[],directory:0};
        function add(id, employee_id, n, start, end, extra=0, auto=false) {
            const base = {attendance_id:id, attendance_date:day(n), employee_id, location:'24.7,46.6'};
            punches.push({...base, id:id+'-in', punch_type:'IN', punch_time:date(n,start)});
            if (end) punches.push({...base,id:id+'-out', punch_type:'OUT',punch_time:date(auto?n-1:n,end),
                clock_out_type:auto?'AUTO':'OFFICE',overtime_hours:extra,edited_by:extra?'me':null});
        }
        if (mode !== 'empty') {
            add('a','me',1,'08:00','17:30',1.5);
            add('b','other',1,'20:00','00:00',0,true);
            add('c','me',2,'08:00',null);
            add('d','other',3,'10:00','09:00');
            add('e','other',4,'08:00','16:00');
            if (mode === 'many') for (let i=5;i<=25;i++) add('old'+i,'me',i,'09:00','10:00');
        }
        window.testToday = null;
        if (mode === 'active') {
            window.testToday = {id:'now',employee_id:'me',date:day(0),clock_in_time:date(0,'00:00')};
            add('now','me',0,'00:00',null);
        }
        window.testDay = day(1);
        window.requestRequiredAttendanceLocation = async () => ({label:'24.7,46.6',latitude:24.7,longitude:46.6});
        Object.assign(db, {
            fetchTodayAttendance: async () => mode === 'offline' ? false : testToday,
            fetchTimePunches: async scope => { logCalls.read.push(scope); return mode === 'offline' ? null : punches; },
            fetchEmployeeDirectory: async () => { logCalls.directory++; return [me,other]; },
            clockIn: async employee_id => {
                logCalls.ins++;
                testToday = {id:'new', employee_id,date:day(0),clock_in_time:new Date().toISOString()};
                punches.push({id:'new-in',employee_id,attendance_id:'new',attendance_date:day(0),punch_time:testToday.clock_in_time,punch_type:'IN'});
                return {success:true,data:testToday};
            },
            clockOut: async (...args) => {
                logCalls.outs++;
                logCalls.outArgs = args;
                return new Promise(resolve => {
                    window.finishOut = success => {
                        if (success) {
                            testToday.clock_out_time = new Date().toISOString();
                            punches.push({id:'new-out',employee_id:'me',attendance_id:testToday.id,attendance_date:day(0),punch_time:testToday.clock_out_time,punch_type:'OUT'});
                        }
                        resolve({success,data:success?testToday:null});
                    };
                });
            },
            uploadAttendanceClockOutPhoto: async () => {logCalls.photos++;return {success:true,path:'synthetic.jpg'};},
            updateAttendancePunch: async (...args) => {logCalls.edit.push(args);return {success:true};}
        });
        await renderView('time',true);
        if (!document.querySelector('#attendanceWorkspace')) throw Error(document.querySelector('#viewContainer').innerText.slice(0,400));
    }, role,lang,mode);
}

async function check(page,name) {
    await page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations===1).forEach(a => a.finish()));
    if (process.env.ATTENDANCE_SCREENSHOTS) {
        fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
        await page.screenshot({path:path.join(root,'outputs','time-'+name+'.png')});
    }
    const problems = await page.$$eval('#attendanceWorkspace, #attendanceWorkspace :is(.card, table, td, input, select, button)', nodes =>
        nodes.filter(n => n.getClientRects().length && (n.getBoundingClientRect().right > innerWidth+1 || n.getBoundingClientRect().left < -1 ||
            (!n.matches('input,select') && n.scrollWidth > n.clientWidth+2))).map(n => [n.id || n.className,n.scrollWidth,n.clientWidth]));
    assert.deepEqual(problems,[],name + JSON.stringify(problems));
}

(async () => {
    const browser = await puppeteer.launch({headless:true});
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(5500);
        await page.emulateTimezone('America/New_York');
        const errors = [];
        page.on('pageerror',e => { errors.push(e.message); console.error(e.message); });
        await loadShell(page);
        const read = selector => page.$eval(selector,n=>n.textContent.trim());
        const count = () => read('[data-log-count]');
        const calls = () => page.evaluate(() => logCalls);
        const edit = '[data-punch="a-in"]';
        const reset = () => page.click('.shift-filters button');
        await scenario(page,'ADMIN','en',1366);
        await check(page,'admin-en');
        assert.equal(await count(),'5');
        assert.equal(await read('[data-log-hours]'),'21h 30m');
        assert.equal(await read('[data-log-extra]'),'1h 30m');
        assert.equal(await read('[data-log-review]'),'3');
        assert.deepEqual((await calls()).read,[null]);
        await page.click('[data-log-review]');
        assert.equal(await count(),'3');
        await reset();
        await page.type('#attendanceFilterName','MQ-٠٢');
        assert.equal(await count(),'3');
        await page.$eval('#attendanceFilterDate',el => {el.value=testDay;el.dispatchEvent(new Event('change'));});
        assert.equal(await count(),'1');
        assert.equal(await read('[data-log-hours]'),'4h 00m');
        assert.ok(await page.$('[data-shift="auto"]'));
        await reset();
        await page.select('#attendanceFilterState','overtime');
        await page.click(edit);
        const day = await page.evaluate(() => testDay);
        assert.equal(await page.$eval('#attendanceEditTime',el=>el.value),day+'T08:00');
        const submit = time => page.$eval('#attendanceEditTime',(el,time)=>{el.value=testDay+'T'+time;el.form.requestSubmit();},time);
        await submit('18:00');
        assert.equal((await calls()).edit.length,0);
        await submit('08:30');
        await page.waitForFunction(()=>logCalls.edit.length===1 && !document.querySelector('#attendanceEditModal.show'));
        assert.equal((await calls()).edit[0][2].punchTime,day+'T08:30+03:00');
        assert.equal(await count(),'1');
        await page.click(edit);
        await page.evaluate(()=>{db.updateAttendancePunch=async()=>({success:false,stale:true});});
        await submit('08:45');
        await page.waitForFunction(()=>document.querySelector('#toast-container')?.innerText.includes('Shift changed'));
        await scenario(page,'ADMIN','ar',390);
        await check(page,'admin-ar');
        await page.$eval('#shiftTable',table=>table.scrollIntoView({block:'start',behavior:'instant'}));
        await check(page,'records-ar');
        await page.click('[data-punch="b-out"]');
        assert.equal(await page.$eval('#attendanceEditClockOutType',el=>el.value),'AUTO');
        await page.click('#attendanceEditCancel');
        await page.evaluate(async () => {
            currentUserProfile.job_title_en = 'CEO';
            await updateSidebarVisibility();
        });
        assert.equal(await page.evaluate(()=>canCurrentUserAccessView('users')),false);
        assert.equal(await page.$eval('.sidebar-nav [data-view="users"]',el=>el.style.display),'none');
        assert.equal(await page.evaluate(()=>canCurrentUserAccessView('time')),true);
        await page.type('#attendanceFilterName','امل');
        assert.equal(await count(),'3');
        await scenario(page,'MANAGER','ar',768,'hr');
        assert.ok(await page.$('#attendanceFilterName'));
        assert.equal(await page.$('.shift-edit'),null);
        await check(page,'hr-ar');
        await scenario(page,'MANAGER','en',320,'blocked');
        await check(page,'manager-small');
        assert.equal(await page.$('#attendanceClockButton, #attendanceFilterName, .shift-edit'),null);
        assert.equal((await calls()).directory,0);
        assert.equal(await count(),'2');
        await scenario(page,'EMPLOYEE','en',1280,'many');
        assert.deepEqual((await calls()).read,['me']);
        assert.equal(await count(),'23');
        assert.equal((await page.$$('.attendance-record-row')).length,20);
        await page.click('[data-log-next]');
        assert.equal((await page.$$('.attendance-record-row')).length,3);
        await page.select('#attendanceFilterState','auto');
        assert.ok(await page.$eval('#attendanceNoFilterResults',el=>!el.hidden));
        await scenario(page,'EMPLOYEE','ar',390,'active');
        await check(page,'employee-ar');
        await page.evaluate(()=>{navigator.mediaDevices && Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true});});
        await page.click('#attendanceClockButton');
        await page.click('#officeLocationClockOutButton');
        await page.waitForFunction(()=>logCalls.outs===1);
        await page.evaluate(()=>{executeClockOut('OFFICE');finishOut(false);});
        assert.equal((await calls()).outs,1);
        assert.ok(await page.$('#clockOutModal.show'));
        await page.click('#orderLocationClockOutButton');
        await page.waitForSelector('#orderClockOutCameraModal.show');
        await page.click('#orderClockOutCameraModal .close-modal');
        assert.equal((await calls()).photos,0);
        await page.evaluate(()=>{requestOrderClockOutPhoto=async()=>new Blob(['fixture']);});
        await page.click('#orderLocationClockOutButton');
        await page.waitForFunction(()=>logCalls.outs===2);
        assert.equal((await calls()).outArgs[4].photoPath,'synthetic.jpg');
        await page.evaluate(()=>finishOut(true));
        await page.waitForSelector('#attendanceClockButton.btn-primary');
        await scenario(page,'EMPLOYEE','en',1280,'offline');
        assert.equal(await page.$('#attendanceClockButton, #shiftTable'),null);
        assert.ok(await page.$('.shift-log [role="alert"]'));
        await scenario(page,'EMPLOYEE','en',1280,'empty');
        assert.equal(await count(),'0');
        await page.evaluate(async()=>{
            const original = requestRequiredAttendanceLocation;
            requestRequiredAttendanceLocation=async()=>{throw {code:1};};
            await handleClockIn();
            requestRequiredAttendanceLocation=original;
        });
        assert.equal((await calls()).ins,0);
        await page.evaluate(()=>Promise.all([handleClockIn(),handleClockIn()]));
        assert.equal((await calls()).ins,1);
        assert.equal(await count(),'1');
        await page.click('#attendanceClockButton');
        await page.click('#officeLocationClockOutButton');
        await page.waitForFunction(()=>logCalls.outs===1);
        assert.equal(await page.$eval('#attendanceClockButton',el=>el.disabled),true);
        await page.evaluate(()=>finishOut(true));
        await page.waitForSelector('#attendanceClockButton.btn-primary');
        assert.ok(await page.$('[data-shift="closed"]'));
        await page.evaluate(async()=>{
            requestRequiredAttendanceLocation=()=>new Promise(resolve=>{window.locate=resolve;});
            const action=handleClockIn();
            clearSessionViewState();
            locate({label:'test'});
            await action;
        });
        assert.equal((await calls()).ins,1);
        assert.equal(await page.evaluate(()=>Object.keys(attendancePunchCache).length),0);
        assert.deepEqual(errors,[]);
        console.log('Attendance interaction, edit, session, permissions, responsive and RTL tests passed.');
    } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
