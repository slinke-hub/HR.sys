// All mutable state belongs to the authenticated Payroll session.
window.PayrollEditor = (() => {
    const sheet=window.PayrollSheet;
    const t=(en,ar)=>currentLang==='ar'?ar:en;
    const safe=value=>escapeHTML(String(value??''));
    const money=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
    const amount=v=>v==null?'—':money.format(v);
    const normalize=v=>v.trim().replace(/[٠-٩]/g,n=>String(n.charCodeAt(0)-1632))
        .replace(/[۰-۹]/g,n=>String(n.charCodeAt(0)-1776)).replace('٫','.');

    function create(inputs,saved,month) {
        const byId=new Map(saved.items.map(r=>[r.employee_id,r]));
        const rows=inputs.filter(p=>!p.released&&!p.future_release&&p.employee_code&&p.employee_name)
            .sort(sheet.order).map(emp=>{
                const item=byId.get(emp.employee_id);
                const fields={employee_id:emp.employee_id,days:'30',base_salary:emp.base_salary??'',
                    new_loan:'',loan_deduction:'',bonus:'',deductions:'',modad:'',payment_method:'-',
                    payroll_note:'',selected:false,...item};
                fields.previous_loan=emp.previous_loan??item?.previous_loan??0;
                const changed=item && emp.previous_loan!=null && Number(item.previous_loan)!==Number(emp.previous_loan);
                if(changed) fields.selected=false;
                return {emp,fields,touched:!!item,changed};
            });
        const state={month,rows,revision:saved.revision,dirty:false,query:'',active:Math.max(0,rows.findIndex(r=>r.touched))};
        for(const row of rows) calculate(row,month);
        return state;
    }
    function calculate(row,month) {
        row.error='';
        try { row.result=sheet.direct(row.emp,row.fields,month); }
        catch(e) {
            if(!(e instanceof RangeError)) throw e;
            row.error=e.message;
            row.result=null;
        }
    }
    const items=state=>state.rows.filter(r=>r.touched||r.fields.selected).map(r=>r.fields);
    const selected=state=>state.rows.filter(r=>r.fields.selected);
    const name=r=>sheet.display(r.emp,'employee_name',currentLang==='ar');
    function mount(host,state,actions) {
        const labels=sheet.headings(currentLang==='ar');
        const find=id=>host.querySelector('#'+id);
        const list=state.rows.map((row,i)=>`<div class="pe-person" data-index="${i}">
            <input type="checkbox" aria-label="${t('Include','تضمين')} ${safe(row.emp.employee_code)}" ${row.fields.selected?'checked':''}>
            <button type="button"><strong>${safe(name(row))}</strong><small><bdi>${safe(row.emp.employee_code)}</bdi> · <bdi></bdi></small></button>
        </div>`).join('');
        host.innerHTML=`<section class="pr-panel pe-panel">
            <header class="pr-head"><div><h3>${t('Enter payroll','إدخال الرواتب')} · <bdi>${state.month}</bdi></h3>
              <span id="peStatus" role="status"></span></div>
              <div class="pr-tools"><button class="pr-btn" id="peExit">${t('Back to register','العودة إلى السجل')}</button>
              <button class="pr-btn" id="peSave">${t('Save draft','حفظ المسودة')}</button>
              <button class="pr-btn pr-primary" id="peReview">${t('Review selected','مراجعة المحدد')}</button></div>
            </header>
            <p id="peNotice" role="alert" hidden></p>
            <div class="pe-work">
              <aside>
                <input id="peSearch" type="search" autocomplete="off" value="${safe(state.query)}" aria-label="${t('Search employees','بحث عن موظف')}" placeholder="${t('Name or employee number','الاسم أو الرقم الوظيفي')}">
                <label class="pe-check"><input type="checkbox" id="peAll">${t('Select visible employees','تحديد الموظفين الظاهرين')}</label>
                <div class="pe-list">${list}<p id="peEmpty" hidden>${t('No matches','لا توجد نتائج')}</p></div>
                <div class="pe-total" aria-live="polite"><span id="peCount"></span><strong id="peTotal"></strong></div>
              </aside>
              <section id="peFields"></section>
            </div>
            <footer>${t('Editing a row selects it. Review saves a private draft. Only release makes payslips visible to employees.',
                'يُحدد الموظف تلقائياً عند التعديل. تحفظ المراجعة مسودة خاصة. تظهر القسائم للموظفين بعد الإصدار فقط.')}</footer>
        </section>`;
        const nodes=[...host.querySelectorAll('.pe-person')];
        const message=(msg='',error=false)=>{
            find('peNotice').hidden=!msg;
            find('peNotice').className=error?'pr-note pr-error':'pr-note';
            find('peNotice').textContent=msg;
        };
        const updateStatus=()=>{
            find('peStatus').textContent=state.dirty?t('Unsaved changes','تغييرات غير محفوظة'):state.revision?
                t('Private draft saved','المسودة الخاصة محفوظة'):t('Private draft · Only you can see it','مسودة خاصة · لا يراها غيرك');
        };
        function totals() {
            const chosen=selected(state);
            const visible=nodes.filter(n=>!n.hidden);
            const count=visible.filter(n=>n.querySelector('input').checked).length;
            find('peAll').disabled=!visible.length;
            find('peAll').checked=count>0&&count===visible.length;
            find('peAll').indeterminate=count>0&&count<visible.length;
            find('peEmpty').hidden=!!visible.length;
            find('peCount').textContent=chosen.length+' '+t('selected · Total net','محدد · إجمالي الصافي');
            find('peTotal').textContent=chosen.some(r=>r.error)?t('Check selected amounts','راجع المبالغ المحددة'):
                amount(chosen.reduce((n,r)=>n+Math.round(r.result.net_pay*100),0)/100)+' SAR';
            find('peReview').disabled=!chosen.length;
            updateStatus();
        }
        function refreshRow(i) {
            const row=state.rows[i],el=nodes[i];
            el.querySelector('input').checked=row.fields.selected;
            el.querySelector('small bdi:last-child').textContent=row.error?t('Check','مراجعة'):amount(row.result.net_pay);
            el.classList.toggle('pe-invalid',!!row.error&&row.fields.selected);
            if(i!==state.active) return;
            for(const out of host.querySelectorAll('[data-result]')) out.textContent=amount(row.result?.[out.dataset.result]);
            if(find('peInclude')) {
                find('peInclude').checked=row.fields.selected;
                find('peError').hidden=!row.error;
                find('peError').textContent=row.error?t('Check ','تحقق من ')+row.error:'';
            }
        }
        function draw(i) {
            nodes[state.active].querySelector('button').removeAttribute('aria-current');
            state.active=i;
            nodes[i].querySelector('button').setAttribute('aria-current','true');
            const {fields,emp,changed}=state.rows[i];
            const field=j=>{
                const key=sheet.columns[j][0],v=fields[key];
                const fixed=j===5&&emp.previous_loan!=null;
                const control=j===13?`<select data-key="${key}">${sheet.methods.map(m=>
                    `<option value="${m[0]}" ${m[0]===v?'selected':''}>${m[currentLang==='ar'?1:0]}</option>`).join('')}</select>`:
                    `<input data-key="${key}" autocomplete="off" value="${safe(v)}" ${fixed?'readonly':''}
                      ${j===14?'maxlength="500" dir="auto"':'inputmode="decimal" maxlength="16" dir="ltr" placeholder="0.00"'}>`;
                return `<label>${labels[j]}${fixed?' · '+t('Carried over','مرحّل'):''}${control}</label>`;
            };
            const output=j=>`<div><span>${labels[j]}</span><strong dir="ltr" data-result="${sheet.columns[j][0]}"></strong></div>`;
            find('peFields').innerHTML=`<div class="pr-head"><h3>${safe(name(state.rows[i]))} <small><bdi>${safe(emp.employee_code)}</bdi></small></h3>
                <label class="pe-check"><input id="peInclude" type="checkbox">${t('Include in payroll','تضمين في المسير')}</label></div>
                ${changed?`<p class="pr-note">${t('The carried loan has changed. Review before selecting.','تغيّر الرصيد المرحّل. راجعه قبل التحديد.')}</p>`:''}
                <div class="pe-results" aria-live="polite">${[4,8,12].map(output).join('')}</div>
                <p class="pr-note pr-error" role="alert" id="peError" hidden></p>
                <div class="pe-grid">${[2,3,13,5,6,7,9,10,11,14].map(field).join('')}</div>
                <div class="pr-head pe-nav"><span>${t('Monthly salary ÷ 30 × days · SAR','الراتب الشهري ÷ ٣٠ × الأيام · ر.س')}</span>
                <div class="pr-tools"><button id="pePrevious" class="pr-btn">${t('Previous','السابق')}</button>
                <button id="peNext" class="pr-btn">${t('Next employee','الموظف التالي')}</button></div></div>`;
            find('peInclude').onchange=e=>include(i,e.target.checked);
            find('pePrevious').onclick=()=>move(-1);
            find('peNext').onclick=()=>move(1);
            refreshRow(i);
            navigation();
        }
        function nearest(step) {
            for(let i=state.active+step;nodes[i];i+=step) if(!nodes[i].hidden)return i;
            return -1;
        }
        function navigation() {
            find('pePrevious').disabled=nearest(-1)<0;
            find('peNext').disabled=nearest(1)<0;
        }
        function move(step) {
            const i=nearest(step);
            if(i>=0){draw(i);nodes[i].scrollIntoView({block:'nearest'});}
        }
        function include(i,on) {
            const row=state.rows[i];
            row.fields.selected=on;
            row.touched=true;
            state.dirty=true;
            refreshRow(i);
            totals();
            message();
        }
        function filter() {
            state.query=find('peSearch').value;
            const term=state.query.trim().toLowerCase();
            nodes.forEach((n,i)=>{
                const p=state.rows[i].emp;
                n.hidden=![p.employee_code,p.employee_name,p.payroll_name_ar].some(v=>String(v||'').toLowerCase().includes(term));
            });
            const first=nodes.findIndex(n=>!n.hidden);
            find('peFields').hidden=first<0;
            if(first>=0&&nodes[state.active].hidden)draw(first);
            navigation();
            totals();
        }
        nodes.forEach((node,i)=>{
            node.querySelector('button').onclick=()=>draw(i);
            node.querySelector('input').onchange=e=>include(i,e.target.checked);
            refreshRow(i);
        });
        find('peSearch').oninput=filter;
        find('peAll').onchange=e=>{
            nodes.forEach((n,i)=>{
                if(!n.hidden){state.rows[i].fields.selected=e.target.checked;state.rows[i].touched=true;refreshRow(i);}
            });
            state.dirty=true;
            message();totals();
        };
        find('peFields').oninput=e=>{
            const el=e.target,key=el.dataset.key;
            if(!key||el.readOnly)return;
            const row=state.rows[state.active];
            row.fields[key]=key==='payroll_note'?el.value:normalize(el.value);
            calculate(row,state.month);
            include(state.active,true);
        };
        find('peExit').onclick=actions.exit;
        find('peSave').onclick=()=>actions.save(false);
        find('peReview').onclick=()=>{
            const bad=state.rows.findIndex(r=>r.fields.selected&&r.error);
            if(bad>=0) {
                find('peSearch').value='';
                filter();draw(bad);nodes[bad].scrollIntoView({block:'nearest'});
                find('peFields').querySelector('input[data-key]').focus();
                return;
            }
            actions.save(true);
        };
        draw(state.active);filter();
        return {message,updateStatus};
    }
    return {create,mount,items,selected};
})();
