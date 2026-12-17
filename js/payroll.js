// A review is held only in memory for the current authenticated view.
const payroll = (() => {
    const L = (en, ar) => currentLang === 'ar' ? ar : en;
    const $ = id => document.getElementById(id);
    const safe = value => escapeHTML(String(value ?? '—'));
    const validMonth = value => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
    const sheet = window.PayrollSheet;
    const modern = row => !!sheet && row?.days != null;
    const labels = () => ({
        base_salary: L('Base salary','الراتب الأساسي'),
        housing_allowance: L('Housing','بدل السكن'),
        transportation_allowance: L('Transport','بدل النقل'),
        other_allowances: L('Other allowances','بدلات أخرى'),
        commission: L('Commission','العمولة'),
        overtime_pay: L('Overtime pay','أجر العمل الإضافي'),
        deductions: L('Deductions','الاستقطاعات'),
        net_pay: L('Net pay','صافي الراتب')
    });
    const hoursLabel = () => L('Recorded overtime (h)','ساعات العمل الإضافي المسجلة');
    const grossLabel = () => L('Gross pay','إجمالي الأجر');
    const nameLabel = () => L('Employee','الموظف');
    const periodLabel = () => L('Pay period','شهر الراتب');
    const tabs = () => ({
        dashboard: L('Payslips','مسيرات الرواتب'), attendance: L('Absences','الغياب'),
        commissions: L('Commissions','العمولات'), loans: L('Loans','القروض'),
        eos: L('End of service','نهاية الخدمة'), settings: L('Settings','الإعدادات')
    });
    const button = (action, text, primary=false) =>
        `<button type="button" class="pr-btn${primary?' pr-primary':''}" onclick="payroll.${action}">${text}</button>`;
    const note = (text, error=false) => `<p class="pr-note${error?' pr-error':''}" role="status">${text}</p>`;
    const money = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
    const fmt = value => value == null ? '—' : money.format(value);
    const cents = value => {
        if (!['string','number'].includes(typeof value) || !/^\d{1,9}(\.\d{1,2})?$/.test(String(value))) return null;
        return Math.round(Number(value)*100);
    };
    const sum = values => {
        let total = 0;
        for (const value of values) {
            const amount = cents(value);
            if (amount == null) return null;
            total += amount;
            if (!Number.isSafeInteger(total)) return null;
        }
        return total/100;
    };
    const earnings = ['base_salary','housing_allowance','transportation_allowance','other_allowances','commission','overtime_pay'];
    const gross = row => modern(row)?sum([row.actual_salary,row.bonus]):sum(earnings.map(key=>row[key]));
    const withheld = row => modern(row)?sum([row.loan_deduction,row.deductions,row.modad]):row.deductions;
    const mismatch = r => gross(r) == null || cents(withheld(r)) == null || cents(r.net_pay) == null ||
        Math.round(gross(r)*100) - cents(withheld(r)) !== cents(r.net_pay);
    const displayMonth = month => validMonth(month) ? new Date(month+'-01T12:00Z')
        .toLocaleDateString(L('en-GB','ar-SA-u-ca-gregory'),{month:'long',year:'numeric'}) : '—';
    let session;
    function access() {
        const p = currentUserProfile;
        if (!currentUser?.id || currentView !== 'payroll' || !p || p.id !== currentUser.id ||
            p.is_active === false || p.profileUnavailable || window.originalUserRole || !hasExplicitPageGrant('payroll')) return '';
        return (isAdminRole(currentUserRole) && isAdminRole(p.role)) ||
            ['FINANCE MANAGER','ACCOUNTANT MANAGER'].includes(normalizeAccessValue(p.job_title_en || p.job_title))
            ? 'manager' : 'self';
    }
    function valid(s, manager=false) {
        return !!s && session === s && s.epoch === viewSessionEpoch && s.user === currentUser?.id &&
            s.scope === access() && (!manager || s.manager);
    }
    function reset() {
        session = null;
        $('pePeople')?.close();
        $('peDecision')?.close();
        $('peWorksheet')?.close();
        $('peDays')?.close();
        $('peRounding')?.close();
        $('payrollSlip')?.remove();
        $('payrollWorkspace')?.remove();
        for (const id of ['payrollLogSalesModal','payrollLogAbsenceModal','payrollNewLoanModal']) {
            const modal = $(id);
            modal?.classList.remove('active','show');
            modal?.querySelector('form')?.reset();
            modal?.querySelector('select')?.replaceChildren();
        }
    }
    async function render() {
        reset();
        const scope = access();
        if (!scope) return note(L('Payroll access unavailable','لا تتوفر صلاحية الوصول إلى الرواتب'),true);
        const manager = scope === 'manager';
        const s = session = {scope,manager,epoch:viewSessionEpoch,user:currentUser.id,
            month:manager?getRiyadhDateISO().slice(0,7):'', tab:'dashboard', busy:false};
        const body = await content(s);
        if (!valid(s)) return '';
        return `<section id="payrollWorkspace">
            <div class="pr-head"><div><h2>${manager?L('Payroll','الرواتب'):L('My payslips','قسائم راتبي')}</h2>
            <span>${manager?L('Monthly register','سجل الرواتب الشهري'):L('Released payslips','قسائم الرواتب الصادرة')} · SAR</span></div>
            ${manager?`<label>${periodLabel()} <input type="month" id="payrollMonth" value="${s.month}" onchange="payroll.month(this)"></label>`:''}</div>
            ${manager?`<nav class="pr-tabs">${Object.entries(tabs()).map(([key,text])=>
                `<button data-tab="${key}" aria-pressed="${s.tab===key}" onclick="payroll.tab('${key}')">${text}</button>`).join('')}</nav>`:''}
            <div id="prBody">${body}</div></section>`;
    }
    const failed = () => note(L('Unable to load payroll records','تعذر تحميل بيانات الرواتب'),true);
    async function content(s) {
        try {
            if (s.tab !== 'dashboard') return await extra(s);
            const data = s.manager ? await db.fetchReleasedPayslips(s.month) : await db.fetchReleasedPayslips(null, currentUser.id);
            if (!valid(s)) return '';
            if (!Array.isArray(data)) throw new Error();
            s.rows = data.filter(r=>(s.manager?r.month_year===s.month:r.employee_id===s.user) &&
                (r.status === undefined || ['RELEASED','PAID'].includes(String(r.status).toUpperCase())));
            const keys = s.rows.map(r=>r.month_year+'/'+(r.payroll_person_id||r.employee_id));
            s.duplicates = keys.length!==new Set(keys).size;
            return register(s);
        } catch {
            return (s.manager ? failed() : note(L('Unable to load your payslips','تعذر تحميل قسائم راتبك'),true)) +
                button('refresh()',L('Retry','إعادة المحاولة'));
        }
    }
    async function refresh(tab=session?.tab,month=session?.month) {
        if (!valid(session) || session.busy || session.draft || session.editor || !Object.hasOwn(tabs(),tab) ||
            (!session.manager && tab!=='dashboard')) return;
        const s = session = {...session,month,tab,rows:null};
        $('payrollSlip')?.remove();
        document.querySelectorAll('.pr-tabs button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===tab));
        $('prBody').innerHTML = note(L('Loading…','جارٍ التحميل…'));
        const html = await content(s);
        if (valid(s)) $('prBody').innerHTML = html;
    }
    function month(input) {
        if (!valid(session,true) || session.busy || session.draft || session.editor || !validMonth(input.value)) {
            input.value = session?.month || '';
            return;
        }
        return refresh(session.tab,input.value);
    }
    const currentRows = s => s.draft || s.rows;
    function filtered(s) {
        const term = $('prFind')?.value?.trim().toLocaleLowerCase() || '';
        return currentRows(s).filter(r => [r.employee_name,r.employee_code,r.payroll_name_ar,r.month_year,displayMonth(r.month_year),s.manager?r.employee_id:'']
            .some(v=>String(v||'').toLocaleLowerCase().includes(term)));
    }
    function register(s) {
        const review = !!s.draft;
        return `<div class="pr-panel">
            <div class="pr-tools"><input id="prFind" type="search" autocomplete="off" oninput="payroll.filter()"
                placeholder="${s.manager?L('Search employees','بحث بالاسم'):L('Search months','بحث بالشهر')}"
                aria-label="${L('Search payslips','البحث في القسائم')}">
            ${s.manager && !review?`${button('report()',L('Export report','تصدير التقرير'))}
                ${s.rows.some(modern)&&s.rows.some(r=>!modern(r))?button('report(true)',L('Export earlier format','تصدير الصيغة السابقة')):''}
                ${button('template()',L('Get template','تحميل النموذج'))}
                <input type="file" id="prFile" hidden accept=".xlsx" onchange="payroll.upload(this)">
                ${button('choose()',sheet?L('Import Excel','استيراد إكسل'):L('Review Excel file','مراجعة ملف إكسل'),!sheet)}
                ${sheet?button('editPayroll()',L('Enter payroll','إدخال الرواتب'),true):''}`:''}</div>
            ${s.manager && !review && !s.rows.length?note(sheet?L('Choose Enter payroll to start or resume your private draft. You can also use Excel.',
                'اختر إدخال الرواتب لبدء مسودتك الخاصة أو متابعتها. يمكنك أيضاً استخدام إكسل.'):instructions()):''}
            ${s.duplicates && !review?note(L('Multiple payslips found for the same employee and month. Totals include every slip.','توجد عدة قسائم لنفس الموظف والشهر. تشمل الإجماليات جميع القسائم.'),true):''}
            <div id="prFeedback" aria-live="polite"></div><div id="prResults">${results(s,currentRows(s))}</div>
            ${review?`<div class="pr-review"><strong>${L('Review before release','مراجعة قبل الإصدار')} · ${displayMonth(s.month)}</strong>
                <p>${modern(s.draft[0])?L('Verify days, loans, Modad and net amounts. PR records stay visible only to payroll managers. Employees see their own payslips.','راجع الأيام والسلف ومُدد وصافي الرواتب. تظهر سجلات PR لمسؤولي الرواتب فقط. يرى كل موظف قسيمته.'):L('Verify all amounts and overtime against approved records. Release makes the entire batch visible to employees immediately.','راجع المبالغ والساعات مع السجلات المعتمدة. تظهر الدفعة كاملة للموظفين فور إصدارها.')}</p>
                <label><input id="prApprove" type="checkbox" onchange="document.getElementById('prRelease').disabled=!this.checked">
                <span>${L('I verified the full batch','راجعت جميع القسائم')} (${s.draft.length}) · ${modern(s.draft[0])?L('Net Salary','صافي الراتب'):labels().net_pay} <bdi>${fmt(sum(s.draft.map(r=>r.net_pay)))} SAR</bdi></span></label>
                <div class="pr-tools">${s.editor?
                    button('cancel()',L('Save and exit','حفظ وخروج'))+button('editPayroll()',L('Edit draft','تعديل المسودة')):
                    button('cancel()',L('Discard batch','إلغاء الدفعة'))}
                <button class="pr-btn pr-primary" id="prRelease" disabled onclick="payroll.release()">${L('Release all','إصدار الكل')}</button></div></div>`:''}
        </div>`;
    }
    function fieldValue(r,key) {
        const value=sheet.display(r,key,currentLang==='ar');
        if(['employee_code','employee_name','payment_method','payroll_note','days'].includes(key)) return safe(value||value===0?value:'—');
        return fmt(value);
    }
    const dayCount = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
    // Sum the rounded amounts for each employee, including those outside the release selection.
    function totalRow(rows) {
        if(!rows.length)return '';
        const complete=rows.filter(Boolean);
        const partial=complete.length!==rows.length;
        const label=partial?L('Subtotal','الإجمالي الجزئي'):L('Total','الإجمالي');
        const count=partial?L(complete.length+' of '+rows.length+' valid',complete.length+' من '+rows.length+' مكتمل'):
            L(rows.length+' visible',rows.length+' ظاهر');
        const labels=sheet.headings(currentLang==='ar');
        const amounts=sheet.columns.slice(2,13).map(([key],i)=>{
            const value=complete.length?sum(complete.map(r=>r[key])):null;
            const display=key==='days'&&value!==null?dayCount.format(value):fmt(value);
            return `<td data-total="${key}" data-label="${labels[i+2]}"><bdi dir="ltr">${display}</bdi></td>`;
        }).join('');
        return `<tr class="pr-sum${partial?' pr-partial':''}"><th scope="row">${label}</th>
            <td>${count}</td>${amounts}<td colspan="2" aria-hidden="true"></td></tr>`;
    }
    function salaryGrid(rows,indices,review) {
        const titles=sheet.headings(currentLang==='ar');
        const headers=titles.map(label=>`<th scope="col">${label}</th>`).join('');
        const cells=[...rows].sort(sheet.order).map(r=>`<tr>${sheet.columns.map(([key],i)=>{
            const value=fieldValue(r,key);
            let content=i===1?button('open('+indices.get(r)+')',value):value;
            if(review&&i===0)content=`<label class="pe-check pr-pick"><input type="checkbox" class="pr-remove"
                aria-label="${L('Select for deletion','تحديد للحذف')} ${safe(r.employee_code)}"
                value="${indices.get(r)}" onchange="payroll.reviewSelection()">${value}</label>`;
            if(review&&i===1)content+=`<button type="button" class="pe-delete-row"
                aria-label="${L('Delete row','حذف الصف')} ${safe(r.employee_code)}"
                onclick="payroll.deleteRow(${indices.get(r)})">${L('Delete row','حذف الصف')}</button>`;
            const tone=i===13?r.payment_method:key;
            return `<td data-field="${safe(tone)}" data-label="${titles[i]}"><bdi>${content}</bdi></td>`;
        }).join('')}</tr>`).join('');
        const controls=review?`<div class="pr-removals">
            <label class="pe-check"><input type="checkbox" id="prRemoveAll" onchange="payroll.reviewSelection(this.checked)">
                ${L('Select visible for deletion','تحديد الصفوف الظاهرة للحذف')}</label>
            <button type="button" class="pr-btn pe-delete-selected" id="prDeleteSelected" disabled onclick="payroll.deleteSelected()">
                ${L('Delete selected','حذف المحدد')} (<span id="prRemoveCount">0</span>)</button>
            <small>${L('Changing the search clears this selection.','تغيير البحث يلغي هذا التحديد.')}</small>
        </div>`:'';
        return `${controls}<div class="pr-grid-wrap" tabindex="0" role="region" aria-label="${L('Monthly payroll','مسير الرواتب الشهري')}">
            <table class="pr-sheet"><thead><tr>${headers}</tr></thead><tbody>${cells}</tbody><tfoot>${totalRow(rows)}</tfoot></table></div>`;
    }
    function results(s,rows) {
        if (!rows.length) return note(currentRows(s).length?L('No matching payslips','لا توجد قسائم مطابقة'):
            L('No payslips released yet','لم تصدر قسائم بعد'));
        const fields = labels();
        const values = [[L('Payslips','القسائم'),rows.length],[grossLabel(),fmt(sum(rows.map(gross)))],
            [rows.some(modern)?L('Total withheld','إجمالي الاستقطاعات'):fields.deductions,fmt(sum(rows.map(withheld)))],
            [rows.some(modern)?L('Net Salary','صافي الراتب'):fields.net_pay,fmt(sum(rows.map(r=>r.net_pay)))]];
        const indices = new Map(currentRows(s).map((r,i)=>[r,i]));
        const grid=s.manager?rows.filter(modern):[];
        const compact=s.manager?rows.filter(r=>!modern(r)):rows;
        const headers = [s.manager?nameLabel():periodLabel(),grossLabel(),fields.deductions,fields.net_pay,L('Details','التفاصيل')];
        const warning = rows.some(mismatch) ? note(L('Some breakdowns are incomplete or do not balance. Check marked slips.','بعض القسائم غير مكتملة أو غير متوازنة. راجع القسائم المحددة.'),true) : '';
        return `${s.manager?`<div class="pr-totals">${values.map(([k,v])=>`<div>${k}<b dir="ltr">${v}</b></div>`).join('')}</div>`:''}
            ${warning}${grid.length?salaryGrid(grid,indices,s.draft&&s.editor):''}${compact.length?table(headers,compact.map(r=>[
                `<strong>${s.manager?safe(r.employee_name):displayMonth(r.month_year)}</strong>${mismatch(r)?` <small>${L('Check','مراجعة')}</small>`:''}`,
                fmt(gross(r)),fmt(cents(withheld(r))==null?null:withheld(r)),
                `<strong>${fmt(cents(r.net_pay)==null?null:r.net_pay)}</strong>`,
                button(`open(${indices.get(r)})`,L('View slip','عرض القسيمة'))
            ])):''}`;
    }
    function table(headers,rows) {
        if (!rows.length) return note(L('No records','لا توجد سجلات'));
        return `<table class="pr-table"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead>
            <tbody>${rows.map(row=>`<tr>${row.map((value,i)=>`<td data-label="${headers[i]}"><bdi>${value}</bdi></td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }

    function open(index) {
        const s = session;
        if (!valid(s)) return;
        const row = currentRows(s)?.[index];
        if (!row || (!s.manager && row.employee_id !== s.user)) return;
        $('payrollSlip')?.remove();
        const dialog = document.createElement('dialog');
        dialog.id = 'payrollSlip';
        dialog.setAttribute('aria-labelledby','prSlipTitle');
        const fields = labels();
        const line = (label,value) => `<div><dt>${label}</dt><dd dir="ltr">${fmt(value)}</dd></div>`;
        const item = key => line(fields[key],cents(row[key])==null?null:row[key]);
        dialog.innerHTML = `<div class="pr-head"><h2 id="prSlipTitle">${s.draft?L('Draft','مسودة'):L('Payslip','قسيمة الراتب')}</h2>
            <bdi>${displayMonth(row.month_year)}</bdi></div><p><strong>${modern(row)?fieldValue(row,'employee_name'):safe(row.employee_name)}</strong> · SAR</p>
            ${s.manager?`<small>${L('Employee ID','معرف الموظف')} · <bdi>${safe(row.employee_code||row.employee_id)}</bdi></small>`:''}
            <dl>${modern(row)?[2,3,4,5,6,7,8,9,10,11,13,14,12].map(i=>
                `<div><dt>${sheet.headings(currentLang==='ar')[i]}</dt><dd><bdi>${fieldValue(row,sheet.columns[i][0])}</bdi></dd></div>`).join(''):`${earnings.map(item).join('')}${line(hoursLabel(),cents(row.overtime_hours)==null?null:row.overtime_hours)}
            ${line(grossLabel(),gross(row))}${item('deductions')}${item('net_pay')}`}</dl>
            ${mismatch(row)?note(L('Incomplete or inconsistent breakdown. Contact payroll.','تفاصيل غير مكتملة أو مبالغ غير متطابقة. تواصل مع مسؤول الرواتب.'),true):''}
            <div class="pr-tools">${button('close()',L('Close','إغلاق'))}
            ${s.draft?'':button('print()',L('Print / Save PDF','طباعة / حفظ PDF'),true)}</div>`;
        document.body.append(dialog);
        dialog.onclose = ()=>dialog.remove();
        dialog.showModal();
    }
    function writeBook(data,name) {
        if(sheet&&name==='SAR')return sheet.download(data,session.month,false,true);
        const worksheet = XLSX.utils.json_to_sheet(data);
        worksheet['!cols'] = Object.keys(data[0]).map((k,i)=>({wch:i===0?39:Math.max(k.length+3,22)}));
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book,worksheet,'Payroll');
        XLSX.writeFile(book,`SYS-HR-${name}-${session.month}.xlsx`);
    }
    function report(legacy=false) {
        if (!valid(session,true) || session.draft || session.editor || session.busy) return;
        const hasSheet=session.rows.some(modern);
        const rows = filtered(session).filter(r=>!hasSheet || modern(r)!==legacy);
        if (!rows.length) return showToast(L('No payslips to export','لا توجد قسائم للتصدير'),'info');
        const fields = labels();
        if (hasSheet && !legacy) return sheet.download(rows,session.month);
        writeBook(rows.map(r=>({
            [nameLabel()]:String(r.employee_name || ''), [L('Employee ID','معرف الموظف')]:r.employee_id, [periodLabel()]:r.month_year,
            [hoursLabel()]:r.overtime_hours,
            ...Object.fromEntries(earnings.map(k=>[fields[k],cents(r[k])==null?null:Number(r[k])])),
            [grossLabel()]:gross(r), [fields.deductions]:r.deductions, [fields.net_pay]:r.net_pay,
            [L('Check breakdown','مراجعة التفاصيل')]:mismatch(r)?L('Yes','نعم'):L('No','لا')
        })),'SAR');
    }

    const columns = {
        employee_id:'Employee ID', employee_name:'Employee Name', month_year:'Month (YYYY-MM)',
        base_salary:'Base Salary', housing_allowance:'Housing', transportation_allowance:'Transport',
        other_allowances:'Other Allowances', commission:'Commission', overtime_hours:'Recorded OT Hours',
        overtime_pay:'Overtime Pay', deductions:'Deductions'
    };
    const instructions = () => sheet?sheet.instructions():L('Use the current template. Enter all SAR amounts including zeros. Keep IDs, names, months and recorded hours unchanged. Use values only, up to 1,000 rows.',
        'استخدم النموذج الحالي وأدخل جميع المبالغ بالريال بما فيها الأصفار. لا تعدل الأرقام التعريفية والأسماء والشهر والساعات المسجلة. استخدم قيماً فقط بحد أقصى ١٠٠٠ صف.');
    function parseBook(buffer,inputs,month) {
        const book = XLSX.read(buffer,{type:'array',cellFormula:true,cellDates:true});
        const sheet = book.Sheets[book.SheetNames[0]];
        if (book.SheetNames.length!==1 || !sheet?.['!ref']) throw new Error();
        const range = XLSX.utils.decode_range(sheet['!ref']);
        const keys = Object.keys(columns);
        if (range.s.r || range.s.c || range.e.r>1000 || range.e.c!==keys.length-1 ||
            Object.values(sheet).some(cell=>cell?.f || cell?.F || cell?.t==='e')) throw new Error();
        const [header,...rows] = XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null,blankrows:true});
        if (!rows.length || keys.some((k,i)=>header[i]!==columns[k])) throw new Error();
        const active = new Map(inputs.map(r=>[r.employee_id,r]));
        const seen = new Set();
        return rows.map((values,i)=>{
            const row = Object.fromEntries(keys.map((k,j)=>[k,values[j]]));
            const emp = active.get(row.employee_id);
            const fail = message => { throw new RangeError(L('Row ','الصف ')+(i+2)+' · '+message); };
            if (!emp || !emp.employee_name || emp.employee_name!==row.employee_name || row.month_year!==month)
                fail(L('Check employee and period','تحقق من الموظف والشهر'));
            if (emp.released || seen.has(row.employee_id)) fail(L('Duplicate or already released','مكرر أو سبق إصداره'));
            seen.add(row.employee_id);
            for (const key of [...earnings,'deductions']) {
                const amount = cents(row[key]);
                if (amount==null) fail(labels()[key]);
                row[key] = amount/100;
            }
            if (row.overtime_hours !== emp.overtime_hours ||
                (row.overtime_pay>0 && (!emp.overtime_enabled || !(emp.overtime_hours>0))))
                fail(L('Verify attendance hours and overtime settings','تحقق من الساعات وإعدادات العمل الإضافي'));
            const net = Math.round(gross(row)*100)-cents(row.deductions);
            if (net<0 || cents(gross(row))==null) fail(labels().net_pay);
            row.net_pay = net/100;
            return row;
        });
    }
    // The dialog is outside the locked sheet. No identity is saved on cancel or on a failed workbook check.
    async function registerPeople(s,people) {
        const manual=!people;
        const dialog=document.createElement('dialog');
        dialog.id='pePeople';
        dialog.setAttribute('aria-labelledby','pePeopleHeading');
        dialog.innerHTML=`<form method="dialog">
            <h3 id="pePeopleHeading">${L('Add to payroll only','إضافة للرواتب فقط')}</h3>
            <p>${L('These names will be saved for future payrolls with their own loan balances. Only payroll managers can see them. No account or login will be created.',
                'ستُحفظ هذه الأسماء للرواتب القادمة مع أرصدة سلف مستقلة. يراها مسؤولو الرواتب فقط. لن يُنشأ حساب أو تسجيل دخول.')}</p>
            ${manual?`<label>${L('Full name','الاسم الكامل')}<input name="person" maxlength="120" required autocomplete="off" autofocus></label>`:
            `<ol>${people.map(p=>`<li><bdi>${safe(p.employee_name)}</bdi> <bdi>${safe(p.source_code||'')}</bdi></li>`).join('')}</ol>`}
            <p>${L('Each person gets a PR number. Save the draft separately to keep the amounts.',
              'سيحصل كل شخص على رقم PR. احفظ المسودة بشكل منفصل للاحتفاظ بالمبالغ.')}</p>
            <div class="pr-tools"><button class="pr-btn" type="button" id="peCancelPeople">${L('Cancel','إلغاء')}</button>
            <button class="pr-btn pr-primary" id="peConfirmPeople" value="add">${L('Confirm and add','تأكيد الإضافة')}</button></div>
        </form>`;
        document.body.append(dialog);
        dialog.querySelector('#peCancelPeople').onclick=()=>dialog.close();
        const closed=new Promise(resolve=>dialog.onclose=resolve);
        dialog.showModal();
        await closed;
        const name=dialog.querySelector('input')?.value.trim().replace(/\s+/g,' ');
        dialog.remove();
        if(!valid(s,true)||dialog.returnValue!=='add')return null;
        if(manual&&(!name||/^[=+@-]/.test(name)))throw new RangeError(L('Enter a valid full name.','أدخل اسماً كاملاً صالحاً.'));
        try {
            return await db.addPayrollPeople(manual?[{employee_name:name}]:people);
        } catch(e) {
            throw new RangeError(e.message==='PAYROLL_PERSON_EXISTS'?
                L('A name or number already exists. Check the roster and refresh before trying again.',
                  'الاسم أو الرقم مسجل بالفعل. راجع القائمة وحدّثها قبل المحاولة مجدداً.'):
                L('Could not confirm new names. Check the payroll register before trying again.',
                  'تعذر تأكيد الأسماء الجديدة. راجع سجل الرواتب قبل المحاولة مجدداً.'));
        }
    }
    async function confirmDecision(s,{title,details,accept,danger=false,employees=[]}) {
        const dialog=document.createElement('dialog');
        dialog.id='peDecision';
        dialog.setAttribute('aria-labelledby','peDecisionTitle');
        dialog.setAttribute('aria-describedby','peDecisionDetails');
        dialog.innerHTML=`<form method="dialog">
            <h3 id="peDecisionTitle">${safe(title)}</h3>
            ${employees.length?`<ul class="pe-delete-list" tabindex="0">${employees.map(name=>`<li><bdi>${safe(name)}</bdi></li>`).join('')}</ul>`:''}
            <div id="peDecisionDetails">${details.filter(Boolean).map(line=>`<p>${safe(line)}</p>`).join('')}</div>
            <div class="pr-tools">
                <button class="pr-btn" value="cancel" autofocus>${L('Cancel','إلغاء')}</button>
                <button class="pr-btn ${danger?'pe-danger':'pr-primary'}" value="accept">${safe(accept)}</button>
            </div>
        </form>`;
        $('payrollWorkspace').append(dialog);
        try {
            const closed=new Promise(resolve=>dialog.onclose=resolve);
            dialog.showModal();
            await closed;
            return valid(s,true)&&dialog.returnValue==='accept';
        } finally {dialog.remove();}
    }
    function reviewSelection(all) {
        const s=session;
        if(!valid(s,true)||s.busy||!s.editor||!s.draft)return;
        const boxes=[...$('prResults').querySelectorAll('.pr-remove')];
        if(typeof all==='boolean')for(const box of boxes)box.checked=all;
        const count=boxes.filter(box=>box.checked).length;
        if(boxes.length) {
            $('prRemoveAll').checked=count===boxes.length;
            $('prRemoveAll').indeterminate=count>0&&count<boxes.length;
            $('prRemoveCount').textContent=count;
            $('prDeleteSelected').disabled=!count;
        }
        // Never release a batch while rows are marked for removal.
        $('prApprove').disabled=!!count;
        if(count) {
            $('prApprove').checked=false;
            $('prRelease').disabled=true;
        }
    }
    function deleteSelected() {
        return deleteReviewRows([...document.querySelectorAll('#prResults .pr-remove:checked')].map(box=>Number(box.value)));
    }
    function deleteReviewRows(indices) {
        const s=session;
        if(!valid(s,true)||s.busy||!s.editor||!s.draft||!indices.length)return;
        const visible=new Set(filtered(s));
        const byId=new Map(s.editor.rows.map(row=>[row.emp.employee_id,row]));
        if(indices.some(i=>!visible.has(s.draft[i])))return;
        return removeDraftRows(s,s.editor,indices.map(i=>byId.get(s.draft[i].employee_id)));
    }
    async function removeDraftRows(s,editor,targets) {
        if(!valid(s,true)||s.busy||s.editor!==editor||!targets.length)return;
        const eligible=new Set(editor.rows);
        if(targets.some(row=>!eligible.has(row)))return;
        const ids=new Set(targets.map(row=>row.emp.employee_id));
        const count=targets.length;
        if(ids.size!==count)return;
        const employees=targets.map(({emp})=>emp.employee_code+' · '+sheet.display(emp,'employee_name',currentLang==='ar'));
        const query=$('prFind')?.value||'';
        lock(s,true);
        try {
            if(!await confirmDecision(s,{
                title:count===1?L(`Delete draft row for ${s.month}?`,`حذف صف المسودة لشهر ${s.month}؟`):
                    L(`Delete ${count} draft rows for ${s.month}?`,`حذف الصفوف المحددة (${count}) من مسودة شهر ${s.month}؟`),
                employees,
                details:[L('This immediately deletes the listed rows and their unsaved edits from your private draft. Employee records and released payslips stay unchanged.',
                    'سيتم حذف مبالغ الصفوف المحددة وتعديلاتها غير المحفوظة فوراً من مسودتك الخاصة. لن تتغيّر بيانات الموظفين أو قسائم الرواتب الصادرة.'),
                    L('Adding employees back restores only the default values.','عند إعادة إدراج الموظفين ستظهر القيم الأولية فقط.')],
                accept:count===1?L('Delete row','حذف الصف'):L(`Delete selected (${count})`,`حذف المحدد (${count})`),danger:true
            }))return;
            const next=window.PayrollEditor.removeRows(editor,targets);
            const saved=await db.payrollDraft(s.month,'save',editor.revision,next.savedItems);
            if(!valid(s,true))return;
            if(!saved?.revision)throw Error();
            next.revision=saved.revision;
            s.editor=next;
            const message=count===1?L('Row deleted from your draft.','تم حذف الصف من مسودتك.'):
                L(`Deleted ${count} rows from your draft.`,`تم حذف الصفوف المحددة (${count}) من مسودتك.`);
            if(s.draft)s.draft=s.draft.filter(r=>!ids.has(r.employee_id));
            if(s.draft?.length) {
                // Rebuild the full-batch confirmation unchecked, including when search is active.
                $('prBody').innerHTML=register(s);
                $('prFind').value=query;
                if(query)$('prResults').innerHTML=results(s,filtered(s));
                $('prFeedback').innerHTML=note(message);
            } else {
                showEditor(s).message(message);
            }
        } catch(e) {
            if(!valid(s,true))return;
            const msg=e.message==='DRAFT_CHANGED'?
                L('The draft changed. Reopen this month before deleting rows.','تغيّرت المسودة. أعد فتح الشهر قبل حذف الصفوف.'):
                L('Deletion could not be confirmed. Reopen the draft to check the selected rows.','تعذّر تأكيد الحذف. أعد فتح المسودة للتحقق من الصفوف المحددة.');
            if(s.draft) {
                $('prApprove').checked=false;
                $('prRelease').disabled=true;
                $('prFeedback').innerHTML=note(msg,true);
            } else {
                $('peNotice').className='pr-note pr-error';
                $('peNotice').textContent=msg;
                $('peNotice').hidden=false;
            }
        } finally {if(valid(s,true))lock(s,false);}
    }
    function showEditor(s) {
        const editor=s.editor;
        s.draft=null;
        $('payrollSlip')?.remove();
        const actions={
            totalRow,
            addName:async()=>{
                if(!valid(s,true)||s.busy||s.editor!==editor)return;
                lock(s,true);
                try {
                    const added=await registerPeople(s);
                    if(!added||!valid(s,true))return;
                    s.editor=window.PayrollEditor.withPeople(editor,added);
                    showEditor(s);
                    const input=$('peFields').rows[s.editor.rows.length-1].querySelector('[data-key=base_salary]');
                    input.focus();
                } catch(e) {
                    if(valid(s,true))ui.message(e instanceof RangeError?e.message:L('Unable to add name.','تعذرت إضافة الاسم.'),true);
                } finally {if(valid(s,true))lock(s,false);}
            },
            exit:async()=>{
                if(!valid(s,true)||s.busy||s.editor!==editor)return;
                if(editor.dirty) {
                    lock(s,true);
                    try {
                        if(!await confirmDecision(s,{
                            title:L('Discard unsaved changes?','تجاهل التغييرات غير المحفوظة؟'),
                            details:[L(`You will lose unsaved edits for ${s.month}. Any saved draft will remain.`,
                                `ستفقد التغييرات غير المحفوظة لشهر ${s.month}. ستبقى أي مسودة محفوظة.`)],
                            accept:L('Discard changes','تجاهل التغييرات'),danger:true
                        }))return;
                    } finally {if(valid(s,true))lock(s,false);}
                }
                s.editor=null;
                lock(s,false);
                refresh();
            },
            deleteRows:rows=>removeDraftRows(s,editor,rows),
            restore:emp=>{
                if(!valid(s,true)||s.busy||s.editor!==editor||!editor.removed.includes(emp))return;
                s.editor=window.PayrollEditor.restoreRows(editor,p=>p===emp);
                showEditor(s).message(L('Starting values restored. Save the draft to keep this row.',
                    'تمت إعادة القيم الأولية. احفظ المسودة للاحتفاظ بهذا الصف.'));
                const index=s.editor.rows.findIndex(row=>row.emp===emp);
                $('peFields').rows[index].querySelector('[data-key=days]').focus();
            },
            deleteDraft:async()=>{
                if(!valid(s,true)||s.busy||s.editor!==editor||!editor.revision||!editor.savedItems.length)return;
                lock(s,true);
                try {
                    if(!await confirmDecision(s,{
                        title:L(`Delete your draft for ${s.month}?`,`حذف مسودتك لشهر ${s.month}؟`),
                        details:[
                            L(`This clears all saved draft entries (${editor.savedItems.length}), including hidden and unchecked rows, and resets deleted rows.`,
                                `سيتم مسح جميع مدخلات المسودة المحفوظة (${editor.savedItems.length}) بما فيها الصفوف المخفية وغير المحددة وإعادة الصفوف المحذوفة إلى قيمها الأولية.`),
                            editor.dirty&&L('You will also lose unsaved edits.','ستفقد أيضاً التغييرات غير المحفوظة.'),
                            L('Released payslips and payroll names will stay unchanged.','لن تتغيّر قسائم الرواتب الصادرة أو الأسماء المسجّلة.')
                        ],
                        accept:L('Delete draft','حذف المسودة'),danger:true
                    }))return;
                    // Keep the new revision even with no rows so stale tabs cannot overwrite a later save.
                    const saved=await db.payrollDraft(s.month,'save',editor.revision,[]);
                    if(!valid(s,true))return;
                    if(!saved?.revision)throw Error();
                    s.editor=window.PayrollEditor.create(editor.roster,{revision:saved.revision,items:[]},s.month);
                    showEditor(s).message(L('Draft deleted. The table now shows the starting values.',
                        'تم حذف المسودة. يعرض الجدول الآن القيم الأولية.'));
                } catch(e) {
                    if(valid(s,true))ui.message(e.message==='DRAFT_CHANGED'?
                        L('The draft changed in another tab. Reopen this month to review it before deleting.',
                          'تغيّرت المسودة في تبويب آخر. أعد فتح الشهر لمراجعتها قبل الحذف.'):
                        L('Deletion could not be confirmed. Reopen this month to check the saved draft.',
                          'تعذّر تأكيد الحذف. أعد فتح الشهر للتحقق من المسودة المحفوظة.'),true);
                } finally {if(valid(s,true))lock(s,false);}
            },
            save:async review=>{
                if(!valid(s,true)||s.busy||s.editor!==editor)return;
                const rows=window.PayrollEditor.selected(editor);
                if(review&&(!rows.length||rows.some(r=>!r.result)))return;
                lock(s,true);
                ui.message();
                try {
                    const items=window.PayrollEditor.items(editor);
                    const saved=await db.payrollDraft(s.month,'save',editor.revision,items);
                    if(!valid(s,true))return;
                    if(!saved?.revision)throw Error();
                    editor.revision=saved.revision;
                    editor.savedItems=items;
                    for(const row of editor.rows)row.pending=false;
                    editor.dirty=false;
                    ui.updateStatus();
                    if(review) {
                        s.draft=rows.map(r=>r.result);
                        $('prBody').innerHTML=register(s);
                    } else ui.message(L('Saved privately. You can resume this month from Enter payroll.',
                        'حُفظت المسودة الخاصة. يمكنك متابعة هذا الشهر عبر إدخال الرواتب.'));
                } catch(e) {
                    if(valid(s,true))ui.message(e.message==='DRAFT_CHANGED'?
                        L('A newer draft exists. Return to the register and reopen this month before editing.',
                          'توجد مسودة أحدث. ارجع إلى السجل وافتح الشهر من جديد قبل التعديل.'):
                        L('Unable to save. Check your access and refresh the employee list before retrying.',
                          'تعذّر الحفظ. تحقق من صلاحياتك وحدّث قائمة الموظفين قبل إعادة المحاولة.'),true);
                } finally {if(valid(s,true))lock(s,false);}
            }
        };
        const ui=window.PayrollEditor.mount($('prBody'),editor,actions);
        lock(s,false);
        return ui;
    }
    async function editPayroll() {
        const s=session;
        if(!sheet||!valid(s,true)||s.busy||s.tab!=='dashboard'||!s.rows)return;
        if(s.editor){
            if(s.draft)s.editor.query='';
            showEditor(s);
            return;
        }
        if(s.draft)return;
        lock(s,true);
        try {
            const [roster,saved]=await Promise.all([db.fetchPayrollInputs(s.month),db.payrollDraft(s.month,'load')]);
            if(!valid(s,true))return;
            const editor=window.PayrollEditor.create(roster,saved,s.month);
            s.editor=editor;
            showEditor(s);
        } catch {
            if(valid(s,true)){
                s.editor=null;
                $('prBody').innerHTML=register(s);
                $('prFeedback').innerHTML=failed();
            }
        } finally {if(valid(s,true))lock(s,false);}
    }
    function lock(s,busy) {
        s.busy = busy;
        $('payrollMonth').disabled = busy || !!s.draft || !!s.editor;
        document.querySelectorAll('.pr-tabs button').forEach(b=>b.disabled=busy || !!s.draft || !!s.editor);
        $('prBody').inert = busy;
    }
    async function correctDays(s,items) {
        const dialog=document.createElement('dialog');
        dialog.id='peDays';
        dialog.setAttribute('aria-labelledby','peDaysTitle');
        dialog.setAttribute('aria-describedby','peDaysHint');
        const rule=L('Enter 0 to 31 days with up to two decimal places.',
            'أدخل عدد الأيام من ٠ إلى ٣١ بمنزلتين عشريتين على الأكثر.');
        dialog.innerHTML=`<form method="dialog" autocomplete="off">
            <h3 id="peDaysTitle">${L('Enter paid days','أدخل عدد الأيام المدفوعة')}</h3>
            <p id="peDaysHint">${L('These cells are missing a valid day count.','عدد الأيام غير صالح أو مفقود في هذه الخلايا.')}
                ${rule} ${L('Your Excel file will stay unchanged.','لن يتغيّر ملف إكسل.')}</p>
            <div class="pe-days-list">${items.map(({address,code,name})=>`<label>
                <strong><bdi>${safe(address)}</bdi></strong> <bdi>${safe(code)}</bdi> <bdi>${safe(name)}</bdi>
                <input required type="text" inputmode="decimal" dir="ltr">
            </label>`).join('')}</div>
            <div class="pr-tools">
                <button class="pr-btn pr-primary" value="accept">${L('Apply days and continue','تطبيق الأيام والمتابعة')}</button>
                <button class="pr-btn" value="cancel" formnovalidate>${L('Cancel','إلغاء')}</button>
            </div>
        </form>`;
        const inputs=[...dialog.querySelectorAll('input')];
        for(const input of inputs) {
            input.oninput=()=>input.setCustomValidity(sheet.normalizeDays(input.value)===null?rule:'');
        }
        $('payrollWorkspace').append(dialog);
        try {
            const closed=new Promise(resolve=>dialog.onclose=resolve);
            dialog.showModal();
            await closed;
            if(!valid(s,true)||dialog.returnValue!=='accept')return null;
            return new Map(items.map(({address},i)=>[address,inputs[i].value]));
        } finally {dialog.remove();}
    }
    async function confirmRounding(s,changes) {
        const dialog=document.createElement('dialog');
        dialog.id='peRounding';
        dialog.setAttribute('aria-labelledby','peRoundingTitle');
        dialog.setAttribute('aria-describedby','peRoundingHint');
        const fields=new Map(sheet.columns.map(([key,en,ar])=>[key,L(en,ar)]));
        dialog.innerHTML=`<form method="dialog">
            <h3 id="peRoundingTitle">${L('Review rounded amounts','مراجعة المبالغ المقرّبة')}</h3>
            <p id="peRoundingHint">${L('Excel stores more decimal places than it shows. Use the displayed amounts to recalculate payroll? Your workbook will stay unchanged.',
              'يخزّن إكسل منازل عشرية أكثر مما يعرضه. هل تريد استخدام المبالغ المعروضة لإعادة حساب الرواتب؟ لن يتغيّر ملفك.')}</p>
            <div class="pe-round-list" tabindex="0"><table>
                <thead><tr><th>${L('Cell','الخلية')}</th><th>${L('Stored value','القيمة المخزنة')}</th><th>${L('Use (SAR)','المعتمد (ر.س)')}</th></tr></thead>
                <tbody>${changes.map(({address,key,original,shown})=>`<tr>
                    <th scope="row"><bdi>${safe(address)}</bdi> · ${safe(fields.get(key))}</th>
                    <td><bdi dir="ltr">${safe(original)}</bdi></td><td><bdi dir="ltr">${safe(shown)}</bdi></td>
                </tr>`).join('')}</tbody>
            </table></div>
            <div class="pr-tools"><button class="pr-btn" value="cancel" autofocus>${L('Cancel','إلغاء')}</button>
            <button class="pr-btn pr-primary" value="accept">${L('Use displayed amounts','استخدام المبالغ المعروضة')}</button></div>
        </form>`;
        $('payrollWorkspace').append(dialog);
        try {
            const closed=new Promise(resolve=>dialog.onclose=resolve);
            dialog.showModal();
            await closed;
            return valid(s,true)&&dialog.returnValue==='accept';
        } finally {dialog.remove();}
    }
    async function selectWorksheet(s,tabs) {
        if(tabs.length===1)return tabs[0].index;
        const dialog=document.createElement('dialog');
        dialog.id='peWorksheet';
        dialog.setAttribute('aria-labelledby','peWorksheetTitle');
        dialog.innerHTML=`<form method="dialog">
            <h3 id="peWorksheetTitle">${L('Choose payroll worksheet','اختر ورقة الرواتب')} · <bdi>${s.month}</bdi></h3>
            <p>${L('Only the selected worksheet will be imported.','سيتم استيراد الورقة المحددة فقط.')}</p>
            <label>${L('Worksheet','ورقة العمل')}
                <select required><option value="">${L('Select a worksheet','اختر ورقة العمل')}</option></select>
            </label>
            <div class="pr-tools">
                <button type="submit" class="pr-btn" value="cancel" formnovalidate>${L('Cancel','إلغاء')}</button>
                <button type="submit" class="pr-btn pr-primary" value="accept" disabled>${L('Continue','متابعة')}</button>
            </div>
        </form>`;
        const select=dialog.querySelector('select');
        for(const tab of tabs)select.add(new Option(tab.name,String(tab.index)));
        select.onchange=()=>{dialog.querySelector('[value=accept]').disabled=select.value==='';};
        $('payrollWorkspace').append(dialog);
        try {
            const closed=new Promise(resolve=>dialog.onclose=resolve);
            dialog.showModal();
            select.focus();
            await closed;
            return valid(s,true)&&dialog.returnValue==='accept'&&select.value!==''?Number(select.value):null;
        } finally {dialog.remove();}
    }
    async function importExcel(s,file) {
        const feedback=(msg,error=false)=>{
            if(s.editor) {
                const el=$('peNotice');
                el.hidden=false;
                el.className=error?'pr-note pr-error':'pr-note';
                el.textContent=msg;
            } else $('prFeedback').innerHTML=note(safe(msg),error);
        };
        lock(s,true);
        let reading=false;
        try {
            let editor=s.editor;
            if(!editor) {
                const [roster,saved]=await Promise.all([db.fetchPayrollInputs(s.month),db.payrollDraft(s.month,'load')]);
                if(!valid(s,true))return;
                editor=window.PayrollEditor.create(roster,saved,s.month);
            }
            reading=true;
            if(!/\.xlsx$/i.test(file.name)||file.size>2*1024*1024)
                throw new RangeError(L('Choose an .xlsx file up to 2 MB.','اختر ملف ‎.xlsx بحجم لا يتجاوز ٢ م ب.'));
            const bytes=await file.arrayBuffer();
            if(!valid(s,true))return;
            const index=await selectWorksheet(s,sheet.worksheets(bytes));
            if(index===null||!valid(s,true))return;
            let imported;
            try {
                imported=sheet.parse(bytes,editor.roster,s.month,undefined,index);
            } catch(error) {
                if(!(error instanceof RangeError)||!error.invalidDays?.length)throw error;
                const corrections=await correctDays(s,error.invalidDays);
                if(!corrections||!valid(s,true))return;
                // Replay all checks on the same file before any registration or draft change.
                imported=sheet.parse(bytes,editor.roster,s.month,corrections,index);
            }
            if(imported.rounding.length && !(await confirmRounding(s,imported.rounding)))return;
            const review=window.PayrollEditor.importReview(editor,imported);
            if(review&&!await confirmDecision(s,review))return;
            const added=imported.added.length?await registerPeople(s,imported.added):[];
            if(!added||!valid(s,true))return;
            const merged=window.PayrollEditor.merge(editor,imported,added);
            s.editor=merged;
            const ui=showEditor(s);
            ui.message(L('Imported and selected '+imported.rows.length+' rows. Totals recalculated. Save your draft to keep the changes.',
                'تم استيراد وتحديد '+imported.rows.length+' صف وإعادة حساب الإجماليات. احفظ المسودة للاحتفاظ بالتغييرات.'));
        } catch(error) {
            if(!valid(s,true))return;
            feedback(!reading?L('Unable to load your private draft.','تعذّر تحميل مسودتك الخاصة.'):
                error instanceof RangeError?error.message:L('Could not import this worksheet. Check the file and the 15 payroll columns, then try again.',
                'تعذّر استيراد ورقة العمل. تحقق من الملف وأعمدة الرواتب الخمسة عشر ثم حاول مجدداً.'),true);
        } finally {if(valid(s,true))lock(s,false);}
    }
    async function prepare(file) {
        const s = session;
        if (!valid(s,true) || s.busy || s.draft || !s.rows) return;
        if (file && sheet) return importExcel(s,file);
        if (s.editor) return;
        lock(s,true);
        const feedback = (msg,error=false)=>{ $('prFeedback').innerHTML = note(safe(msg),error); };
        feedback(L('Checking payroll records…','جارٍ التحقق من بيانات الرواتب…'));
        let reading = false;
        try {
            const inputs = await db.fetchPayrollInputs(s.month);
            if (!valid(s,true)) return;
            if (!inputs.length) return feedback(L('No active employees were returned. No sample payroll rows were added.',
                'لم يتم العثور على موظفين نشطين. لم تتم إضافة بيانات تجريبية.'));
            if (!file) {
                if (sheet) {
                    const available=inputs.filter(r=>!r.released&&!r.future_release);
                    if(!available.length) return feedback(L('No eligible employees for this month','لا يوجد موظفون مؤهلون لهذا الشهر'));
                    if(available.some(r=>!r.employee_code)) return feedback(L('Check employee numbers and payroll setup','تحقق من أرقام الموظفين وإعداد الرواتب'),true);
                    sheet.download(available,s.month,true);
                    return feedback(instructions());
                }
                const data = inputs.filter(r=>!r.released).map(r=>Object.fromEntries(Object.entries(columns)
                    .map(([key,label])=>[label,key==='month_year'?s.month:r[key]??''])));
                if (!data.length) return feedback(L('All payslips already released','صدرت جميع القسائم بالفعل'));
                writeBook(data,'template');
                feedback(instructions());
            } else {
                reading = true;
                if (!/\.xlsx$/i.test(file.name) || file.size>2*1024*1024) throw new Error();
                const buffer = await file.arrayBuffer();
                if (!valid(s,true)) return;
                s.draft = parseBook(buffer,inputs,s.month);
                $('prBody').innerHTML = register(s);
            }
        } catch (error) {
            if (valid(s,true)) feedback(reading ? (error instanceof RangeError ? error.message :
                L('Invalid XLSX file (2 MB maximum). ','ملف إكسل غير صالح (الحد ٢ م ب). '))+instructions()
                : L('Payroll review unavailable. Check permissions and database setup.','تعذرت المراجعة. تحقق من الصلاحيات وإعدادات قاعدة البيانات.'),true);
        } finally { if (valid(s,true)) lock(s,false); }
    }
    function cancel() {
        const s = session;
        if (!valid(s,true) || !s.draft || s.busy) return;
        s.draft = null;
        s.editor = null;
        $('payrollSlip')?.remove();
        $('prBody').innerHTML = register(s);
        lock(s,false);
    }
    async function release() {
        const s = session;
        if (!valid(s,true) || s.busy || !s.draft || $('prApprove')?.disabled || !$('prApprove')?.checked) return;
        lock(s,true);
        let confirmed = false;
        try {
            confirmed = s.editor ?
                (await db.payrollDraft(s.month,'release',s.editor.revision,s.draft))?.released===s.draft.length :
                await db.releaseReviewedPayslips(s.month,s.draft);
        }
        catch { /* A lost response may still mean a committed transaction. Reload before another review. */ }
        if (!valid(s,true)) return;
        s.draft = null;
        s.editor = null;
        lock(s,false);
        showToast(confirmed?L('Payslips released','تم إصدار القسائم'):
            L('Release unconfirmed. Check the register before retrying.','لم يتم تأكيد الإصدار. تحقق من السجل قبل إعادة المحاولة.'),confirmed?'success':'error');
        await refresh();
    }

    const forms = {commissions:'payrollLogSales',attendance:'payrollLogAbsence',loans:'payrollNewLoan'};
    async function extra(s) {
        const panel = html=>`<div class="pr-panel">${html}</div>`;
        const add = label=>`<div class="pr-tools">${button('entry()',label,true)}</div>`;
        const status = L('Status','الحالة');
        switch (s.tab) {
            case 'attendance': {
                const [rows,people] = await Promise.all([db.fetchAbsences(s.month),db.fetchEmployeeDirectory(s.user,'company')]);
                const names = new Map(people?.map(p=>[p.id,p.full_name]));
                return panel(add(L('Log absence','تسجيل غياب'))+table([nameLabel(),L('Date','التاريخ'),status],
                    rows.map(r=>[safe(names.get(r.employee_id)||r.employee_id),safe(r.date_of_absence),
                        r.is_excused?L('Excused','بعذر'):L('Unexcused','دون عذر')])));
            }
            case 'commissions': {
                const [rows,tiers] = await Promise.all([db.fetchMonthlySales(s.month),db.fetchCommissionTiers()]);
                return panel(add(L('Log sales','تسجيل مبيعات'))+table([nameLabel(),L('Sales','المبيعات')],
                    rows.map(r=>[safe(r.profiles?.full_name||r.employee_id),fmt(r.actual_sales_amount)]))+
                    `<h3>${L('Commission tiers','شرائح العمولة')}</h3>`+
                    table([L('Minimum %','الحد الأدنى %'),L('Maximum %','الحد الأعلى %'),L('Commission %','العمولة %')],
                        tiers.map(r=>[r.min_target_percentage,r.max_target_percentage,r.commission_percentage].map(safe))));
            }
            case 'loans': {
                const rows = await db.fetchEmployeeLoans();
                return panel(add(L('Record approved loan','تسجيل قرض معتمد'))+table([nameLabel(),L('Amount','المبلغ'),
                    L('Remaining','المتبقي'),L('Installment','القسط'),status],rows.map(r=>[
                    safe(r.profiles?.full_name||r.employee_id),fmt(r.requested_amount),fmt(r.remaining_balance),
                    fmt(r.monthly_installment),safe(r.status)])));
            }
            case 'settings': {
                const settings = await db.fetchPayrollSettings();
                if (settings?.is_overtime_enabled===null) {
                    s.missingSettings=settings.missing===true;
                    return panel(`<h3>${L('Overtime pay','أجر العمل الإضافي')}</h3>`+
                        note(L('Not configured. Choose whether to allow overtime pay on new payslips.',
                            'لم يتم الإعداد بعد. اختر ما إذا كنت تريد السماح بأجر العمل الإضافي في القسائم الجديدة.'))+
                        `<div class="pr-tools"><label>${L('Overtime pay','أجر العمل الإضافي')}
                            <select id="prOvertimeChoice">
                                <option value="">${L('Choose an option','اختر من القائمة')}</option>
                                <option value="yes">${L('Allow','السماح')}</option>
                                <option value="no">${L('Do not allow','عدم السماح')}</option>
                            </select></label>${button('overtime()',L('Save setting','حفظ الإعداد'),true)}</div>`);
                }
                if (typeof settings?.is_overtime_enabled!=='boolean') throw new Error();
                return panel(`<label><input type="checkbox" onchange="payroll.overtime(this)" ${settings.is_overtime_enabled?'checked':''}>
                    ${L('Allow overtime pay on new payslips','السماح بأجر العمل الإضافي في القسائم الجديدة')}</label>`+
                    note(L('Enter approved pay in the template. Positive amounts require recorded hours from completed shifts.',
                        'أدخل المبلغ المعتمد في النموذج. يتطلب صرف أجر إضافي ساعات مسجلة لورديات مكتملة.')));
            }
            case 'eos':
                return panel(`<h3>${L('End of service estimate','تقدير نهاية الخدمة')}</h3>
                    <div class="pr-tools"><label>${L('Hire date','تاريخ التعيين')}<input id="prStart" type="date"></label>
                    <label>${L('Final date','تاريخ الانتهاء')}<input id="prEnd" type="date"></label>
                    <label>${labels().base_salary}<input id="prSalary" type="number" min="0" step=".01"></label>
                    <label>${L('Reason','السبب')}<select id="prReason"><option value="resignation">${L('Resignation','استقالة')}</option>
                    <option value="termination">${L('Termination','إنهاء الخدمة')}</option></select></label>
                    ${button('estimate()',L('Estimate','تقدير'),true)}</div><output id="prEstimate"></output>`);
        }
    }
    function estimate() {
        if (!valid(session,true) || session.tab!=='eos') return;
        const diffTime = $('prEnd').valueAsNumber - $('prStart').valueAsNumber;
        const baseSalary = cents($('prSalary').value)/100;
        const reason = $('prReason').value;
        if (!(diffTime>=0) || !baseSalary) {
            $('prEstimate').textContent = L('Check dates and salary','تحقق من التواريخ والراتب');
            return;
        }
        // Existing estimate only. Never posted to payroll.
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        const yearsOfService = diffDays / 365.25;

        let eosAmount = 0;

        // Half month wage for first 5 years, full month for years beyond 5.
        let fullAward = 0;
        if(yearsOfService <= 5) {
            fullAward = yearsOfService * (baseSalary / 2);
        } else {
            fullAward = (5 * (baseSalary / 2)) + ((yearsOfService - 5) * baseSalary);
        }

        if (reason === 'resignation') {
            if (yearsOfService < 2) {
                eosAmount = 0;
            } else if (yearsOfService >= 2 && yearsOfService < 5) {
                eosAmount = fullAward * 0.3333; // One third
            } else if (yearsOfService >= 5 && yearsOfService < 10) {
                eosAmount = fullAward * 0.6667; // Two thirds
            } else {
                eosAmount = fullAward; // Full
            }
        } else {
            // Employer termination or contract end
            eosAmount = fullAward;
        }
        $('prEstimate').textContent = L('Estimated amount','المبلغ التقديري')+' · '+fmt(eosAmount)+' SAR';
    }
    async function overtime(input) {
        const s = session;
        if (!valid(s,true) || s.tab!=='settings' || s.busy) return;
        const choice=$('prOvertimeChoice');
        if (choice && !['yes','no'].includes(choice.value)) {
            choice.focus();
            return showToast(L('Choose an option before saving','اختر من القائمة قبل الحفظ'),'warning');
        }
        if (!choice && !input) return;
        const enabled=choice ? choice.value==='yes' : input.checked;
        lock(s,true);
        const result=await db.updatePayrollSettings({is_overtime_enabled:enabled},!!choice && s.missingSettings).catch(()=>null);
        if (!valid(s,true)) return;
        lock(s,false);
        if (!result?.success) {
            if (!choice) input.checked=!enabled;
            return showToast(L('Settings could not be saved. Reopen Settings and try again.',
                'تعذر حفظ الإعدادات. أعد فتح الإعدادات وحاول مجدداً.'),'error');
        }
        if (choice) await refresh();
    }
    async function entry() {
        const s = session;
        if (!valid(s,true) || !forms[s.tab] || s.busy) return;
        const rows = await db.fetchEmployeeDirectory(s.user,'company');
        if (!valid(s,true)) return;
        if (!rows?.length) return showToast(L('Employee directory unavailable','دليل الموظفين غير متاح'),'error');
        const modal = $(forms[s.tab]+'Modal');
        modal.querySelector('form').reset();
        modal.querySelector('select').replaceChildren(new Option(L('Choose employee','اختر موظفاً'),''),
            ...rows.map(p=>new Option(p.full_name,p.id)));
        $('payrollSalesMonthYear').value = s.month;
        const today = getRiyadhDateISO();
        $('payrollAbsenceDate').value = today.startsWith(s.month)?today:s.month+'-01';
        modal.classList.add('active','show');
    }
    async function save(event) {
        event.preventDefault();
        const s = session;
        const form = event.target;
        if (!valid(s,true) || s.busy || !forms[s.tab] || form.id!==forms[s.tab]+'Form' || !form.reportValidity()) return;
        const employee_id = form.querySelector('select').value;
        const amount = id=>cents($(id).value);
        const invalid = ()=>showToast(L('Check amounts and pay period','تحقق من المبالغ والشهر'),'error');
        let submit;
        if (s.tab==='attendance') {
            const date_of_absence = $('payrollAbsenceDate').value;
            if (!date_of_absence.startsWith(s.month+'-')) return invalid();
            submit = ()=>db.saveAbsence({employee_id,date_of_absence,is_excused:$('payrollAbsenceIsExcused').checked});
        } else if (s.tab==='commissions') {
            const sales = amount('payrollSalesAmount');
            if (sales==null || $('payrollSalesMonthYear').value!==s.month) return invalid();
            submit = ()=>db.saveMonthlySales({employee_id,month_year:s.month,actual_sales_amount:sales/100});
        } else {
            const total = amount('payrollLoanAmount'), installment = amount('payrollLoanInstallment');
            if (!installment || !total || installment>total) return invalid();
            submit = ()=>db.saveEmployeeLoan({employee_id,requested_amount:total/100,monthly_installment:installment/100,
                remaining_balance:total/100,status:'APPROVED'});
        }
        lock(s,true);
        const result = await submit().catch(()=>null);
        if (!valid(s,true)) return;
        lock(s,false);
        if (!result?.success) return showToast(L('Unable to save','تعذر الحفظ'),'error');
        $(forms[s.tab]+'Modal').classList.remove('active','show');
        await refresh();
    }
    return {
        render,reset,month,tab:refresh,refresh,open,report,editPayroll,deleteRow:i=>deleteReviewRows([i]),deleteSelected,reviewSelection,release,cancel,entry,save,overtime,estimate,
        close:()=>$('payrollSlip')?.close(),
        print:()=>{ if (valid(session) && !session.draft && $('payrollSlip')?.open) window.print(); },
        filter:()=>{
            if(!valid(session)||session.busy)return;
            $('prResults').innerHTML=results(session,filtered(session));
            if(session.draft&&session.editor)reviewSelection();
        },
        template:()=>prepare(null),
        choose:()=>{ if (valid(session,true)) $('prFile')?.click(); },
        upload:input=>{
            const file = input.files[0];
            input.value = '';
            if (file) return prepare(file);
        }
    };
})();

window.renderPayrollModule = payroll.render;
window.resetPayrollSession = payroll.reset;
window.submitPayrollLogSales = window.submitPayrollLogAbsence = window.submitPayrollNewLoan = payroll.save;
window.closePayrollLogSalesModal = ()=>document.getElementById('payrollLogSalesModal').classList.remove('active','show');
window.generateAllPayslips = () => showToast(currentLang==='ar'?
    'التوليد التلقائي غير متاح لعدم إعداد أهداف المبيعات وحسابات العمل الإضافي المعتمدة.':
    'Automatic generation unavailable because sales targets and verified overtime calculations are not configured.', 'info');
window.printPayslip = payroll.print;
