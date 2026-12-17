// Web payroll template and monthly import validation.
window.PayrollSheet = (() => {
    const columns = [
        ['employee_code','Employee Number','رقم الموظف'],
        ['employee_name','Employee Name','اسم الموظف'],
        ['days','Days','عدد الأيام'],
        ['base_salary','Basic Salary','الراتب الاساسي'],
        ['actual_salary','Actual Salary','الراتب الفعلي'],
        ['previous_loan','Previous Loan','السلف السابقة'],
        ['new_loan','New Loan','السف الجديدة'],
        ['loan_deduction','Loan Deduction','إستقطاع السلف'],
        ['remaining_loan','Remaining Loan','المتبقي من السلفة'],
        ['bonus','Bonus','المكافأت'],
        ['deductions','Deduction','الخصم'],
        ['modad','Modad','مُدد'],
        ['net_pay','Net Salary','صافي الراتب'],
        ['payment_method','Payment Method','طريقة الدفع'],
        ['payroll_note','Note','ملاحظة']
    ];
    const methods = [['-','-'],['Modad','مدد'],['Cash','كاش'],['Transfer','تحويل']];
    const headings = ar => columns.map(c=>c[ar?2:1]);
    const title = month => 'Payroll '+month;
    const formulas = n => ({E:'ROUND(D'+n+'*C'+n+'/30,2)',I:'ROUND(F'+n+'+G'+n+'-H'+n+',2)',
        M:'ROUND(E'+n+'-H'+n+'+J'+n+'-K'+n+'-L'+n+',2)'});
    const display = (row,key,ar) => {
        if (key==='employee_name' && ar) return row.payroll_name_ar || row.employee_name;
        if (key==='payment_method') return methods.find(p=>p[0]===row[key])?.[ar?1:0] || '-';
        return row[key];
    };
    const order = (a,b) => String(a.employee_code).localeCompare(String(b.employee_code),'en',{numeric:true});
    const text = (en,ar) => currentLang==='ar'?ar:en;
    const instructions = () => text(
        'Leave the number blank for a new payroll-only name. Confirm the pay month if the tab was renamed. Enter paid days and monthly basic salary. Blank adjustments count as zero. Set Previous Loan only for the first month. Actual Salary, Remaining Loan and Net Salary calculate automatically.',
        'اترك الرقم فارغاً لإضافة اسم للرواتب فقط. أكّد شهر الرواتب إذا تغيّر اسم الورقة. أدخل عدد الأيام والراتب الأساسي الشهري. تُحتسب التعديلات الفارغة بصفر. أدخل السلف السابقة للشهر الأول فقط. يُحسب الراتب الفعلي والمتبقي من السلفة وصافي الراتب تلقائياً.');
    const latinDigits=value=>value.replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632))
        .replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-1776));

    // Excel returns pasted amounts as text. Validate grouping before removing
    // separators so a malformed amount cannot silently change someone's pay.
    function excelAmount(value) {
        if(typeof value!=='string')return value;
        const number=latinDigits(value.replace(/[\u061C\u200E\u200F]/g,'').trim())
            .replace(/[\u00A0\u202F\u2009]/g,' ').replace(/٫/g,'.');
        if(/^[1-9]\d{0,2}([,،٬ ])\d{3}(?:\1\d{3})?(?:\.\d{1,2})?$/.test(number))
            return number.replace(/[,،٬ ]/g,'');
        return number;
    }

    function normalizeDays(value) {
        const days=excelAmount(value);
        if(!['string','number'].includes(typeof days)||!/^\d{1,9}(\.\d{1,2})?$/.test(String(days))||Number(days)>31)
            return null;
        return Number(days);
    }

    // One cent-based calculation for direct entry and spreadsheet review.
    function calculate(emp,values,month,labels,fail,rowNumber) {
        const amount=j=>{
            const v=values[j];
            if(j>3 && (v==null || v==='')) return 0;
            if(!['string','number'].includes(typeof v) || !/^\d{1,9}(\.\d{1,2})?$/.test(String(v))) {
                if(!rowNumber)fail(labels[j]);
                const field=columns[j][currentLang==='ar'?2:1];
                const name=field===labels[j]?field:field+' ('+labels[j]+')';
                fail(XLSX.utils.encode_col(j)+rowNumber+' · '+name+' · '+text(
                    'Enter a non-negative number with up to 9 digits and 2 decimal places, such as 1234.50.',
                    'أدخل رقمًا غير سالب بحد أقصى ٩ أرقام ومنزلتين عشريتين، مثل ١٢٣٤٫٥٠.'));
            }
            return Math.round(Number(v)*100);
        };
        const days=amount(2),base=amount(3),prev=amount(5),loan=amount(6),repay=amount(7);
        const bonus=amount(9),deduct=amount(10),modad=amount(11);
        if(days>3100) fail(labels[2]);
        if(emp.previous_loan!=null && prev!==Math.round(emp.previous_loan*100))
            fail(text('Previous Loan has changed. Get a fresh template.','تغيّرت السلف السابقة. حمّل النموذج من جديد.'));
        const actual=Math.round(base*days/3000);
        const remaining=prev+loan-repay;
        const net=actual-repay+bonus-deduct-modad;
        for(const [j,v] of [[4,actual],[8,remaining],[12,net]]) {
            if(v<0 && j===8) fail(text('Loan deduction exceeds the balance','استقطاع السلف يتجاوز الرصيد'));
            if(v<0 && j===12) fail(text('Net salary cannot be negative','لا يمكن أن يكون صافي الراتب سالباً'));
            if(v>99999999999) fail(labels[j]);
        }
        const method=methods.find(pair=>pair.includes(String(values[13]||'-').trim()))?.[0];
        if(!method) fail(labels[13]);
        const note=String(values[14]??'').trim();
        if(note.length>500) fail(labels[14]);
        return {employee_id:emp.employee_id,employee_code:emp.employee_code,employee_name:emp.employee_name,
            payroll_name_ar:emp.payroll_name_ar,payroll_only:emp.payroll_only===true,month_year:month,days:days/100,base_salary:base/100,
            actual_salary:actual/100,previous_loan:prev/100,new_loan:loan/100,loan_deduction:repay/100,
            remaining_loan:remaining/100,bonus:bonus/100,deductions:deduct/100,modad:modad/100,net_pay:net/100,
            payment_method:method,payroll_note:note};
    }
    function direct(emp,fields,month) {
        const values=columns.map(([k])=>fields[k]);
        return calculate(emp,values,month,headings(currentLang==='ar'),message=>{throw new RangeError(message);});
    }
    const totalLabel=ar=>ar?'الإجمالي':'Total';
    const totalFormula=(col,last)=>'SUM('+col+'2:'+col+last+')';
    // A totals row may sum only money columns. Require exact formulas for every amount.
    function hasTotals(sheet,n) {
        const label=sheet['A'+n];
        if(n<3 || label?.f!=null || label?.F || ![totalLabel(true),totalLabel(false)].includes(label?.v))return false;
        if(['B','N','O'].some(col=>{
            const cell=sheet[col+n];
            return cell?.f!=null || cell?.F || (cell?.v!=null && cell.v!=='');
        }))return false;
        return [...'CDEFGHIJKLM'].every(col=>{
            const cell=sheet[col+n];
            if(col==='C'&&!cell?.F&&cell?.f==null&&(cell?.v==null||cell.v===''))return true;
            const formula=cell?.f?.toUpperCase();
            return !cell?.F && (formula===totalFormula(col,n-1) || (n===3&&formula==='SUM('+col+'2)'));
        });
    }
    function addTotals(sheet,data,ar,first) {
        const last=data.length;
        const totals=data[0].map((_,j)=>{
            if(!j)return totalLabel(ar);
            if(j<first || j>12)return '';
            // Give readers without a calculation engine an accurate initial value.
            let cents=0;
            for(let i=1;i<last;i++)cents+=Math.round(Number(data[i][j]||0)*100);
            return {t:'n',v:cents/100,f:totalFormula(XLSX.utils.encode_col(j),last)};
        });
        XLSX.utils.sheet_add_aoa(sheet,[totals],{origin:'A'+(last+1)});
    }
    // Only our exact template title can skip confirmation. A different explicit
    // year and month must never be imported into the selected period.
    function worksheetToConfirm(tab,month) {
        if(tab===title(month))return null;
        const name=tab.replace(/\p{Cf}/gu,'').replace(/\s+/g,' ').trim();
        // Excel adds a copy number such as “(2)” after a duplicated tab.
        const tokens=name.toLowerCase().replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632))
            .replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-1776)).replace(/[\u064B-\u065F]/g,'')
            .replace(/\s*\(\d{1,3}\)$/,'').replace(/(^|\D)((?:19|20)\d{2})(0[1-9]|1[0-2])(?!\d)/g,'$1$2-$3')
            .match(/\p{L}+|\d+/gu)||[];
        const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
        const arabic=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
        const namedMonth=token=>1+months.findIndex((m,j)=>
            m===token||m.slice(0,3)===token||(m==='september'&&token==='sept')||arabic[j].replace('أ','ا')===token.replace('أ','ا'));
        if(tokens.length===1&&namedMonth(tokens[0])&&namedMonth(tokens[0])!==Number(month.slice(5)))
            throw new RangeError(text(`Worksheet “${name}” does not match ${month}. Choose the correct month.`,
                `الورقة «${name}» لا تطابق الشهر ${month}. اختر الشهر الصحيح.`));
        for(const [i,year] of tokens.entries()) {
            if(!/^\d{4}$/.test(year))continue;
            for(const token of [tokens[i-1],tokens[i+1]]) {
                if(!token)continue;
                const number=/^\d{1,2}$/.test(token)?Number(token):namedMonth(token);
                if(!number||number>12)continue;
                const period=year+'-'+String(number).padStart(2,'0');
                if(period!==month)throw new RangeError(text(
                    `This worksheet is for ${period}. Select ${period} in Payroll or upload the file for ${month}.`,
                    `هذه الورقة لشهر ${period}. اختر ${period} في الرواتب أو ارفع ملف شهر ${month}.`));
            }
        }
        return name||text('Untitled','بدون عنوان');
    }
    // An omitted identifier can only be inferred from one unambiguous roster match.
    const identityText=value=>String(value??'').normalize('NFC').replace(/\p{Cf}/gu,'').trim().replace(/\s+/g,' ');
    function employeeNumber(value) {
        const code=latinDigits(identityText(value).toUpperCase());
        const mq=/^(?:MQ ?[\p{Pd}−]? ?)?(\d+)$/u.exec(code);
        return mq?'MQ-'+mq[1].replace(/^0+/,'').padStart(2,'0'):code;
    }
    const employeeName=value=>identityText(value).toLowerCase().replace(/[\u0640\u064B-\u065F\u0670]/g,'')
        .replace(/[إأآٱ]/g,'ا');
    function employeeMatcher(inputs,month,added,inferred) {
        const roster=new Map(),names=new Map(),seen=new Map();
        const index=(map,key,emp)=>{
            if(key)map.set(key,map.has(key)&&map.get(key)!==emp?null:emp);
        };
        function remember(emp) {
            index(roster,employeeNumber(emp.employee_code),emp);
            if(emp.payroll_only)index(roster,employeeNumber(emp.source_code),emp);
            for(const value of [emp.employee_name,emp.payroll_name_ar])index(names,employeeName(value),emp);
        }
        inputs.forEach(remember);
        return (values,n,fail)=>{
            const code=employeeNumber(values[0]),label=identityText(values[1]),name=employeeName(label);
            const codeError=(en,ar)=>fail('A'+n+' · '+text(en,ar));
            let emp=code?roster.get(code):names.get(name);
            if(emp===null)codeError('Multiple profiles match. Use a unique number from the template.',
                'تطابق أكثر من سجل. استخدم رقماً فريداً من النموذج.');
            if(!emp) {
                if(!name||typeof values[1]!=='string'||label.length>120||/^[=+@-]/.test(label))
                    fail('B'+n+' · '+text('Enter a name for this payroll-only person (up to 120 characters).',
                        'أدخل اسماً صالحاً لسجل الرواتب فقط (١٢٠ حرفاً كحد أقصى).'));
                if(names.has(name))codeError('This name is already on the roster. Check the number.',
                    'هذا الاسم مسجل بالفعل. تحقق من الرقم.');
                if(code&&(!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(code)||code.startsWith('PR-')||
                    (code.startsWith('MQ')&&!/^MQ-(?:\d{2}|[1-9]\d{2,})$/.test(code))))
                    codeError('Check this number or leave it blank for a new payroll name.',
                        'تحقق من الرقم أو اتركه فارغاً لإضافة اسم للرواتب فقط.');
                emp={employee_id:'pending:'+n,employee_name:label,employee_code:code||'',
                    source_code:code||null,payroll_only:true,previous_loan:null};
                added.push(emp);
                remember(emp);
            } else if(!code||!label)inferred.push({n,emp});
            if(emp.released)codeError('Payslip already released for '+month+'.','صدرت قسيمة هذا الموظف لشهر '+month+'.');
            if(emp.future_release)codeError('A later payslip has already been released. Check the selected month.',
                'صدرت قسيمة لهذا الموظف لشهر لاحق. تحقق من الشهر المحدد.');
            if(!emp.employee_id||!identityText(emp.employee_name))codeError('Incomplete employee profile. Check payroll setup.',
                'بيانات الموظف غير مكتملة. راجع إعداد الرواتب.');
            if(seen.has(emp.employee_id))codeError('Duplicate employee. First listed in A'+seen.get(emp.employee_id)+'.',
                'الموظف مكرر. ظهر أولاً في A'+seen.get(emp.employee_id)+'.');
            if(label&&(!name||![emp.employee_name,emp.payroll_name_ar].some(v=>employeeName(v)===name))) {
                const expected=identityText(display(emp,'employee_name',currentLang==='ar'));
                fail('B'+n+' · '+text('Name mismatch. Verify A'+n+' before editing. The registered name for '+emp.employee_code+' is “'+expected+'”.',
                    'الاسم غير مطابق. تحقق من A'+n+' قبل التعديل. الاسم المسجل للرقم '+emp.employee_code+' هو «'+expected+'».'));
            }
            seen.set(emp.employee_id,n);
            return emp;
        };
    }
    // Only a plain two-decimal money format can propose a replacement. Compare
    // the displayed text with independent rounding of the underlying number.
    const twoDecimals=new Intl.NumberFormat('en-US',{
        useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2
    });
    function reviewMoneyCell(cell,value,address,key,rounding) {
        if(cell?.t!=='n'||!Number.isFinite(value)||value<0||value>=1e9||
           value===Math.round(value*100)/100)return value;
        if(cell.z!=='0.00'&&cell.z!=='#,##0.00')return value;
        const shown=twoDecimals.format(value);
        if(Number(shown)>=1e9||cell.w?.replace(/,/g,'')!==shown)return value;
        rounding.push({address,key,original:String(value),shown});
        return Number(shown);
    }
    // Read only workbook metadata for the picker. Never combine worksheets.
    function worksheets(buffer) {
        const book=XLSX.read(buffer,{type:'array',sheets:[]});
        const tabs=book.SheetNames.map((name,index)=>({name,index})).filter(t=>!book.Workbook?.Sheets?.[t.index]?.Hidden);
        if(!tabs.length)throw new RangeError(text('No visible worksheets.','لا توجد أوراق عمل ظاهرة.'));
        return tabs;
    }
    // Calculated cells are discarded. Workbook formulas are never evaluated or saved.
    function parse(buffer,inputs,month,corrections,index) {
        const book=XLSX.read(buffer,{type:'array',sheets:index??0,cellFormula:true,cellDates:true,cellNF:true,sheetStubs:true});
        if(index===undefined&&book.SheetNames.length===1)index=0;
        if(!Number.isInteger(index)||!book.SheetNames[index]||book.Workbook?.Sheets?.[index]?.Hidden)
            throw new RangeError(text('Select a visible payroll worksheet.','اختر ورقة رواتب ظاهرة.'));
        const tab=book.SheetNames[index];
        const sheet=book.Sheets[tab];
        const confirmTab=worksheetToConfirm(tab,month);
        if(!sheet?.['!ref'])throw new RangeError(text('The selected worksheet is empty.','ورقة العمل المحددة فارغة.'));
        // Formatting alone can extend Excel's used range thousands of rows past the payroll.
        let last=0;
        for(const [addr,cell] of Object.entries(sheet)) {
            if(addr.startsWith('!')||(!cell.F&&cell.f==null&&cell.t!=='e'&&(cell.v==null||cell.v==='')))continue;
            if(!/^[A-O][1-9]\d*$/.test(addr))throw new RangeError(text('Unexpected data outside columns A–O at ',
                'توجد بيانات خارج الأعمدة A–O في الخلية ')+addr);
            last=Math.max(last,Number(addr.slice(1)));
        }
        const footer=hasTotals(sheet,last);
        if(last-(footer?1:0)>1001)throw new RangeError(text('Use up to 1,000 payroll rows.','الحد الأقصى ١٠٠٠ صف للرواتب.'));
        if(last<2)throw new RangeError(text('No payroll rows below the headings.','لا توجد صفوف رواتب تحت العناوين.'));
        for (const [addr,cell] of Object.entries(sheet)) {
            if(addr.startsWith('!')) continue;
            if(footer && Number(addr.slice(1))===last)continue;
            if(/^[EIM]\d+$/.test(addr)&&Number(addr.slice(1))>=2) continue;
            if(cell.F || cell.t==='e' || cell.f!=null) throw new RangeError(
                text('Use a plain value in cell ','أدخل قيمة مباشرة في الخلية ')+addr);
        }
        const [header,...rows]=XLSX.utils.sheet_to_json(sheet,{range:'A1:O'+last,header:1,raw:true,defval:null,blankrows:true});
        if(footer)rows.pop();
        const clean=v=>String(v??'').trim().replace(/[\u064B-\u065F]/g,'').replace(/[إأآ]/g,'ا').replace(/\s+/g,' ');
        const ar=clean(header[0])===columns[0][2];
        const labels=headings(ar);
        const aliases=ar?{6:['السلف الجديدة'],9:['المكافآت','المكافئات'],14:['ملاحظات']}:{14:['Notes']};
        const bad=labels.findIndex((label,i)=>![label,...aliases[i]||[]].some(title=>clean(title)===clean(header[i])));
        if(bad>=0)throw new RangeError(XLSX.utils.encode_col(bad)+'1 · '+text(
            `Expected “${labels[bad]}”. Use the 15 payroll columns in template order.`,
            `العنوان المطلوب «${labels[bad]}». استخدم أعمدة الرواتب الخمسة عشر بترتيب النموذج.`));
        const added=[],inferred=[];
        const matchEmployee=employeeMatcher(inputs,month,added,inferred);
        const parsed=[],rounding=[],invalidDays=[],placeholders=[];
        rows.forEach((values,i)=>{
            if(values.every((v,j)=>[4,8,12].includes(j)||v==null||v==='')) return;
            const fail=msg=>{throw new RangeError(text('Row ','الصف ')+(i+2)+' · '+msg);};
            // A number alone contains no payroll input. Report it before applying any import.
            if(/^MQ-\d+$/.test(employeeNumber(values[0]))&&values.slice(1).every(v=>v==null||v==='')&&
                !['E','I','M'].some(col=>sheet[col+(i+2)]?.f!=null||sheet[col+(i+2)]?.F)) {
                placeholders.push('A'+(i+2)+' · '+employeeNumber(values[0]));
                return;
            }
            const emp=matchEmployee(values,i+2,fail);
            const dayCell='C'+(i+2);
            values[2]=normalizeDays(values[2])??normalizeDays(corrections?.get(dayCell));
            if(values[2]===null) {
                invalidDays.push({address:dayCell,code:emp.employee_code,name:display(emp,'employee_name',currentLang==='ar')});
                return;
            }
            for(const j of [3,5,6,7,9,10,11])values[j]=excelAmount(values[j]);
            if(emp.previous_loan!=null && (values[5]==null || values[5]==='')) values[5]=emp.previous_loan;
            for(const j of [3,5,6,7,9,10,11]) {
                if(j===5 && emp.previous_loan!=null)continue;
                const address=XLSX.utils.encode_col(j)+(i+2);
                values[j]=reviewMoneyCell(sheet[address],values[j],address,columns[j][0],rounding);
            }
            parsed.push(calculate(emp,values,month,labels,fail,i+2));
        });
        if(invalidDays.length) {
            const error=new RangeError(invalidDays[0].address+' · '+text(
                'Enter paid days from 0 to 31 with up to two decimal places.',
                'أدخل عدد الأيام المدفوعة من ٠ إلى ٣١ بمنزلتين عشريتين على الأكثر.'));
            error.invalidDays=invalidDays;
            throw error;
        }
        if(!parsed.length)throw new RangeError(text('No employee rows with payroll data.','لا توجد صفوف موظفين بها بيانات رواتب.'));
        return {rows:parsed,confirmTab,added,inferred,rounding,placeholders};
    }
    function workbook(rows,month,ar,template) {
        const data=[headings(ar)];
        for(const r of [...rows].sort(order)) {
            const base=r.base_salary==null || r.base_salary===''?null:Number(r.base_salary);
            const prior=Number(r.previous_loan??0);
            const row=template?{...r,days:30,base_salary:base,actual_salary:base??0,previous_loan:prior,
                remaining_loan:prior,net_pay:base??0,payment_method:'-'}:r;
            data.push(columns.map(([key],j)=>{
                const value=display(row,key,ar);
                return value==null?'':j>=2&&j<=12?Number(value):String(value);
            }));
        }
        const sheet=XLSX.utils.aoa_to_sheet(data);
        sheet['!cols']=[19,32,13,19,19,19,18,20,22,16,16,16,20,21,38].map(wch=>({wch}));
        for(let i=2;i<=data.length;i++) {
            for(const [col,f] of Object.entries(formulas(i))) sheet[col+i].f=f;
        }
        return serialize(sheet,data,ar,template,title(month),false);
    }
    function earlierReport(records,ar) {
        const headers=Object.keys(records[0]);
        const data=[headers,...records.map(row=>headers.map((key,j)=>{
            const value=row[key];
            if(value==null)return '';
            return j>=3&&j<=12?Number(value):String(value);
        }))];
        const sheet=XLSX.utils.aoa_to_sheet(data);
        sheet['!cols']=headers.map((k,i)=>({wch:i===0?39:Math.max(k.length+3,22)}));
        return serialize(sheet,data,ar,false,'Payroll',true);
    }
    function serialize(sheet,data,ar,template,tab,legacy) {
        if(data.length<2)throw Error('Empty payroll');
        addTotals(sheet,data,ar,legacy?3:2);
        const book=XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book,sheet,tab);
        const zip=XLSX.CFB.read(new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'})),{type:'array'});
        const part=path=>XLSX.CFB.find(zip,'/xl/'+path);
        const replace=(file,s)=>{file.content=new TextEncoder().encode(s);file.size=file.content.length;};
        const file=part('worksheets/sheet1.xml');
        const xml=new DOMParser().parseFromString(new TextDecoder().decode(file.content),'application/xml');
        const ns=xml.documentElement.namespaceURI;
        const add=(node,key,attrs)=>{
            const child=xml.createElementNS(ns,key);
            for(const [k,v] of Object.entries(attrs)) child.setAttribute(k,v);
            node.append(child);
            return child;
        };
        const bookFile=part('workbook.xml');
        const wb=new DOMParser().parseFromString(new TextDecoder().decode(bookFile.content),'application/xml');
        const calc=wb.querySelector('calcPr')||wb.createElementNS(ns,'calcPr');
        calc.setAttribute('calcMode','auto');
        calc.setAttribute('fullCalcOnLoad','1');
        if(!calc.parentNode)wb.documentElement.append(calc);
        replace(bookFile,new XMLSerializer().serializeToString(wb));
        const view=xml.querySelector('sheetView');
        if(ar) view.setAttribute('rightToLeft','1');
        add(view,'pane',{xSplit:2,ySplit:1,topLeftCell:'C2',activePane:'bottomRight',state:'frozen'});
        for(const tr of xml.querySelectorAll('sheetData row')) {
            const n=Number(tr.getAttribute('r'));
            const total=n===data.length+1;
            tr.setAttribute('ht',n===1?'38':total?'34':'30');
            tr.setAttribute('customHeight','1');
            for(const c of tr.children) {
                const col=c.getAttribute('r')[0];
                // SheetJS emits empty strings as text. Excel arithmetic needs real blanks.
                // Keep the cell itself so empty inputs still have their border and number format.
                if(n>1 && !total && col>=(legacy?'D':'C') && col<='M' && c.getAttribute('t')==='str' && !c.textContent) {
                    c.removeAttribute('t');
                    c.replaceChildren();
                }
                const method=methods.findIndex(p=>p.includes(data[n-1]?.[13]));
                const firstMoney=legacy?'E':'D';
                const style=n===1?1:total?(col==='M'?12:col>=firstMoney&&col<'M'?11:10):
                    legacy?(col>='E'&&col<='M'?4:9):col==='C'?2:col==='D'?3:col==='N'&&method>0?5+method:
                    col==='M'?5:col>='E'&&col<='L'?4:9;
                c.setAttribute('s',style);
            }
        }
        if(template) {
            // Excel requires formatting and validations before SheetJS's ignoredErrors.
            const controls=xml.createDocumentFragment();
            const rules=add(controls,'conditionalFormatting',{sqref:'N2:N'+data.length});
            methods.slice(1).forEach((pair,i)=>{
                const rule=add(rules,'cfRule',{type:'cellIs',dxfId:i,priority:i+1,operator:'equal'});
                add(rule,'formula',{}).textContent='"'+pair[ar?1:0]+'"';
            });
            const validations=add(controls,'dataValidations',{count:1});
            add(add(validations,'dataValidation',{type:'list',allowBlank:1,showErrorMessage:1,sqref:'N2:N'+data.length}),
                'formula1',{}).textContent='"'+methods.map(p=>p[ar?1:0]).join(',')+'"';
            xml.querySelector('sheetData').after(controls);
        }
        replace(file,new XMLSerializer().serializeToString(xml));
        const styles=[
            ['627FB2','FFFFFF',0],['819DE0','FFFFFF',0],['A2C183','132A15',2],
            ['FFFFFF','101828',2],['EFF5FF','10284A',2],['CBE1F5','264F9B',0],
            ['DEEDC8','245638',0],['CEDCE2','244C60',0],['FFFFFF','101828',0],
            ['304D79','FFFFFF',0],['304D79','FFFFFF',4],['086567','FFFFFF',4]
        ];
        const fonts=styles.map(([,color])=>'<font><b/><sz val="11"/><color rgb="FF'+color+'"/><name val="Calibri"/></font>').join('');
        const fills=styles.map(([color])=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+color+'"/><bgColor indexed="64"/></patternFill></fill>').join('');
        const dxfs=styles.slice(5,8).map(([bg,fg])=>'<dxf><font><b/><color rgb="FF'+fg+'"/></font><fill><patternFill><bgColor rgb="FF'+bg+'"/></patternFill></fill></dxf>').join('');
        const edges=['left','right','top','bottom'].map(k=>'<'+k+' style="thin"><color rgb="FF2D3748"/></'+k+'>').join('');
        const xf=styles.map(([,,id],i)=>'<xf numFmtId="'+id+'" fontId="'+(i+1)+'" fillId="'+(i+2)+'" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>').join('');
        const base='<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>';
        replace(part('styles.xml'),'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
            '<styleSheet xmlns="'+ns+'"><fonts count="'+(styles.length+1)+'"><font><sz val="11"/><name val="Calibri"/></font>'+fonts+'</fonts>'+
            '<fills count="'+(styles.length+2)+'"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fills+'</fills>'+
            '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>'+edges+'<diagonal/></border></borders>'+
            '<cellStyleXfs count="1">'+base+'</cellStyleXfs><cellXfs count="'+(styles.length+1)+'">'+base+xf+'</cellXfs>'+
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="3">'+dxfs+'</dxfs></styleSheet>');
        return new Uint8Array(XLSX.CFB.write(zip,{fileType:'zip',type:'array',compression:true}));
    }
    function download(rows,month,template=false,legacy=false) {
        const bytes=legacy?earlierReport(rows,currentLang==='ar'):workbook(rows,month,currentLang==='ar',template);
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
        link.download='SYS-HR-'+(legacy?'SAR':'Payroll')+'-'+month+(template?'-template':'')+'.xlsx';
        document.body.append(link);
        try {link.click();} finally {link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),60000);}
    }
    return {columns,methods,direct,headings,display,order,worksheets,parse,normalizeDays,instructions,workbook,download};
})();
