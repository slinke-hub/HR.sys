const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const puppeteer=require('puppeteer');
const {root,loadShell}=require('./web-shell-fixture.cjs');

async function setup(page,lang,width){
    await page.setViewport({width,height:width<500?844:880});
    await page.evaluate(async lang=>{
        clearSessionViewState();
        currentUser={id:'me'};
        currentUserRole='EMPLOYEE';
        currentUserProfile={id:'me',role:'EMPLOYEE',full_name:'Dana Ali',display_name_ar:'دانا علي',is_active:true};
        currentLang=window.currentLang=lang;
        const ar=lang==='ar',html=document.documentElement;
        html.lang=lang;
        html.dir=ar?'rtl':'ltr';
        html.dataset.theme=ar?'dark':'light';
        document.body.classList.remove('login-screen');
        document.querySelector('.topbar').style.display='flex';
        document.querySelector('.sidebar').style.display='';
        updateTranslations();
        updateTopbarProfile(currentUserProfile);
        window.appUserPermissions=['dashboard','requests','time','notifications','tasks','leave','documents'];
        window.appUserDisabledFeatures=[];
        window.appUserDisabledPages=[];
        window.appRolePermissionsCache=[];
        await updateSidebarVisibility();
        window.logCalls={list:0,count:0,read:[],bulk:0};
        const make=(id,event_type,message,url,options={})=>({
            id,event_type,message,user_id:'me',is_read:false,created_at:new Date(Date.now()-Number(id)*3600000).toISOString(),
            metadata:{},action_url:url,...options
        });
        window.records=[
            make('1','request_approved','Your leave request has been approved.','/?view=requests&request=req1'),
            make('2','task_comment',ar?'تمت إضافة تعليق على مهمة مراجعة خطة التدريب':'New comment on Training plan','/?view=tasks&task=t1',
                {task_id:'t1',metadata:{actor_name:ar?'سارة':'Sara',comment_text:ar?'يرجى مراجعة المواعيد الجديدة.':'Please check the updated dates.'}}),
            make('3','document_expiry',ar?'اقترب موعد انتهاء مستندك':'A document is due for renewal','/?view=documents',{is_read:true}),
            make('4','payroll_released',ar?'صدرت قسيمة الراتب':'Your payslip is available','/?view=payroll'),
            make('5','task_status_changed',ar?'تم تحديث حالة المهمة':'Task status updated','/?view=tasks&task=t2',{task_id:'t2',is_read:true,metadata:{from_status:'todo',to_status:'completed'}}),
            make('6','other',ar?'تم تحديث التقويم':'Team calendar updated',null,{is_read:true})
        ];
        db.fetchNotifications=async options=>{
            logCalls.list++;
            return structuredClone(records.filter(r=>!options?.unreadOnly||!r.is_read).slice(0,options?.limit||20));
        };
        db.getUnreadNotificationCount=async()=>{logCalls.count++;return records.filter(r=>!r.is_read).length;};
        db.markNotificationRead=async id=>{logCalls.read.push(id);records.find(n=>n.id===id).is_read=true;return {success:true};};
        db.markNotificationsRead=async()=>{logCalls.bulk++;records.forEach(n=>n.is_read=true);return {success:true};};
        db.fetchMyRequestStatuses=async()=>[{request_id:'req1',created_at:new Date().toISOString(),source_table:'leave_requests',request_status:'APPROVED',request_type:'Leave',request_details:'Annual Leave'}];
        await renderView('requests');
        await pollNotifications({playSound:false});
        document.getElementById('toast-container')?.replaceChildren();
    },lang);
}
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage(),errors=[];
        page.setDefaultTimeout(6000);
        page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
        await loadShell(page);
        const capture=async name=>{
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            if(process.env.INBOX_SCREENSHOTS){
                fs.mkdirSync(path.join(root,'outputs'),{recursive:true});
                await page.screenshot({path:path.join(root,'outputs','inbox-'+name+'.png')});
            }
        };
        const calls=()=>page.evaluate(()=>logCalls);
        const bell='#headerNotificationsButton';
        await setup(page,'en',1280);
        const center=async()=>{await page.click('[data-in-action="center"]');await page.waitForSelector('#inSearch');};
        const clickRow=(id,action)=>page.click(`#inList [data-note="${id}"] [data-in-action="${action}"]`);
        const count=()=>page.$eval('.notification-badge',b=>b.textContent);
        const fits=async()=>assert.deepEqual(await page.$$eval('.topbar,.in-row,.in-group>summary,.in-head,.in-controls,.sidebar-nav>.nav-item,#notificationCenter,#notificationsDropdown,#myRequests',
            els=>els.filter(e=>e.clientWidth&&(e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().left< -1||e.getBoundingClientRect().right>innerWidth+1))
                .map(e=>[e.id,e.className,e.clientWidth,e.scrollWidth])),[]);
        assert.equal(await count(),'3');
        await page.evaluate(()=>openMobileNavigation(document.getElementById('appNavigationToggle')));
        await page.waitForSelector('#navigationPages [data-view="notifications"]');
        await page.evaluate(()=>closeMobileNavigation({restoreFocus:false}));
        await page.waitForSelector('#appNavigationDrawerOverlay',{hidden:true});
        await page.click(bell);
        await page.waitForSelector('#notificationsDropdown .in-row');
        const summary=(id,root='#inList')=>root+' [data-in-group="'+id+'"] > summary';
        const previewTasks=summary('tasks','#notificationsDropdown');
        const groupIds=root=>page.$$eval(root+' [data-in-group]',els=>els.map(e=>e.dataset.inGroup));
        const openGroup=selector=>page.$eval(selector,e=>e.parentElement.open);
        assert.deepEqual(await groupIds('#notificationsDropdown'),['requests','tasks','documents','payroll','other']);
        assert.equal(await openGroup(previewTasks),false);
        assert.equal(await page.$eval(previewTasks+' .in-group-total',el=>el.textContent),'2');
        assert.equal(await page.$eval(previewTasks+' .in-dot',el=>el.textContent),'1 unread');
        assert.match(await page.$eval(previewTasks+' .in-group-latest',el=>el.textContent),/Training plan/);
        await capture('01-preview');
        await page.focus(previewTasks);
        await page.keyboard.press('Enter');
        assert.equal(await openGroup(previewTasks),true);
        assert.deepEqual(await page.$$eval('#notificationsDropdown details[open] [data-note]',es=>es.map(e=>e.dataset.note)),['2','5']);
        await page.evaluate(async()=>{
            records[1].message='Updated <img src=x> task';
            await pollNotifications({playSound:false});
        });
        assert.equal(await openGroup(previewTasks),true);
        assert.equal(await page.$eval(previewTasks,el=>el===document.activeElement),true);
        assert.equal(await page.$(previewTasks+' img'),null);
        await page.keyboard.press('Space');
        assert.equal(await openGroup(previewTasks),false);
        await page.click(previewTasks);
        await page.evaluate(async()=>{
            records[1].message='New comment on Training plan';
            await pollNotifications({playSound:false});
        });
        assert.equal(await openGroup(previewTasks),true);
        assert.deepEqual((await calls()).read,[]);
        assert.equal(await count(),'3');
        assert.equal((await calls()).bulk,0);
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'headerNotificationsButton');
        await page.click(bell);
        assert.equal(await openGroup(previewTasks),false);
        await center();
        assert.equal((await page.$$('#inList details[open]')).length,0);
        assert.equal((await groupIds('#inList')).length,5);
        await capture('02-center');
        await fits();
        assert.equal(await page.$$eval('#inList .in-new',els=>els.length),3);
        assert.equal(await page.$('#inList [data-note="4"] [data-in-action="open"]'),null);
        await page.type('#inSearch','Sara');
        assert.equal(await openGroup(summary('tasks')),true);
        assert.equal((await page.$$('#inList .in-row')).length,1);
        await page.$eval('#inSearch',el=>{el.value='';el.dispatchEvent(new Event('input',{bubbles:true}));});
        assert.equal(await openGroup(summary('tasks')),false);
        await page.click(summary('tasks'));
        await capture('06-expanded');
        await clickRow('2','read');
        assert.equal(await count(),'2');
        assert.equal(await openGroup(summary('tasks')),true);
        assert.equal(await page.$(summary('tasks')+' .in-dot'),null);
        await page.click('[data-filter="unread"]');
        assert.equal((await page.$$('#inList .in-row')).length,2);
        assert.deepEqual(await groupIds('#inList'),['requests','payroll']);
        await page.click(summary('requests'));
        await clickRow('1','open');
        await page.waitForSelector('#request-row-req1.request-row-highlight');
        await capture('03-request');
        assert.deepEqual((await calls()).read,['2','1']);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'request-row-req1');
        assert.equal(await count(),'1');
        assert.equal(await page.evaluate(()=>viewHTMLCache.notifications),undefined);
        await setup(page,'ar',375);
        await page.click(bell);
        await capture('04-preview-ar');
        await fits();
        await center();
        await capture('05-center-ar');
        await fits();
        await page.setViewport({width:320,height:650});
        assert.equal(await page.$eval(summary('tasks')+' strong',el=>el.textContent),'المهام');
        await page.click(summary('requests'));
        await fits();
        await page.evaluate(()=>{db.markNotificationRead=async()=>({success:false});});
        await clickRow('1','read');
        assert.equal(await count(),'3');
        await page.evaluate(()=>document.getElementById('toast-container')?.replaceChildren());
        page.once('dialog',d=>d.dismiss());
        await page.click('#inAll');
        assert.equal((await calls()).bulk,0);
        page.once('dialog',d=>d.accept());
        await page.click('#inAll');
        assert.equal((await calls()).bulk,1);
        assert.equal(await count(),'0');
        await page.click('[data-filter="unread"]');
        assert.equal((await page.$$('#inList .in-row')).length,0);
        await setup(page,'en',1024);
        await page.evaluate(async()=>{
            const handlers={};
            const channel={on(type,filter,fn){handlers[filter.event]=fn;return this;},subscribe(){return this;}};
            window.supabaseClient={channel:()=>channel,removeChannel(){}};
            db.getMyNotificationSoundPreference=async()=>({success:true,enabled:false});
            await startNotificationsRealtime();
            for(let i=0;i<30;i++) handlers.UPDATE({});
        });
        const before=(await calls()).list;
        await page.waitForFunction(n=>logCalls.list>n,{},before);
        assert.equal((await calls()).list,before+1);
        await page.evaluate(()=>{stopNotificationsRealtime();delete window.supabaseClient;});
        await page.evaluate(async()=>{
            const start=logCalls.list;
            db.getUnreadNotificationCount=async()=>117;
            await Promise.all([pollNotifications(),pollNotifications(),pollNotifications()]);
            if (logCalls.list!==start+1) throw Error('Duplicate reads');
        });
        assert.equal(await count(),'99+');
        await page.evaluate(async()=>{
            const note=records[0];
            records=[
                {...note,id:'other-account',user_id:'other',message:'Hidden'},
                {...note,id:'expense',action_url:'/?view=expenses',event_type:'expense_sent'},
                {...note,id:'lead',action_url:'/?view=crm'},
                {...note,id:'client',action_url:'/?view=clients'},
                {...note,id:'project',action_url:'/?view=projects'},
                {...note,id:'command',action_url:'/?view=project-command-center'},
                ...records
            ];
            await renderView('notifications');
        });
        assert.deepEqual((await groupIds('#inList')).slice(0,3),['expenses','crm','projects']);
        assert.equal(await page.$('#inList [data-note="other-account"]'),null);
        for (const id of ['crm','projects']) {
            assert.equal(await page.$eval(summary(id)+' .in-group-total',el=>el.textContent),'2');
            assert.equal(await page.$eval(summary(id)+' .in-dot',el=>el.textContent),'2 unread');
        }
        await page.evaluate(async()=>{db.fetchNotifications=async()=>null;await renderView('notifications');});
        await page.waitForSelector('#notificationCenter [role=alert]');
        await page.evaluate(async()=>{
            db.fetchNotifications=()=>new Promise(r=>{window.reply=r;});
            const waiting=pollNotifications();
            clearSessionViewState();
            currentUser={id:'other'};
            reply(records);
            await waiting;
        });
        assert.equal(await page.evaluate(()=>notificationNavigationCache.size),0);
        assert.equal(await page.$('#notificationsDropdown .in-row'),null);
        await setup(page,'en',1280);
        await page.evaluate(async()=>{
            currentUserProfile.department_id='team';
            appRolePermissionsCache=[{role:'EMPLOYEE'},{role:'DEPT_team',disabled_features:['notifications']}];
            await updateSidebarVisibility();
        });
        assert.equal(await page.$eval(bell,e=>e.getClientRects().length),0);
        await setup(page,'en',1280);
        await page.evaluate(()=>{appUserDisabledFeatures=['notifications'];inbox.sync();});
        assert.equal(await page.$eval(bell,e=>e.getClientRects().length),0);
        await page.focus('.user-profile');
        await page.keyboard.press('Enter');
        assert.equal(await page.$eval('.user-profile',e=>e.getAttribute('aria-expanded')),'true');
        await page.keyboard.press('Escape');
        assert.equal(await page.$eval('.user-profile',e=>e.getAttribute('aria-expanded')),'false');
        for (const [lang,width] of [['en',1280],['ar',375]]) {
            await setup(page,lang,width);
            await page.evaluate(async()=>{
                records=[{...records[0],id:'batch',event_type:'task_follow_up_batch',
                    message:'Updates requested for 2 overdue tasks.',action_url:'/?view=tasks'}];
                window.requestedTasks=[
                    {id:'t1',title:'Check invoice <img src=x>',title_i18n:{ar:'مراجعة الفاتورة'},members:['me','two'],
                        version:'v1',due_date:'2026-12-01',step:'Verify totals',follow:'2026-12-22'},
                    {id:'t2',title:'Confirm delivery',title_i18n:{ar:'تأكيد التسليم'},members:['me'],
                        version:'v2',due_date:'2026-12-02',step:'Call supplier',follow:'2026-12-22'}
                ];
                window.supabaseClient={async rpc(name,args) {
                    if (name==='my_overdue_update_tasks' && args.p_notification==='batch') {
                        if (window.waitForTasks) return new Promise(resolve=>window.delayedList=resolve);
                        return {data:structuredClone(requestedTasks)};
                    }
                    if (name==='save_task_follow_up') {
                        logCalls.update=args;
                        requestedTasks=requestedTasks.filter(t=>t.id!==args.p_task);
                        return {data:'changed'};
                    }
                    throw Error('Unexpected RPC');
                }};
                await renderView('notifications');
            });
            await page.click(summary('tasks'));
            assert.equal(await count(),'1');
            assert.match(await page.$eval('#inList [data-in-action=open]',e=>e.textContent),lang==='ar'?/مطلوب تحديث/:/2 overdue tasks/);
            await clickRow('batch','open');
            await page.waitForSelector('#fuInbox details');
            assert.deepEqual((await calls()).read,['batch']);
            assert.equal(await page.$$eval('#fuInbox details',es=>es.length),2);
            assert.equal(await page.$('#fuInbox img'),null);
            await page.click('#fuInbox summary');
            assert.equal(await page.$eval('#fuInbox',e=>e.scrollWidth>e.clientWidth),false);
            await page.type('#fuInbox details[open] textarea','Ready');
            if (process.env.REPORT_CAPTURE) await page.screenshot({path:'tmp/follow-inbox-'+lang+'.png'});
            await page.click('#fuInbox details[open] [type=submit]');
            await page.waitForFunction(()=>document.querySelectorAll('#fuInbox details').length===1);
            assert.deepEqual((await calls()).update,{p_task:'t1',p_version:'v1',p_members:['me','two'],
                p_action:'reply',p_text:'Ready',p_date:null,p_reason:'none'});
            await page.click('#fuInbox > button');
            await page.waitForSelector('#fuInbox',{hidden:true});
            await clickRow('batch','open');
            await page.waitForSelector('#fuInbox details');
            assert.equal(await page.$$eval('#fuInbox details',es=>es.length),1);
            await page.keyboard.press('Escape');
            await page.waitForSelector('#fuInbox',{hidden:true});
            await page.evaluate(()=>window.waitForTasks=true);
            await clickRow('batch','open');
            await page.waitForFunction(()=>!!window.delayedList);
            await page.evaluate(()=>{clearSessionViewState();delayedList({data:requestedTasks});delete window.waitForTasks;});
            assert.equal(await page.$('#fuInbox'),null);
        }
        assert.deepEqual(errors,[]);
        console.log('Inbox, access, cross-module navigation, badge, keyboard, mobile and RTL passed');
    } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
