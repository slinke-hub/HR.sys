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
    for(const [width,ar,manage,admin=false] of [[1440,false,true,true],[375,true,true,true],[390,true,true],[360,false,false],[768,true,false]]){
        await page.setViewport({width,height:920});
        const grants=await page.evaluate(async({ar,manage,admin})=>{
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
            if(manage)currentUserRole=currentUserProfile.role=admin?'ADMIN':'MANAGER';
            const categories=[{zone_id:'C',id:'lights',name:'Lights'},{zone_id:'C',id:'empty',name:'Unused'},
                {zone_id:'C',id:'led',name:'إضاءة'},{zone_id:'D',id:'stands',name:'Stands'}];
            window.print=()=>window.printed=document.querySelector('#wh-print img').alt;
            const zones=['A','B','C','D','E','F','QC-HOLD'].map(code=>({code,id:code,name_en:'Lighting & Electronics',name_ar:'الإضاءة والإلكترونيات',color_hex:'#3B82F6',capacity_slots:code==='B'?null:100,max_capacity_percent:80}));
            const items=['D','C','B'].map(code=>({id:code,category:code==='C'?'Lights':'Stands',sku_barcode:'LIGHT-'+code,quantity_available:4,quantity_total:5,damaged:1,repairing:0,missing:0,zone_id:code,location_code:code+'-01-A-1',slots_per_unit:2,name_en:'Event spotlight',name_ar:'كشاف إضاءة الفعاليات'}));
            const lines=items.map(i=>({equipment_id:i.id,id:i.id,qty_requested:2,qty_scanned_out:0,qty_scanned_in:0,qty_missing:0,qty_damaged:0}));
            const orders=[{id:1,order_ref:'DEMO',event_name:'Fixture',assigned_employee_id:'crew',status:'picking',lines}];
            const counts=[{status:'draft',id:1,version:'a',audit_date:'2030-01-01',zone_id:'B',created_at:new Date().toISOString(),lines:[{equipment_id:'B',expected:4}]}];
            window.commands=[];
            window.latestCatalog={zones,categories};
            window.downloaded=null;
            window.catalogAccess=true;
            if(!window.captureWarehouse){
                window.captureWarehouse=true;
                const create=URL.createObjectURL.bind(URL);
                URL.createObjectURL=blob=>{
                    if(blob.type?.includes('spreadsheetml'))window.templateBlob=blob;
                    return create(blob);
                };
                document.addEventListener('click',event=>{
                    if(event.target.download==='Warehouse-Inventory.xlsx'){
                        event.preventDefault();
                        window.downloaded=window.templateBlob;
                    }
                },true);
            }
            window.supabaseClient={rpc:async(fn,args)=>{
                if(fn==='warehouse_snapshot')return {data:{manage:manage&&window.catalogAccess,admin,categories,zones,items,orders,counts,people:[{id:'crew',name_en:'Fixture',name_ar:'موظف تجريبي'}]}};
                commands.push(args);
                if(fn==='warehouse_manage_category'){
                    const d=args.payload,c=categories.find(c=>c.id===d.id);
                    const next=d.name||d.destination_name;
                    for(const item of items)if(item.zone_id===c.zone_id&&item.category===c.name)item.category=next;
                    if(args.action==='rename_category')c.name=next;
                    else categories.splice(categories.indexOf(c),1);
                    return {data:c.id};
                }
                if(fn==='warehouse_catalog_command'){
                    if(args.action==='category')categories.push({id:'new',...args.payload});
                    if(args.action==='change_sku')items.find(i=>i.id===args.payload.id).sku_barcode=args.payload.sku_barcode;
                    return {data:args.payload.id||'new'};
                }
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
        },{ar,manage,admin});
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
            if(n===0){
                assert.equal(!!await page.$('.wh-categories'),manage);
                const edits=await page.$$eval('.wh-cap .wh-edit-zone',buttons=>buttons.map(b=>b.innerText));
                assert.deepEqual(edits,manage?Array(7).fill(ar?'تعديل المنطقة':'Edit zone'):[]);
                if(manage){
                    await click('.wh-cap:nth-child(2) .wh-edit-zone');
                    await page.waitForSelector('dialog input[name=code]');
                    assert.ok(await page.$eval('dialog input[name=code]',i=>i.readOnly&&i.value==='B'));
                    assert.ok(await page.$eval('dialog input[name=name_en]',i=>!i.readOnly&&!i.disabled));
                    await click('dialog button');
                }
                if(manage){
                    await click('.wh-cap:nth-child(3) .wh-categories');
                    const first='.wh-category:first-child',submit='.wh dialog [type=submit]';
                    const totals=selector=>page.$$eval(selector+' .wh-category-summary b',xs=>xs.map(x=>Number(x.innerText)));
                    assert.deepEqual(await totals(first),[1,5]);
                    assert.deepEqual(await totals('.wh-category:nth-child(2)'),[0,0]);
                    assert.equal(!!await page.$(first+' button'),admin);
                    assert.ok(await page.$eval('dialog',d=>d.scrollWidth<=d.clientWidth+1));
                    if(process.env.WH_CAPTURE)await page.screenshot({path:path.join(process.env.TEMP,'wh'+width+'-categories.png')});
                    if(admin){
                        await click(first+' button');
                        await page.waitForSelector('dialog input[name=name]');
                        await page.$eval('dialog input[name=name]',el=>el.select());
                        await page.type('dialog input[name=name]','LED');
                        await click(submit);
                        await page.waitForSelector(first);
                        assert.deepEqual(await page.evaluate(()=>commands.pop()),{action:'rename_category',payload:{
                            zone_id:'C',id:'lights',previous:'Lights',item_count:1,total_units:5,name:'LED'}});
                        await click('.wh-category:nth-child(2) button.red');
                        assert.equal(await page.$('dialog select'),null);
                        await click(submit);
                        await page.waitForSelector(first);
                        assert.equal(await page.evaluate(()=>commands.pop().payload.id),'empty');
                        await click(first+' button.red');
                        const destination='dialog select[name=destination]';
                        await page.waitForSelector(destination);
                        assert.deepEqual(await page.$$eval(destination+' option',xs=>xs.map(x=>x.value)),['','led']);
                        await click(submit);
                        assert.equal(await page.evaluate(()=>commands.length),0);
                        await page.select(destination,'led');
                        if(process.env.WH_CAPTURE)await page.screenshot({path:path.join(process.env.TEMP,'wh'+width+'-move.png')});
                        await click(submit);
                        await page.waitForSelector(first);
                        assert.deepEqual(await page.evaluate(()=>commands.pop()),{action:'delete_category',payload:{
                            zone_id:'C',id:'lights',previous:'LED',item_count:1,total_units:5,destination_id:'led',destination_name:'إضاءة'}});
                        assert.deepEqual(await totals(first),[1,5]);
                        await click(first+' button.red');
                        await page.waitForSelector('.wh dialog fieldset > button');
                        assert.equal(await page.$(submit),null,await page.$eval('.wh dialog',d=>d.innerText));
                        await click('dialog fieldset > button');
                        await page.waitForSelector(first);
                    }
                    await click('dialog button');
                    await click('.wh-cap:nth-child(2) .wh-categories');
                    await page.type('dialog input[name=name]','Rigging');
                    await click('dialog [type=submit]');
                    await page.waitForSelector('dialog[open]',{hidden:true});
                    assert.deepEqual(await page.evaluate(()=>commands.pop()),{action:'category',payload:{zone_id:'B',name:'Rigging'}});
                }
            }
            if(n===1){
                const category='.wh-filter select:nth-of-type(2)';
                await page.select(category,admin?'إضاءة':'Lights');
                assert.equal(await page.$$eval('.wh-record:not(.wh-head)',r=>r.length),1);
                await page.select(category,'');
                await click('.wh-record .wh-bare');
                await page.waitForSelector('.wh dialog[open]');
                assert.equal(!!await page.$('.wh dialog .wh-single'),manage);
                assert.equal(!!await page.$('.wh dialog .wh-single + button'),admin);
                await click('dialog button');
                assert.equal(!!await page.$('.wh button.wh-template'),manage);
                if(manage){
                    const inspectTemplate=async selector=>{
                        await click(selector);
                        await page.waitForFunction(()=>window.downloaded,{timeout:3500});
                        return page.evaluate(async()=>{
                            const b=XLSX.read(await downloaded.arrayBuffer(),{type:'array'});
                            return {sheets:b.SheetNames,values:Object.values(b.Sheets.Zones).map(c=>c.v)};
                        });
                    };
                    const first=await inspectTemplate('button.wh-template');
                    assert.deepEqual(first.sheets,['Inventory','Zones']);
                    assert.ok(first.values.includes('Stands'));
                    await click('button.wh-template+button');
                    await page.waitForSelector('dialog .wh-import');
                    await page.evaluate(()=>{
                        window.downloaded=null;
                        latestCatalog.zones.push({id:'G',code:'G',name_en:'Portable',name_ar:'محمول'});
                        latestCatalog.categories.push({id:'demoG',name:'New rigs',zone_id:'G'});
                        latestCatalog.categories.find(c=>c.id==='stands').name='Tripods';
                        window.catalogAccess=false;
                    });
                    await click('dialog .wh-template');
                    await page.waitForSelector('dialog .wh-tools [role=alert]',{timeout:2500});
                    assert.equal(await page.evaluate(()=>window.downloaded),null);
                    await page.evaluate(()=>window.catalogAccess=true);
                    const second=await inspectTemplate('dialog .wh-template');
                    assert.ok(second.values.includes('Portable')&&second.values.includes('New rigs'));
                    assert.ok(second.values.includes('Tripods')&&!second.values.includes('Stands'));
                    const upload=sku=>page.evaluate(async sku=>{
                        const b=XLSX.read(await downloaded.arrayBuffer(),{type:'array'});
                        XLSX.utils.sheet_add_aoa(b.Sheets.Inventory,[[sku,'Light','مصباح','B','Fixture']],{origin:'B7'});
                        b.Sheets.Inventory.H7={t:'n',v:2};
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
                    assert.ok(await page.$eval('.wh dialog',d=>d.scrollWidth<=d.clientWidth+1));
                    if(process.env.WH_CAPTURE)await page.screenshot({path:path.join(process.env.TEMP,'wh'+width+'-import.png')});
                    assert.equal(await page.evaluate(()=>commands.length),0);
                    await click('dialog [type=submit]');
                    assert.equal(await page.evaluate(()=>commands.length),0);
                    await click('dialog .wh-new-categories input[type=checkbox]');
                    await click('dialog [type=submit]');
                    await page.waitForFunction(()=>commands.length===1,{timeout:2500});
                    const imported=await page.evaluate(()=>commands.pop().p_items[0]);
                    assert.equal(imported.sku_barcode,undefined);
                    assert.equal(imported.location_code,'B-01-C-1');
                    await page.waitForSelector('.wh dialog',{hidden:true});
                }

                if(manage){

                    await click('.wh-tools button.primary');
                    await page.waitForSelector('dialog[open]');
                    assert.ok(await page.$eval('.wh dialog',d=>d.scrollWidth<=d.clientWidth+1));
                    const sku='.wh dialog input[name=sku_barcode]';
                    assert.ok(await page.$eval(sku,input=>!input.required&&input.readOnly&&input.disabled&&!!input.placeholder));
                    await page.type('.wh dialog input[name=name_en]','Stand');
                    await page.type('.wh dialog input[name=name_ar]','حامل');
                    const zone='.wh dialog select[name=zone_id]',list='.wh dialog select:not([name])';
                    await page.select(list,'new');
                    assert.equal(await page.$eval('dialog input[name=category]',n=>n.value),'Rigging');
                    const location='dialog input[name=location_code]';
                    const code=()=>page.$eval(location,i=>i.value);
                    assert.equal(await code(),'B-01-B-1');
                    await page.select(zone,'C');
                    assert.equal(await code(),'');
                    assert.equal(await page.$eval(list,n=>n.value),'');
                    assert.ok(!(await page.$eval(list,n=>n.innerText)).includes('Rigging'));
                    await page.select(list,admin?'led':'lights');
                    assert.equal(await code(),'C-01-A-1');
                    await page.select(zone,'B');
                    await page.type('.wh dialog input[name=category]','Hardware');
                    assert.equal(await code(),'B-01-C-1');
                    await page.click(location,{clickCount:3});
                    await page.keyboard.press('Home');
                    await page.keyboard.down('Shift');
                    await page.keyboard.press('End');
                    await page.keyboard.up('Shift');
                    await page.keyboard.type('b-09-d-2');
                    assert.equal(await code(),'B-09-D-2');
                    await click('dialog button[type=submit]');
                    await page.waitForSelector('.wh-single img',{timeout:2500});
                    const created=await page.evaluate(()=>commands.pop().payload);
                    assert.equal(created.sku_barcode,undefined);
                    assert.equal(created.location_code,'B-09-D-2');
                    await page.waitForFunction(()=>document.querySelector('.wh-single img')?.naturalWidth>100);
                    assert.ok(await page.$eval('.wh dialog',d=>d.scrollWidth<=d.clientWidth+1));
                    if(process.env.WH_CAPTURE)await page.screenshot({path:path.join(process.env.TEMP,'wh'+width+'-barcode.png')});
                    await click('dialog .wh-single button');
                    assert.equal(await page.evaluate(()=>window.printed),'WH-000042');
                    await page.emulateMediaType('print');
                    assert.ok(await page.evaluate(()=>document.querySelector('#wh-print img').offsetWidth>0&&!document.querySelector('.wh dialog').offsetWidth));
                    await page.emulateMediaType('screen');
                    await click('dialog button');
                    await page.waitForSelector('#wh-print',{hidden:true});
                    await click('.wh-record:last-child .wh-tools button:nth-child(2)');
                    await page.waitForSelector(sku,{timeout:2500});
                    assert.ok(await page.$eval(sku,input=>input.readOnly&&input.value==='WH-000042'));
                    assert.equal(await code(),'B-09-D-2');
                    await click('dialog button');
                    await click('.wh-record input[aria-label="WH-000042"]');
                    if(admin){
                        await click('.wh-record:last-child .wh-bare');
                        await page.waitForSelector('dialog .wh-single + button');
                        await click('dialog .wh-single + button');
                        await page.type(sku,'LABEL-123');
                        await click('dialog [type=submit]');
                        await page.waitForSelector('.wh-single img[alt="LABEL-123"]',{timeout:2500});
                        assert.equal(await page.evaluate(()=>commands.pop().action),'change_sku');
                        await click('dialog button');
                    }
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
                assert.equal(await page.$eval('#wh-print img',img=>img.alt),admin?'LABEL-123':'WH-000042');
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
        console.log('Passed',width,ar?'Arabic':'English',admin?'admin':manage?'management':'employee');
    }
    assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
