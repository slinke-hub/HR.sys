// Run after scripts/build-vercel.mjs. Intercept every request and use synthetic stock.
const assert=require('node:assert/strict');
const puppeteer=require('puppeteer');
const path=require('node:path');
const {root,loadShell}=require('./web-shell-fixture.cjs');
(async()=>{
 const browser=await puppeteer.launch({headless:true});
 try{
    const page=await browser.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await loadShell(page,path.join(root,'www-vercel'));
    const click=selector=>page.evaluate(selector=>document.querySelector('#warehouseRoot '+selector).click(),selector);
    for(const [width,ar,manage] of [[1440,false,true],[390,true,true],[360,false,false],[768,true,false]]){
        await page.setViewport({width,height:920});
        const grants=await page.evaluate(async({ar,manage})=>{
            currentUser={id:'crew'};
            currentUserRole='EMPLOYEE';
            currentUserProfile={id:'crew',is_active:true,role:'EMPLOYEE',full_name:'Fixture',emp_index:999};
            currentLang=window.currentLang=ar?'ar':'en';
            document.documentElement.dir=ar?'rtl':'ltr';
            document.documentElement.lang=currentLang;
            document.documentElement.dataset.theme=ar||manage?'dark':'light';
            document.body.classList.remove('login-screen');
            window.appRolePermissionsCache=[];
            window.appUserPermissions=[];
            window.appUserDisabledPages=[];
            const grants=[hasExplicitPageGrant('warehouse')];
            window.appUserPermissions=['warehouse'];
            grants.push(hasExplicitPageGrant('warehouse'));
            window.appUserDisabledPages=['warehouse'];
            grants.push(hasExplicitPageGrant('warehouse'));
            window.appUserDisabledPages=[];
            if(manage)currentUserRole=currentUserProfile.role='ADMIN';
            const zones=['A','B','C','D','E','F','QC-HOLD'].map(code=>({code,id:code,name_en:'Lighting & Electronics',name_ar:'الإضاءة والإلكترونيات',color_hex:'#3B82F6',capacity_slots:100,max_capacity_percent:80}));
            const items=['D','C','B'].map(code=>({id:code,sku_barcode:'LIGHT-'+code,quantity_available:4,quantity_total:5,damaged:1,repairing:0,missing:0,zone_id:code,location_code:code+'-01-A-1',slots_per_unit:2,name_en:'Event spotlight',name_ar:'كشاف إضاءة الفعاليات'}));
            const lines=items.map(i=>({equipment_id:i.id,id:i.id,qty_requested:2,qty_scanned_out:0,qty_scanned_in:0,qty_missing:0,qty_damaged:0}));
            const orders=[{id:1,order_ref:'DEMO',event_name:'Fixture',assigned_employee_id:'crew',status:'picking',lines}];
            const counts=[{status:'draft',id:1,version:'a',audit_date:'2030-01-01',zone_id:'B',created_at:new Date().toISOString(),lines:[{equipment_id:'B',expected:4}]}];
            window.commands=[];
            window.supabaseClient={rpc:async(fn,args)=>{
                if(fn==='warehouse_snapshot')return {data:{manage,zones,items,orders,counts,people:[{id:'crew',name_en:'Fixture',name_ar:'موظف تجريبي'}]}};
                commands.push(args);
                if(fn==='warehouse_command'&&args.action==='item'&&!args.payload.id){
                    const i={...items[0],...args.payload,id:'auto',sku_barcode:args.payload.sku_barcode||'WH-000042',
                        quantity_total:1,quantity_available:1,damaged:0};
                    items.push(i);
                    return {data:i.id};
                }
                return {data:'ok'};
            }};
            await renderView('warehouse',true);
            return grants;
        },{ar,manage});
        assert.deepEqual(grants,[false,true,false]);
        await page.waitForSelector('.wh-cap',{timeout:4000}).catch(async e=>{throw Error(errors+' '+await page.evaluate(()=>document.querySelector('#warehouseRoot')?.innerText))});
        const count=await page.$$eval('.wh nav button',x=>x.length);
        assert.equal(count,manage?5:4);
        for(let n=0;n<count;n++){
            await click('nav button:nth-child('+(n+1)+')');
            const ui=await page.$eval('.wh',w=>[w.scrollWidth-w.clientWidth,w.clientWidth,w.dir,w.querySelector('h1').innerText]);
            assert.ok(ui[1]>0&&ui[0]<=2,JSON.stringify({width,n,ui}));
            assert.equal(ui[2],ar?'rtl':'ltr');
            assert.equal(ui[3],ar?'المستودع ومخزون المعدات':'Warehouse & Equipment Inventory');
            if(process.env.WH_CAPTURE&&manage)await page.screenshot({path:path.join(process.env.TEMP,'wh'+width+'-'+n+'.png')});
            if(n===1){
                assert.equal(!!await page.$('.wh a[download]'),manage);
                if(manage){
                    const download=await page.$eval('.wh a[download]',el=>el.href.split(',')[1]);
                    assert.ok(Buffer.from(download,'base64').equals(require('node:fs').readFileSync(path.join(root,'src/warehouse/Warehouse-Inventory.xlsx'))));
                    await click('a[download]+button');
                    await page.waitForSelector('dialog .wh-import');
                    const upload=sku=>page.evaluate(sku=>{
                        const b=XLSX.read(document.querySelector('.wh a[download]').href.split(',')[1],{type:'base64'});
                        XLSX.utils.sheet_add_aoa(b.Sheets.Inventory,[[sku,'Light','مصباح','Fixture','B-02-C-1',2]],{origin:'B7'});
                        const dt=new DataTransfer();
                        dt.items.add(new File([XLSX.write(b,{bookType:'xlsx',type:'array'})],'inventory.xlsx'));
                        const input=document.querySelector('.wh-import input');
                        input.files=dt.files;
                        input.dispatchEvent(new Event('change',{bubbles:true}));
                    },sku);
                    await upload('light-b');
                    await page.waitForSelector('.wh dialog [role=alert]',{timeout:2500});
                    assert.match(await page.$eval('.wh dialog',el=>el.innerText),/B7/);
                    assert.equal(await page.$('.wh dialog [type=submit]'),null);
                    await upload('');
                    await page.waitForSelector('.wh-preview',{timeout:2500});
                    assert.match(await page.$eval('.wh-preview',n=>n.innerText),ar?/رمز تلقائي/:/Automatic SKU/);
                    await upload('001234');
                    await page.waitForSelector('.wh-preview',{timeout:2500});
                    assert.ok(await page.$eval('.wh dialog',d=>d.scrollWidth<=d.clientWidth+1));
                    if(process.env.WH_CAPTURE)await page.screenshot({path:path.join(process.env.TEMP,'wh'+width+'-import.png')});
                    assert.equal(await page.evaluate(()=>commands.length),0);
                    await click('dialog [type=submit]');
                    await page.waitForFunction(()=>commands.length===1,{timeout:2500});
                    assert.equal(await page.evaluate(()=>commands.pop().p_items[0].sku_barcode),'001234');
                    await page.waitForSelector('.wh dialog',{hidden:true});
                }

                if(manage){

                    await click('.wh-tools button.primary');
                    await page.waitForSelector('dialog[open]');
                    assert.ok(await page.$eval('.wh dialog',d=>d.scrollWidth<=d.clientWidth+1));
                    const sku='.wh dialog input[name=sku_barcode]';
                    assert.ok(await page.$eval(sku,input=>!input.required&&!input.readOnly&&!!input.placeholder));
                    await page.type('.wh dialog input[name=name_en]','Stand');
                    await page.type('.wh dialog input[name=name_ar]','حامل');
                    await page.type('.wh dialog input[name=category]','Rigging');
                    await click('dialog button[type=submit]');
                    await page.waitForSelector('.wh-created',{timeout:2500});
                    assert.equal(await page.evaluate(()=>commands.pop().payload.sku_barcode),'');
                    assert.equal(await page.$eval('.wh-created bdi',node=>node.textContent),'WH-000042');
                    await click('.wh-record:last-child .wh-tools button:nth-child(2)');
                    await page.waitForSelector(sku,{timeout:2500});
                    assert.ok(await page.$eval(sku,input=>input.readOnly&&input.value==='WH-000042'));
                    await click('dialog button');
                    await click('.wh-record input[aria-label="WH-000042"]');
                }else assert.equal(await page.$('.wh-record input'),null);
                await page.type('.wh-filter input','كشاف');
                assert.equal(await page.$$eval('.wh-record:not(.wh-head)',r=>r.length),3);
            }
            if(n===2){
                if(manage){
                    await click('.wh-line button.primary');
                    await page.waitForSelector('dialog[open]');
                    await page.type('dialog input[name=order_ref]','TEST');
                    await page.type('dialog input[name=event_name]','Event');
                    await page.select('dialog select[name=assigned_employee_id]','crew');
                    await page.select('dialog .wh-entry select','C');
                    await click('dialog button[type=submit]');
                    await page.waitForFunction(()=>commands.length===1,{timeout:2000});
                    assert.deepEqual(await page.evaluate(()=>commands.pop().payload.lines),[{equipment_id:'C',qty_requested:1}]);
                }
                assert.deepEqual(await page.$$eval('.wh-card .wh-zone',zs=>zs.map(z=>z.innerText)),['B','C','D']);
                await click('.wh-card button.primary');
                await page.type('dialog input','light-b');
                await click('dialog button[type=submit]');
                await page.waitForFunction(()=>commands.length===1);
                assert.deepEqual(await page.evaluate(()=>[commands[0].action,commands[0].payload.equipment_id]),['pick','B']);
            }
            if(n===3){
                await page.type('.wh-audit input[type=number]','3');
                await click('button[value=submit_count]');
                await page.waitForFunction(()=>commands.length===2,{timeout:3000});
                assert.equal(await page.evaluate(()=>commands[1].payload.lines[0].counted),3);
            }
            if(n===4){
                await page.waitForSelector('#wh-print img');
                assert.equal(await page.$eval('#wh-print img',img=>img.alt),'WH-000042');
                await click('.wh-check input');
                assert.equal(await page.$$eval('#wh-print img',r=>r.length),4);
                await page.select('.wh-pair label:last-child select','bar');
                await page.waitForSelector('#wh-print .bar img');
                await page.emulateMediaType('print');
                assert.ok(await page.$eval('#wh-print',p=>p.offsetHeight>0));
                await page.emulateMediaType('screen');
            }
        }
        await page.evaluate(()=>window.warehouseReset());
        assert.equal(await page.$('#wh-print'),null);
        console.log('Passed',width,ar?'Arabic':'English',manage?'management':'employee');
    }
    assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
