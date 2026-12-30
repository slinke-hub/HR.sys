// Run against the bundled web app. The fixture intercepts all requests locally.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const puppeteer=require('puppeteer');
const {root,loadShell}=require('./web-shell-fixture.cjs');

async function fixture(page,lang,role) {
  await page.evaluate(async(lang,role)=>{
    clearSessionViewState();
    currentLang=window.currentLang=lang;
    document.documentElement.lang=lang;
    document.documentElement.dir=lang==='ar'?'rtl':'ltr';
    document.documentElement.dataset.theme=lang==='ar'?'dark':'light';
    document.body.classList.remove('login-screen');
    currentUser={id:'me'};
    currentUserProfile={id:'me',role,is_active:true,full_name:'Sam Lane',display_name_ar:'سامي عادل',emp_index:2};
    currentUserRole=role;
    window.appUserPermissions=['performance','tasks','time','appraisals_beta','lms_beta'];
    window.appUserDisabledFeatures=[];
    const other={id:'two',full_name:'Lina Rose',display_name_ar:'لينا أحمد',emp_index:3,is_active:true,manager_id:'me'};
    const people=[currentUserProfile,other];
    const shift={date:'2026-07-01',clock_in_time:'2026-07-01T05:00Z',clock_out_time:'2026-07-01T13:30Z',employee_id:'two'};
    const task={created_at:'2026-06-30T21:00:00Z',assignee_id:'me',assignee_ids:['me','two'],priority:'high',
      title:'Prepare venue',title_i18n:{ar:'تجهيز الموقع'},due_date:'2026-07-01',status:'in_progress'};
    window.tables={
      attendance:[{...shift,id:1},{...shift,id:2,employee_id:'me',clock_out_time:'2026-07-01T21:00:00Z',clock_out_type:'AUTO'},
        {...shift,id:3,clock_out_time:null},{...shift,id:4,date:'2026-07-02'}],
      tasks:[{...task,id:1},{...task,id:2,title:'Test lighting',title_i18n:{ar:'اختبار الإضاءة'},assignee_ids:[],
        created_at:'2026-07-01T20:59:59.999Z',completed_at:'2026-07-01T20:59:59.999Z',status:'completed',archived_at:'2026-07-02'},
        {...task,id:3,status:'canceled',title:'Site visit',title_i18n:{ar:'زيارة الموقع'}},
        {...task,id:4,title:'OUTSIDE',created_at:'2026-07-01T21:00:00Z'},
        {...task,id:5,title:'RESTRICTED'}],
      performance_goals:[{id:1,employee_id:'me',status:'COMPLETED',due_date:'2026-07-01'}],
      employee_training:[{id:1,employee_id:'two',status:'IN_PROGRESS',due_date:'2026-07-01'}],
      performance_reviews:[{id:1,employee_id:'me',status:'ACKNOWLEDGED',published_at:task.created_at},
        {id:2,employee_id:'me',status:'DRAFT',published_at:task.created_at}],
      profiles:people
    };
    window.reads=[];
    window.mode='';
    window.checks=0;
    db.fetchPerformanceRows=async key=>({rows:key==='people'?people:[]});
    db.getCurrentUserProfile=async()=>{
      checks++;
      const deny=mode==='revoked'||(mode==='demoted'&&checks===2);
      return {user:currentUser,profile:deny?{...currentUserProfile,role:'EMPLOYEE'}:currentUserProfile};
    };
    window.supabaseClient={
      async rpc(name,args) {
        if(name!=='task_follow_up_state') throw Error('Unexpected operation');
        return {data:Object.fromEntries(args.p_ids.filter(id=>id!==5).map(id=>[id,{}]))};
      },
      from(table) {
        let rows=tables[table];
        const q={
          select(fields){reads.push([table,fields]);return q;},
          eq(f,v){rows=rows.filter(r=>r[f]===v);return q;},
          in(f,ids){rows=rows.filter(r=>ids.includes(r[f]));return table==='profiles'?{data:rows}:q;},
          gte(f,v){rows=rows.filter(r=>Date.parse(r[f])>=Date.parse(v));return q;},
          lte(f,v){rows=rows.filter(r=>Date.parse(r[f])<=Date.parse(v));return q;},
          lt(f,v){rows=rows.filter(r=>Date.parse(r[f])<Date.parse(v));return q;},
          order(){return q;},
          async range(start,end){
            if(mode==='error') return {error:'offline'};
            if(mode==='session') viewSessionEpoch++;
            return {count:rows.length+(mode==='changed'&&start>0?1:0),data:rows.slice(start,Math.min(end+1,start+2))};
          }
        };
        return q;
      }
    };
    if(!window.wired) {
      window.wired=true;
      const draw=CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText=function(...args){words.push(String(args[0]));
        if(/^\d+ \/ \d+$/.test(args[0]) && this.direction!=='ltr') words.push('REVERSED');
        return draw.apply(this,args);};
      const make=URL.createObjectURL.bind(URL);
      URL.createObjectURL=blob=>{window.saved=blob;return make(blob);};
      HTMLAnchorElement.prototype.click=function(){window.downloaded=this.download;};
    }
    window.words=[];
    await renderView('performance',true);
    performanceCenter.tab('report');
  },lang,role);
}
async function run(page,kind,mode='',person='',field='created_at') {
  return page.evaluate(async(kind,mode,person,field)=>{
    Object.assign(window,{mode,checks:0,reads:[],words:[],downloaded:null,saved:null});
    performanceCenter.person(person);
    const form=document.querySelector('#pfPdf');
    const el=form.elements;
    el.from.value='2026-07-01';
    el.to.value=mode==='invalid'?'2026-06-30':'2026-07-01';
    el.kind.value=kind;
    el.field.value=field;
    await performanceCenter.pdf();
    return {downloaded,words,reads,checks,status:form.querySelector('[role=status]').textContent,
      magic:saved?await saved.slice(0,8).text():null};
  },kind,mode,person,field);
}
(async()=>{
  const browser=await puppeteer.launch({headless:true});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await loadShell(page,path.join(root,'www-vercel'));
    for(const role of ['EMPLOYEE','MANAGER','SUPERVISOR']) {
      await fixture(page,'en',role);
      await page.evaluate(()=>performanceCenter.tab('full'));
      assert.equal(await page.$('#pfPdf'),null);
      await page.evaluate(()=>performanceCenter.pdf());
      assert.equal(await page.evaluate(()=>checks),0);
    }
    for(const lang of ['en','ar']) {
      await page.setViewport({width:lang==='en'?1366:375,height:960});
      await fixture(page,lang,'ADMIN');
      assert.ok(await page.$eval('#pfPdf',el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.ADMIN_PDF_SAMPLE) {
        const dir=path.join(root,'tmp/pdfs');
        fs.mkdirSync(dir,{recursive:true});
        await page.$eval('#pfPdf',el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await (await page.$('#pfPdf')).screenshot({path:path.join(dir,'form-'+lang+'.png')});
      }
      const all=await run(page,'all');
      assert.equal(all.magic,'%PDF-1.4',all.status);
      assert.equal(all.checks,2);
      assert.equal(all.downloaded,'HRsys-all-2026-07-01-2026-07-01.pdf');
      assert.ok(all.words.includes('24:30')&&all.words.includes('1 / 2')&&all.words.includes('50%'));
      assert.ok(all.words.includes(lang==='ar'?'اختبار الإضاءة':'Test lighting'));
      assert.ok(!all.words.some(w=>/OUTSIDE|RESTRICTED|DRAFT|REVERSED/.test(w)));
      assert.doesNotMatch(JSON.stringify(all.reads),/location|comments|rating|email/);
      if(process.env.ADMIN_PDF_SAMPLE) {
        const out=path.join(root,'output/pdf');
        fs.mkdirSync(out,{recursive:true});
        const bytes=await page.evaluate(async()=>Array.from(new Uint8Array(await saved.arrayBuffer())));
        fs.writeFileSync(path.join(out,'employee-report-'+lang+'.pdf'),Buffer.from(bytes));
      }
    }
    await fixture(page,'en','ADMIN');
    await page.select('#pfPdf [name=kind]','attendance');
    assert.ok(await page.$eval('#pfPdf [name=field]',el=>el.disabled));
    await page.evaluate(()=>{ window.downloaded=null; });
    await page.$eval('#pfPdf [type=submit]',el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.click('#pfPdf [type=submit]');
    await page.waitForFunction(()=>window.downloaded?.startsWith('HRsys-attendance-'),{timeout:4000}).catch(async e=>{
      console.log(errors,await page.evaluate(()=>[document.querySelector('#pfPdf [role=status]').textContent,checks,downloaded,document.activeElement.outerHTML.slice(0,100)]));
      throw e;
    });
    const one=await run(page,'attendance','','two');
    assert.deepEqual(one.reads.map(([table])=>table),['attendance']);
    assert.ok(one.words.includes('8:30')&&!one.words.includes('24:30'));
    const tasks=await run(page,'tasks','','two');
    assert.ok(tasks.words.includes('Prepare venue')&&!tasks.words.includes('Test lighting'));
    const completed=await run(page,'tasks','','','completed_at');
    assert.ok(!completed.words.includes('Prepare venue')&&completed.words.includes('Test lighting'));
    const overall=await run(page,'overall');
    assert.ok(overall.words.includes('Overall performance')&&!overall.words.includes('Test lighting'));
    for(const mode of ['invalid','revoked','demoted','error','changed','session']) {
      const r=await run(page,'all',mode);
      assert.equal(r.downloaded,null,mode);
      if(['invalid','revoked'].includes(mode)) assert.equal(r.reads.length,0);
    }
    await fixture(page,'en','ADMIN');
    await page.evaluate(()=>{tables.attendance=[];});
    assert.ok((await run(page,'attendance')).words.includes('No records in this period'));
    await page.evaluate(()=>{tables.tasks[0].title='Long '.repeat(400)+'LAST';});
    const long=await run(page,'tasks');
    assert.ok(long.words.some(w=>w.includes('LAST'))&&long.words.filter(w=>w.includes('Green check')).length>1);
    for(const lang of ['en','ar']){
      await page.setViewport({width:lang==='en'?1366:375,height:960});
      await fixture(page,lang,'ADMIN');
      await page.$eval('#performanceCenter nav button[onclick*="full"]',e=>e.click());
      const company=await page.evaluate(async()=>{
        const f=document.querySelector('#pfPdf');
        f.elements.from.value=f.elements.to.value='2026-07-01';
        f.requestSubmit();
        return f.querySelector('#pfSaveFull').disabled;
      });
      assert.ok(company);
      await page.waitForFunction(()=>!document.querySelector('#pfSaveFull').disabled,{timeout:5000});
      assert.deepEqual(await page.$$eval('#pfPreview tbody',els=>els.map(e=>e.rows.length)),[3,3]);
      await page.$eval('#pfPdf [name=to]',e=>{e.value='2026-06-30';e.dispatchEvent(new Event('input',{bubbles:true}));});
      assert.equal(await page.$('#pfPreview table'),null);
      await page.evaluate(()=>performanceCenter.pdf());
      assert.ok(await page.$eval('#pfSaveFull',e=>e.disabled));
      await page.select('#pfPerson','two');
      const snapshot=await page.evaluate(async()=>{
        Object.assign(window,{checks:0,reads:[],words:[],downloaded:null,saved:null});
        const f=document.querySelector('#pfPdf');
        f.elements.from.value=f.elements.to.value='2026-07-01';
        await performanceCenter.pdf();
        return {text:f.innerText,counts:[...f.querySelectorAll('tbody')].map(el=>el.rows.length),
          fits:[f,...f.querySelectorAll('.pf-scroll')].every(e=>e.scrollWidth<=e.clientWidth+1),downloaded,reads};
      });
      assert.equal(snapshot.downloaded,null);
      assert.deepEqual(snapshot.counts,[2,2],snapshot.text);
      assert.ok(snapshot.fits);
      const colors=await page.evaluate(()=>[...document.querySelectorAll('#pfPreview .pf-key bdi')].map(e=>getComputedStyle(e).color));
      assert.deepEqual(colors,['rgb(17, 88, 61)','rgb(23, 69, 129)','rgb(128, 68, 0)','rgb(56, 68, 86)']);
      assert.match(snapshot.text,/8:30/);
      assert.match(snapshot.text,/Prepare venue|تجهيز الموقع/);
      assert.doesNotMatch(snapshot.text,/OUTSIDE|RESTRICTED|Test lighting|اختبار الإضاءة|2026-07-02/);
      assert.doesNotMatch(JSON.stringify(snapshot.reads),/performance_goals|employee_training|performance_reviews/);
      await page.$eval('#pfSaveFull',el=>el.click());
      await page.waitForFunction(()=>!!downloaded,{timeout:5000});
      const result=await page.evaluate(()=>[downloaded,words]);
      assert.equal(result[0],'HRsys-full-2026-07-01-2026-07-01.pdf');
      assert.ok(result[1].includes('8:30') && result[1].includes(lang==='ar'?'تجهيز الموقع':'Prepare venue'));
      assert.doesNotMatch(result[1].join(' '),/OUTSIDE|RESTRICTED|Test lighting|اختبار الإضاءة/);
      const changed=await page.evaluate(async()=>{
        downloaded=null;
        tables.tasks[0].title=tables.tasks[0].title_i18n.ar='<b>Updated</b>';
        await performanceCenter.pdf(true);
        const panel=document.querySelector('#pfPreview');
        return [downloaded,panel.textContent.includes('<b>Updated</b>'),!!panel.querySelector('b')];
      });
      assert.deepEqual(changed,[null,true,false]);
      await page.select('#pfPdf select','completed_at');
      assert.ok(await page.$eval('#pfSaveFull',e=>e.disabled));
      assert.equal(await page.$('#pfPreview table'),null);
      await page.evaluate(()=>performanceCenter.pdf());
      await page.evaluate(async()=>{mode='revoked';await performanceCenter.pdf(true);});
      assert.equal(await page.$('#pfPreview table'),null);
      assert.equal(await page.evaluate(()=>downloaded),null);
    }
    assert.deepEqual(errors,[]);
    console.log('Full report preview and admin PDFs passed for EN/AR, scope, date boundaries, co-assignees, pagination, empty results, failed reads and permission changes.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
