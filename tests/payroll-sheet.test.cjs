// Run after the Vercel build. Keep all test data, including releases, in memory.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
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
            const result=await page.evaluate(async ar=>{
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
                window.slips=[];
                Object.assign(db,{fetchReleasedPayslips:async()=>slips,fetchPayrollInputs:async()=>people,
                    payrollDraft:async(m,action,rev,items)=>{
                        if(action==='load')return {revision:null,items:[]};
                        if(action==='save')return {revision:'saved'};
                        if(action==='release'&&rev==='saved'){slips.push(...items);return {released:items.length};}
                        throw Error();
                    }});
                await renderView('payroll',true);
                const click=HTMLAnchorElement.prototype.click;
                const create=URL.createObjectURL;
                let url,blob;
                URL.createObjectURL=file=>{blob=file;return create.call(URL,file);};
                HTMLAnchorElement.prototype.click=function(){url=this.href;};
                try {await payroll.template();} finally {HTMLAnchorElement.prototype.click=click;URL.createObjectURL=create;}
                if(!url||!blob) throw Error(document.getElementById('prFeedback')?.innerText||'No payroll template');
                const bytes=await blob.arrayBuffer();
                const book=XLSX.read(bytes,{type:'array',cellStyles:true}),sheet=book.Sheets[book.SheetNames[0]];
                const parse=(bytes,m=month)=>PayrollSheet.parse(bytes,people,m).rows;
                const fresh=parse(bytes);
                const excluded=PayrollEditor.create(people,{items:[{employee_id:'first',selected:false}]},month);
                const returning=PayrollSheet.parse(bytes,people,month);
                if(!PayrollEditor.importReview(excluded,returning)||PayrollEditor.merge(excluded,returning,[]).removed.length)
                    throw Error('Confirm before restoring deleted payroll rows from Excel');
                // Reproduce J27 with pasted amounts, including Arabic headings in the English UI.
                const bonusBook=(value,overrides={})=>{
                    const cells=[PayrollSheet.headings(true),...Array.from({length:25},()=>[]),
                        ['MQ-901','Demo One','٣٠','3,000.00',null,'  ','','',null,value,'','',null,'-','']];
                    const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(cells);
                    Object.assign(ws,overrides);
                    XLSX.utils.book_append_sheet(wb,ws,'Payroll '+month);
                    return XLSX.write(wb,{type:'array',bookType:'xlsx'});
                };
                for(const input of [1234.5,' 1,234.50 ','1 234.50','1\u202F234.50','١٬٢٣٤٫٥٠','۱۲۳۴٫۵۰','\u200f١،٢٣٤٫٥٠']) {
                    const [row]=parse(bonusBook(input));
                    if(row.bonus!==1234.5||row.net_pay!==4234.5||row.previous_loan!==1565)
                        throw Error('Incorrect localized amount or loan carryover at J27');
                }
                for(const bad of ['12,34.50','12,50','1 2','1,234 567','-100','1.234','1234567890','SAR','1e3']) {
                    let message='';
                    try{parse(bonusBook(bad));}catch(e){message=e.message;}
                    if(!message.includes('J27')||!message.includes(PayrollSheet.headings(ar)[9])||
                       !message.includes(ar?'١٢٣٤٫٥٠':'1234.50'))throw Error('Missing J27 correction');
                }
                const change=(key,value)=>sheet[key]={t:typeof value==='string'?'s':'n',v:value};
                change('G2',500);change('H2',700);change('J2',200);change('K2',100);change('L2',400);
                change('N2',ar?'كاش':'Cash');change('O2',ar?'مكافأة أداء':'Performance bonus');change('C3',15);change('L3',3500.01);
                const pack=()=>XLSX.write(book,{type:'array',bookType:'xlsx'});
                const updated=pack();
                const report=PayrollSheet.workbook(parse(updated),month,ar,false);
                const reportSheet=XLSX.read(report,{type:'array',cellStyles:true}).Sheets['Payroll '+month];
                if(reportSheet.M2.v!==2000||reportSheet.I2.v!==1365||reportSheet.N2.s.fgColor.rgb!=='DEEDC8'||reportSheet.E2.f!==sheet.E2.f||reportSheet.M2.f!==sheet.M2.f)
                    throw Error('Unexpected released report');
                const label=ar?'الإجمالي':'Total';
                function checkTotals(ws,values,last=3) {
                    const total=last+1;
                    if(ws['A'+total]?.v!==label||ws['M'+total]?.s.fgColor.rgb!=='086567'||ws['D'+total]?.s.fgColor.rgb!=='304D79')
                        throw Error('Missing or unstyled payroll total');
                    for(const [i,col] of [...'CDEFGHIJKLM'].entries()){
                        const cell=ws[col+total];
                        if(cell.f!=='SUM('+col+'2:'+col+last+')'||cell.v!==values[i])throw Error('Incorrect total '+col+total+' '+cell.f+' '+cell.v);
                    }
                    if(ws['N'+total]?.f||ws['O'+total]?.f)throw Error('Unexpected text column formula');
                }
                checkTotals(sheet,[60,10000.01,10000.01,1565,0,0,1565,0,0,0,10000.01]);
                checkTotals(reportSheet,[45,10000.01,6500.01,1565,500,700,1365,200,100,3900.01,2000]);
                if(parse(report).length!==2)throw Error('Reimport treated totals as employees');
                const single=PayrollSheet.workbook(parse(updated).slice(0,1),month,ar,false);
                checkTotals(XLSX.read(single,{type:'array',cellStyles:true}).Sheets['Payroll '+month],
                    [30,3000,3000,1565,500,700,1365,200,100,400,2000],2);
                if(parse(single).length!==1)throw Error('Single row import');
                if(!ar) {
                    const staff=Array.from({length:1000},(_,i)=>({...people[0],employee_id:'sample-'+i,employee_code:'TEST-'+i}));
                    const full=PayrollSheet.workbook(staff,month,false,true);
                    const fullRows=PayrollSheet.parse(full,staff,month).rows;
                    if(fullRows.length!==1000)throw Error('Footer changed employee capacity');
                    const max=XLSX.read(full,{type:'array'}).Sheets['Payroll '+month];
                    if(max.M1002.f!=='SUM(M2:M1001)'||max.M1002.v!==3000000)throw Error('Large total');
                }
                const settings=new TextDecoder().decode(XLSX.CFB.find(XLSX.CFB.read(report,{type:'array'}),'/xl/workbook.xml').content);
                if(!settings.includes('calcMode="auto"')||!settings.includes('fullCalcOnLoad="1"'))throw Error('Automatic recalculation missing');
                window.syntheticPayroll={template:Array.from(new Uint8Array(bytes)),report:Array.from(report)};
                const zip=XLSX.CFB.read(new Uint8Array(bytes),{type:'array'});
                const xml=new TextDecoder().decode(XLSX.CFB.find(zip,'/xl/worksheets/sheet1.xml').content);
                if(!xml.includes('conditionalFormatting')||!xml.includes('sqref="N2:N3"')||!xml.includes('state="frozen"')||ar!==xml.includes('rightToLeft="1"')) throw Error('Workbook layout');
                const root=new DOMParser().parseFromString(xml,'application/xml').documentElement;
                // A cached number can look correct even if Excel will recalculate it to #VALUE!.
                const checkEmptyAmounts=(root,addresses)=>{
                    for(const address of addresses) {
                        const c=root.querySelector('c[r="'+address+'"]');
                        if(!c?.hasAttribute('s')||c.hasAttribute('t')||c.children.length)
                            throw Error('Expected a styled blank amount at '+address);
                    }
                };
                checkEmptyAmounts(root,['G2','H2','J2','K2','L2','G3','H3','J3','K3','L3']);
                const missing=PayrollSheet.workbook([{...people[0],base_salary:null,new_loan:0}],month,ar,true);
                const missingZip=XLSX.CFB.read(missing,{type:'array'});
                const missingXml=new TextDecoder().decode(XLSX.CFB.find(missingZip,'/xl/worksheets/sheet1.xml').content);
                const blankPay=new DOMParser().parseFromString(missingXml,'application/xml');
                checkEmptyAmounts(blankPay,['D2','H2','J2','K2','L2']);
                if(blankPay.querySelector('c[r="G2"] v')?.textContent!=='0')throw Error('Explicit zero lost');
                let required=false;
                try{parse(missing);}catch(e){required=e.message.includes(PayrollSheet.headings(ar)[3]);}
                if(!required)throw Error('Missing basic salary must be filled before import');
                if(fresh[0].remaining_loan!==1565||fresh[0].net_pay!==3000||fresh[1].remaining_loan!==0||fresh[1].net_pay!==7000.01)
                    throw Error('Blank inputs changed payroll');
                const sections=[...root.children].map(node=>node.localName);
                const order=['sheetData','conditionalFormatting','dataValidations','ignoredErrors'].map(k=>sections.indexOf(k));
                if(order.some((index,i)=>index<0||i>0&&index<=order[i-1]))throw Error('Invalid Excel worksheet order '+sections);
                const list=root.querySelector('dataValidations > dataValidation');
                if(list?.getAttribute('sqref')!=='N2:N3'||list.querySelector('formula1')?.textContent!==(ar?'"-,مدد,كاش,تحويل"':'"-,Modad,Cash,Transfer"')||
                   root.querySelectorAll('conditionalFormatting > cfRule').length!==3)throw Error('Payment method dropdown or formatting lost');
                if(!xml.includes('r="O3"')) throw Error('Missing note border');
                const denied=[];
                for(const [addr,value] of [['F2',0],['C3',32],['H2',2500],['N2','unknown'],['A3','MQ-901'],['D2',{t:'n',v:1,f:'1+1'}],['C4',{t:'n',v:2,f:'SUM(C2:C4)'}],['B4','Demo']]){
                    const save=sheet[addr];
                    if(typeof value==='object')sheet[addr]=value;else change(addr,value);
                    try{parse(pack());}catch{denied.push(addr);}
                    sheet[addr]=save;
                }
                try{parse(updated,'2001-01');}catch{denied.push('period');}
                // A non-standard tab must be confirmed even when there is no existing draft.
                const renamed=tab=>{
                    const copy=XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(copy,sheet,tab);
                    return XLSX.write(copy,{type:'array',bookType:'xlsx'});
                };
                for(const tab of ['Sheet1','Sheet2','December 2026','Dec-2026','رواتب ديسمبر ٢٠٢٦','رواتب ١٢-٢٠٢٦','2026_12','Payroll 2026-12 (2)','Dec 2026 (2)','رواتب ديسمبر ٢٠٢٦ (٢)','Payroll 202612']) {
                    const imported=PayrollSheet.parse(renamed(tab),people,'2026-12');
                    if(imported.confirmTab!==tab||imported.rows.length!==2||imported.rows[0].net_pay!==2000)
                        throw Error('Unexpected renamed import '+tab);
                }
                for(const tab of ['Payroll 2026-11','Nov 2026','رواتب نوفمبر ٢٠٢٦','١١-٢٠٢٦','۲۰۲۶_۱۱','Payroll 202611','Nov 2026 (2)']){
                    let message='';
                    try{PayrollSheet.parse(renamed(tab),people,'2026-12');}catch(e){message=e.message;}
                    if(!message.includes('2026-11')||!message.includes('2026-12'))throw Error('Wrong month not explained '+tab);
                }
                const custom=ar?'مسير موظفي الشركة':'Staff salaries';
                const waitUntil=async fn=>{
                    for(let n=0;n<100;n++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,10));}
                    throw Error('Missing payroll dialog or editor');
                };
                const decide=async(choice,expected=[])=>{
                    await waitUntil(()=>document.querySelector('#peDecision[open]'));
                    const dialog=document.querySelector('#peDecision');
                    if(!expected.every(x=>dialog.innerText.includes(x))||dialog.querySelector('img')||
                        document.activeElement!==dialog.querySelector('[value=cancel]'))throw Error('Missing review or unsafe focus');
                    dialog.querySelector('[value='+choice+']').click();
                };
                const exitEditor=async()=>{
                    document.querySelector('#peExit').click();
                    await decide('accept',[month]);
                    await waitUntil(()=>document.querySelector('#prFeedback'));
                };
                // Only the selected visible worksheet may supply payroll data.
                const multi=(extra={})=>{
                    const wb=XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Older format']]),'Archive');
                    XLSX.utils.book_append_sheet(wb,sheet,'Hidden');
                    XLSX.utils.book_set_sheet_visibility(wb,1,1);
                    const selected=XLSX.utils.aoa_to_sheet([PayrollSheet.headings(ar),
                        ['MQ-901','Demo One','?',3000,null,1565],['MQ-999'],
                        ['MQ-902','Demo Two',30,7000.01],[label]]);
                    for(const col of 'DEFGHIJKLM')selected[col+'5']={t:'n',v:0,f:'SUM('+col+'2:'+col+'4)'};
                    Object.assign(selected,{'!ref':'A1:P1003'},extra);
                    XLSX.utils.book_append_sheet(wb,selected,'Team <img>');
                    return XLSX.write(wb,{type:'array',bookType:'xlsx'});
                };
                const combined=multi(),fixDays=new Map([['C2',15]]);
                const selectedTab=PayrollSheet.parse(combined,people,month,fixDays,2);
                if(selectedTab.rows.length!==2||selectedTab.rows[0].actual_salary!==1500||
                   selectedTab.placeholders.join()!=='A3 · MQ-999'||selectedTab.added.length)
                    throw Error('Selected worksheet totals or empty ID');
                for(const [input,index] of [[combined,undefined],[combined,1],[combined,0],
                    [multi({P3:{t:'n',v:1}}),2],[multi({D5:{t:'n',v:1,f:'SUM(D2:D3)'}}),2],
                    [multi({J3:{t:'n',v:1}}),2],[multi({B5:{t:'s',v:'Employee'}}),2]]){
                    let blocked=false;
                    try{PayrollSheet.parse(input,people,month,fixDays,index);}catch{blocked=true;}
                    if(!blocked)throw Error('Unsafe worksheet or invalid totals accepted');
                }
                for(const tab of ['November','نوفمبر']) {
                    let blocked=false;
                    try{PayrollSheet.parse(renamed(tab),people,'2026-12');}catch(e){blocked=e.message.includes('2026-12');}
                    if(!blocked)throw Error('Different month name accepted');
                }
                for(const choice of ['cancel','accept']){
                    const pending=payroll.upload({files:[new File([combined],'Multi.xlsx')]});
                    await waitUntil(()=>document.querySelector('#peWorksheet[open]'));
                    const picker=document.querySelector('#peWorksheet'),select=picker.querySelector('select');
                    if(picker.querySelector('img')||select.options.length!==3||select.value||
                       !picker.querySelector('[value=accept]').disabled)throw Error('Unsafe worksheet picker');
                    if(choice==='accept'){
                        select.value='2';
                        select.dispatchEvent(new Event('change'));
                    }
                    picker.querySelector('[value='+choice+']').click();
                    if(choice==='accept'){
                        await waitUntil(()=>document.querySelector('#peDays[open]'));
                        const days=document.querySelector('#peDays input');
                        days.value='15';days.dispatchEvent(new Event('input'));
                        document.querySelector('#peDays [value=accept]').click();
                        await decide('accept',['Team <img>','A3','MQ-999']);
                    }
                    await pending;
                    if(choice==='accept'){
                        if(document.querySelectorAll('#peFields tr').length!==2||
                           document.querySelector('[data-key=days]').value!=='15')throw Error('Wrong tab after correcting days');
                        await exitEditor();
                    }
                    if(document.querySelector('#peFields')||slips.length)throw Error('Unexpected import side effects');
                }
                const labelTest=custom+' <img>';
                const cancelled=payroll.upload({files:[new File([renamed(labelTest)],'Salaries.xlsx')]});
                await decide('cancel',[labelTest,month]);
                await cancelled;
                if(document.querySelector('#peFields')||slips.length)throw Error('Unconfirmed renamed worksheet changed payroll');
                // Codes are authoritative, names may use either registered language.
                const identityBook=(code,name,second=false)=>{
                    const cells=XLSX.utils.sheet_to_json(sheet,{raw:true,header:1,defval:null}).slice(0,second?3:2);
                    cells[1][0]=code;cells[1][1]=name;
                    if(second){cells[2][0]='mq-01';cells[2][1]=name;}
                    const copy=XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(copy,XLSX.utils.aoa_to_sheet(cells),'Payroll '+month);
                    return XLSX.write(copy,{type:'array',bookType:'xlsx'});
                };
                const first={...people[0],employee_code:'MQ-01'};
                for(const [code,name] of [[1,'Demo One'],['mq 1',' DEMO\u00a0 One '],['MQ‑٠١','مُوظف تـجريبي'],
                    ['\u200fMQ - ۰۱\u200e','موظف تجريبي'],['MQ01','Demo One']]) {
                    const result=PayrollSheet.parse(identityBook(code,name),[first],month).rows[0];
                    if(result.employee_code!=='MQ-01'||result.employee_id!=='first'||result.employee_name!=='Demo One'||result.net_pay!==2000)
                        throw Error('Incorrect canonical employee match');
                }
                const expectedError=(bytes,roster,marker)=>{
                    let message='';
                    try{PayrollSheet.parse(bytes,roster,month);}catch(e){message=e.message;}
                    if(!message.includes(marker))throw Error('Missing payroll error '+marker+' in '+message);
                };
                const validEmployee=identityBook('MQ-01','Demo One');
                expectedError(validEmployee,[first,{...people[1],employee_code:'mq1'}],ar?'أكثر من سجل':'Multiple profiles');
                expectedError(identityBook('1','Demo One',true),[first],ar?'الموظف مكرر':'Duplicate employee');
                expectedError(identityBook('MQ-99','Demo One'),[first],'A2');
                for(const [code,name] of [['','Demo One'],['','موظف تجريبي'],['MQ-01','']]) {
                    const auto=PayrollSheet.parse(identityBook(code,name),[first],month);
                    if(auto.added.length||auto.inferred.length!==1||auto.rows[0].employee_id!=='first')throw Error('Identity fill');
                }
                expectedError(identityBook('','Demo One'),[first,{...people[1],employee_name:'Demo One'}],'A2');
                expectedError(identityBook('MQ-88',''),[first],'B2');
                expectedError(identityBook('',''),[first],'B2');
                const extName=ar?'عامل تجريبي':'Example Contractor';
                const manualName=ar?'عامل إضافي':'Manual Contractor';
                const newFile=identityBook('',extName);
                const extBook=PayrollSheet.parse(identityBook('EXT-67',extName),[first],month);
                if(extBook.added[0]?.source_code!=='EXT-67')throw Error('External number not retained');
                const reusable={employee_id:'extra',employee_name:extName,employee_code:'PR-0000000001',source_code:'EXT-67',payroll_only:true,previous_loan:1565};
                for(const code of ['EXT-67','PR-0000000001','']){
                    const known=PayrollSheet.parse(identityBook(code,extName),[first,reusable],month);
                    if(known.rows[0].employee_id!=='extra'||known.added.length)throw Error('Reused payroll name');
                }
                let creations=0;
                db.addPayrollPeople=async batch=>{
                    creations++;
                    if(batch.length!==1)throw Error('Unexpected registration');
                    return [{employee_id:'extra'+creations,employee_code:'PR-000000000'+creations,
                        employee_name:batch[0].employee_name,previous_loan:null,payroll_only:true}];
                };
                // Extra stored digits may be used only after checking the two-decimal display.
                const moneyCell=(v,z='0.00')=>({t:'n',v,z});
                const precise=bonusBook(0,{J27:moneyCell(123.4567890123),K27:moneyCell(12.344,'#,##0.00')});
                const proposed=PayrollSheet.parse(precise,people,month);
                if(proposed.rounding.map(x=>x.address+'='+x.shown).join('|')!=='J27=123.46|K27=12.34'||
                    proposed.rows[0].net_pay!==3111.12)throw Error('Rounding should happen per cell before totals');
                if(PayrollSheet.parse(bonusBook(0,{J27:moneyCell(12.34)}),people,month).rounding.length)
                    throw Error('Unexpected review for exact money');
                for(const [address,cell] of [
                    ['C27',moneyCell(15.555)],['F27',moneyCell(1565.001)],['J27',moneyCell(-0.001)],
                    ['J27',moneyCell(1.111,'General')],['J27',moneyCell(1.234,'0.000')],
                    ['J27',moneyCell(0.555,'0.00%')],['J27',{...moneyCell(1.234),f:'1+0.234'}],
                    ['J27',{t:'s',v:'12.345',z:'0.00'}]
                ])expectedError(bonusBook(0,{[address]:cell}),people,address);
                // Resolve multiple day counts together, then independently review money.
                const reviewBook=bonusBook(0,{'!ref':'A1:O30',C27:undefined,J27:moneyCell(123.4567890123),
                    A30:{t:'s',v:'MQ-902'},B30:{t:'s',v:'Demo Two'},C30:{t:'s',v:'تجريبي'},D30:moneyCell(600)});
                const corrected=(days)=>PayrollSheet.parse(reviewBook,people,month,new Map([['C27',0],['C30',days]]));
                const zero=corrected('٣١');
                if(zero.rows[0].days!==0||zero.rows[1].days!==31||zero.rows[1].actual_salary!==620)
                    throw Error('Invalid Days boundary or calculation');
                for(const invalid of ['','  ','32','-1','15.555','1,000','abc']) {
                    let blocked=false;
                    try{corrected(invalid);}catch(e){blocked=e.invalidDays?.[0]?.address==='C30';}
                    if(!blocked)throw Error('Missing validation of corrected day count');
                }
                const formulaDays=bonusBook(0,{C27:{t:'n',v:30,f:'15+15'}});
                let formulaBlocked=false;
                try{PayrollSheet.parse(formulaDays,people,month,new Map([['C27',30]]));}
                catch(e){formulaBlocked=!e.invalidDays&&e.message.includes('C27');}
                if(!formulaBlocked||PayrollSheet.parse(precise,people,month,new Map([['C27',0]])).rows[0].days!==30)
                    throw Error('Days corrections must not override formulas or valid days');
                for(const choice of ['cancel','cancelMoney','accept']) {
                    const pending=payroll.upload({files:[new File([reviewBook],'Days.xlsx')]});
                    await waitUntil(()=>document.querySelector('#peDays[open]'));
                    const dialog=document.querySelector('#peDays');
                    const [a,b]=dialog.querySelectorAll('input');
                    const type=(input,value)=>{input.value=value;input.dispatchEvent(new Event('input'));};
                    if(!['C27','C30','MQ-902',ar?'موظف آخر':'Demo Two'].every(x=>dialog.textContent.includes(x))||
                        a.value||b.value||a.validity.valid||b.validity.valid)throw Error('Missing or prefilled Days prompt');
                    type(a,ar?'١٥٫٥':'15.5');
                    type(b,'31.01');
                    dialog.querySelector('[value=accept]').click();
                    if(!dialog.open||b.validity.valid)throw Error('Accepted invalid paid days');
                    if(choice==='cancel')dialog.querySelector('[value=cancel]').click();
                    else {
                        type(b,'٣٠');
                        dialog.querySelector('[value=accept]').click();
                        await waitUntil(()=>document.querySelector('#peRounding[open]'));
                        document.querySelector('#peRounding [value='+(choice==='accept'?'accept':'cancel')+']').click();
                    }
                    await pending;
                    const rows=document.querySelectorAll('#peFields tr');
                    if(creations||slips.length||document.querySelector('#peDays')||(choice!=='accept'&&rows.length))
                        throw Error('Unexpected Days review side effects');
                    if(choice==='accept'){
                        if(rows[0]?.querySelector('[data-result=net_pay]')?.innerText!=='1,673.46'||
                            rows[1]?.querySelector('[data-key=days]')?.value!=='30')throw Error('Days review totals');
                        await exitEditor();
                    }
                }
                const sendPrecise=()=>payroll.upload({files:[new File([precise],'Rounding.xlsx')]});
                for(const choice of ['cancel','accept']) {
                    const pending=sendPrecise();
                    await waitUntil(()=>document.querySelector('#peRounding[open]'));
                    const dialog=document.querySelector('#peRounding');
                    if(!['J27','K27','123.4567890123','123.46','12.34',PayrollSheet.headings(ar)[9]].every(v=>dialog.textContent.includes(v))||
                        document.querySelector('#peFields')||creations||slips.length)throw Error('Amounts must be reviewed first');
                    dialog.querySelector('button[value="'+choice+'"]').click();
                    await pending;
                    const row=document.querySelector('#peFields tr');
                    if(choice==='cancel'?(row||creations||slips.length):
                        (row?.querySelector('[data-result=net_pay]')?.innerText!=='3,111.12'||row.querySelector('[data-key=bonus]').value!=='123.46'))
                        throw Error('Unexpected rounding review outcome');
                }
                await exitEditor();
                const sendNew=()=>payroll.upload({files:[new File([newFile],'Extra.xlsx')]});
                let sending=sendNew();
                await waitUntil(()=>document.querySelector('#pePeople[open]'));
                if(!document.querySelector('#pePeople').textContent.includes(extName))throw Error('Unreviewed name');
                document.querySelector('#peCancelPeople').click();
                await sending;
                if(creations||document.querySelector('#peFields'))throw Error('Cancelled import saved a person');
                sending=sendNew();
                await waitUntil(()=>document.querySelector('#pePeople[open]'));
                document.querySelector('#peConfirmPeople').click();
                await sending;
                const extraRow=document.querySelector('#peFields tr:last-child');
                if(creations!==1||!extraRow?.textContent.includes(extName)||!extraRow.querySelector('.pe-identity')||
                    extraRow.querySelector('[data-result=net_pay]').innerText!=='2,000.00'||!extraRow.querySelector('input').checked)
                    throw Error('Payroll-only import');
                document.querySelector('#peAddName').click();
                await waitUntil(()=>document.querySelector('#pePeople[open] input'));
                document.querySelector('#pePeople input').value=manualName;
                document.querySelector('#peConfirmPeople').click();
                await waitUntil(()=>document.querySelectorAll('#peFields tr').length===4);
                if(creations!==2||!document.querySelector('#peFields tr:last-child').textContent.includes(manualName))
                    throw Error('Manual payroll-only add');
                await exitEditor();
                expectedError(identityBook('MQ-01','Demo Two'),[first,people[1]],'B2');
                expectedError(identityBook('MQ-01','Demo'),[first],'B2');
                for(const [flag,marker] of [['released',ar?'صدرت قسيمة هذا':'already released'],['future_release',ar?'لشهر لاحق':'later payslip']]){
                    people[0][flag]=true;
                    try {
                        await payroll.upload({files:[new File([updated],'Locked.xlsx')]});
                        if(!document.querySelector('#prFeedback')?.innerText.includes(marker)||document.querySelector('#peFields')||slips.length)
                            throw Error('Missing release lock '+flag);
                    } finally {delete people[0][flag];}
                }
                const formulas=[sheet.E2.f,sheet.I2.f,sheet.M2.f];
                change('E2',1);change('I2',21);change('M2',99);
                change('J2','٢٠٠٫٠٠');
                const file=new File([pack()],'Payroll.xlsx');
                await payroll.upload({files:[file]});
                const grid=document.querySelector('#peFields');
                if(!grid||slips.length||document.querySelector('#prRelease'))throw Error('Expected editable import');
                const values=()=>[...grid.rows[0].querySelectorAll('[data-result]')].map(n=>n.innerText);
                if(values().join('|')!=='3,000.00|1,365.00|2,000.00')throw Error('Stale spreadsheet results');
                const importedNet=()=>document.querySelector('#peSums [data-total=net_pay]').innerText;
                if(importedNet()!=='2,000.00')throw Error('Incorrect imported total');
                const bonus=grid.querySelector('[data-key=bonus]');
                bonus.value='210';bonus.dispatchEvent(new Event('input',{bubbles:true}));
                if(values()[2]!=='2,010.00'||importedNet()!=='2,010.00')throw Error('Import not editable');
                // Test a partial, undated workbook over unsaved edits. Reject bad input without mutating the table.
                {
                    const subset=XLSX.utils.book_new();
                    const cells=XLSX.utils.sheet_to_json(sheet,{raw:true,header:1,defval:null});
                    if(ar){cells[0][6]='السلف الجديدة';cells[0][9]='المكافآت';cells[0][14]='ملاحظات';}
                    cells[1][5]=null;
                    const partial=XLSX.utils.aoa_to_sheet(cells.slice(0,2));
                    XLSX.utils.book_append_sheet(subset,partial,custom);
                    const send=()=>payroll.upload({files:[new File([XLSX.write(subset,{type:'array',bookType:'xlsx'})],'Partial.xlsx')]});
                    const cancelImport=send();
                    await decide('cancel',[month,custom,ar?'استبدال 1':'replaces 1',ar?'دون تحديد':'unchecked']);
                    await cancelImport;
                    if(document.querySelector('#peDecision')||values()[2]!=='2,010.00')throw Error('Cancel changed the table');
                    partial.A2.v='MQ-unknown';
                    await send();
                    if(!document.querySelector('#peNotice.pr-error')||document.querySelector('#peDecision')||values()[2]!=='2,010.00')throw Error('Invalid partial import');
                    partial.A2.v='MQ-901';
                    partial.B2.v='Demo Two';
                    await send();
                    const mismatch=document.querySelector('#peNotice.pr-error')?.innerText;
                    if(!mismatch?.includes('B2')||!mismatch.includes(ar?'موظف تجريبي':'Demo One')||document.querySelector('#peDecision')||values()[2]!=='2,010.00')
                        throw Error('Mismatched name changed the draft');
                    partial.A2.v='mq‑٩٠١';
                    partial.B2.v=ar?'DEMO  ONE':'مُوظف تجريبي';
                    const acceptImport=send();
                    await decide('accept',[month,custom]);
                    await acceptImport;
                    const updatedGrid=document.querySelector('#peFields');
                    if(document.querySelector('#peDecision')||updatedGrid.rows[0].querySelector('[data-result=net_pay]').innerText!=='2,000.00'||
                        updatedGrid.rows[1].querySelector('input').checked||updatedGrid.rows[1].querySelector('[data-key=days]').value!=='15')
                        throw Error('Partial import failed');
                    updatedGrid.rows[1].querySelector('input').click();
                }
                document.querySelector('#peReview').click();
                await Promise.resolve();
                const rows=parse(updated);
                return {fresh:fresh[0].actual_salary,denied,ref:sheet['!ref'],days:sheet.C2.v,formulas,
                    headers:[...document.querySelectorAll('.pr-sheet thead th')].map(th=>th.innerText),
                    rows:rows.map(r=>[r.actual_salary,r.remaining_loan,r.net_pay,r.payment_method]),
                    feedback:document.querySelector('#prFeedback')?.innerText,fill:sheet.A1.s.fgColor?.rgb};
            },ar);
            assert.equal(result.ref,'A1:O4');
            assert.equal(result.fresh,3000);
            assert.equal(result.days,30);
            assert.ok(result.formulas.every(Boolean));
            assert.equal(result.fill,'627FB2');
            assert.deepEqual(result.denied,['F2','C3','H2','N2','A3','D2','C4','B4','period']);
            assert.deepEqual(result.rows,[[3000,1365,2000,'Cash'],[3500.01,0,0,'-']]);
            assert.equal(result.headers.length,15,result.feedback);
            assert.equal(result.headers[12],ar?'صافي الراتب':'Net Salary');
            assert.equal(await page.$('.pr-sheet img'),null);
            assert.deepEqual(await page.evaluate(()=>['.pr-sheet th','[data-field=days] bdi','[data-field=base_salary] bdi'].map(s=>getComputedStyle(document.querySelector(s)).color)),
                ['rgb(255, 255, 255)','rgb(27, 64, 112)','rgb(32, 67, 34)']);
            if(process.env.PAYROLL_SCREENSHOTS) await page.$eval('#payrollWorkspace',n=>n.scrollIntoView());
            if(process.env.PAYROLL_SCREENSHOTS) await (await page.$('#payrollWorkspace')).screenshot({path:path.join(process.env.PAYROLL_SCREENSHOTS,ar?'pay-ar.png':'pay-en.png')});
            await page.evaluate(()=>{document.querySelector('#prApprove').click();return payroll.release();});
            assert.equal(await page.evaluate(()=>slips.length),2);
            assert.equal(await page.$('.pe-delete-row, .pr-remove, .pe-delete-selected'),null);
            await page.evaluate(async()=>{slips[0].payroll_note='<img src=x>'; await payroll.refresh();});
            assert.equal(await page.$eval('.pr-sheet [data-total=actual_salary]',n=>n.innerText),'6,500.01');
            await page.type('#prFind','901');
            assert.equal(await page.$eval('.pr-sheet [data-total=actual_salary]',n=>n.innerText),'3,000.00');
            await page.click('.pr-sheet button');
            assert.match(await page.$eval('#payrollSlip',el=>el.innerText),/1,365.00/);
            assert.equal(await page.$('#payrollSlip img'),null);
            await page.evaluate(()=>payroll.close());
            for (const width of [320,390,768,1360]) {
                await page.setViewport({width,height:810});
                assert.ok(await page.$eval('#payrollWorkspace',el=>el.scrollWidth<=el.clientWidth+1),String(width));
            }
            const legacy=await page.evaluate(async()=>{
                const original=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
                let data;
                try{
                    URL.createObjectURL=file=>{data=file;return original.call(URL,file);};
                    HTMLAnchorElement.prototype.click=()=>{};
                    window.slips=[{employee_name:'Demo',employee_id:'first',month_year:getRiyadhDateISO().slice(0,7),
                        base_salary:1200,housing_allowance:100,transportation_allowance:0,other_allowances:0,
                        commission:0,overtime_hours:2,overtime_pay:50,deductions:20,net_pay:1330}];
                    await payroll.refresh();
                    payroll.report();
                    const legacy=XLSX.read(await data.arrayBuffer(),{type:'array'}).Sheets.Payroll;
                    return [legacy.A3.v,legacy.D3.f,legacy.K3.v,legacy.M3.f,legacy.M3.v];
                }finally{URL.createObjectURL=original;HTMLAnchorElement.prototype.click=click;}
            });
            assert.deepEqual(legacy,[ar?'الإجمالي':'Total','SUM(D2:D2)',1350,'SUM(M2:M2)',1330]);
            if(process.env.PAYROLL_TEST_FILES){
                const samples=await page.evaluate(()=>window.syntheticPayroll);
                for(const [kind,bytes] of Object.entries(samples))
                    fs.writeFileSync(path.join(process.env.PAYROLL_TEST_FILES,kind+(ar?'-ar':'-en')+'.xlsx'),Buffer.from(bytes));
            }
            await page.evaluate(()=>{clearSessionViewState();});
        }
        assert.deepEqual(errors,[]);
        console.log('PASS bilingual web payroll, employee matching and release locks, renamed worksheet confirmation and period checks, live totals, earlier reports, styled workbook roundtrip, formulas, validation, release, payslip and mobile layouts');
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
