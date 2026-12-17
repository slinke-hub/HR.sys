// All mutable state belongs to the authenticated Payroll session.
window.PayrollEditor = (() => {
    const sheet=window.PayrollSheet;
    const t=(en,ar)=>currentLang==='ar'?ar:en;
    const safe=value=>escapeHTML(String(value??''));
    const money=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
    const amount=v=>v==null?'—':money.format(v);
    const normalize=v=>v.trim().replace(/[٠-٩]/g,n=>String(n.charCodeAt(0)-1632))
        .replace(/[۰-۹]/g,n=>String(n.charCodeAt(0)-1776)).replace('٫','.');

    // A deselected ID with no payroll fields records an omission for this draft only.
    const omission=emp=>({employee_id:emp.employee_id,selected:false});
    const omitted=item=>item?.selected===false&&Object.keys(item).length===2;
    function create(inputs,saved,month) {
        const byId=new Map(saved.items.map(r=>[r.employee_id,r]));
        const removed=[];
        const rows=inputs.filter(p=>!p.released&&!p.future_release&&p.employee_code&&p.employee_name)
            .sort(sheet.order).map(emp=>{
                const item=byId.get(emp.employee_id);
                if(omitted(item)){removed.push(emp);return null;}
                const fields={employee_id:emp.employee_id,days:'30',base_salary:emp.base_salary??'',
                    new_loan:'',loan_deduction:'',bonus:'',deductions:'',modad:'',payment_method:'-',
                    payroll_note:'',selected:false,...item};
                fields.previous_loan=emp.previous_loan??item?.previous_loan??0;
                const changed=item && emp.previous_loan!=null && Number(item.previous_loan)!==Number(emp.previous_loan);
                if(changed) fields.selected=false;
                return {emp,fields,touched:!!item,changed};
            }).filter(Boolean);
        // Retain the roster for import diagnostics. Only eligible rows are editable or saved.
        const state={month,rows,removed,roster:inputs,revision:saved.revision,savedItems:saved.items,dirty:false,query:''};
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
    const items=state=>state.rows.filter(r=>r.touched||r.fields.selected).map(r=>({...r.fields}))
        .concat(state.removed.map(omission));
    function removeRows(state,targets) {
        const employees=targets.map(row=>row.emp);
        const ids=new Set(employees.map(emp=>emp.employee_id));
        const rows=state.rows.filter(r=>!ids.has(r.emp.employee_id));
        // Reuse the saved snapshot, never persist unrelated unsaved edits as part of deletion.
        const savedItems=state.savedItems.filter(item=>!ids.has(item.employee_id)).concat(employees.map(omission));
        return {...state,rows,removed:state.removed.concat(employees),savedItems,dirty:rows.some(r=>r.pending)};
    }
    function restoreRows(state,include) {
        const restored=create(state.removed.filter(include),{items:[]},state.month).rows;
        if(!restored.length)return state;
        for(const row of restored)row.pending=true;
        return {...state,rows:state.rows.concat(restored).sort((a,b)=>sheet.order(a.emp,b.emp)),
            removed:state.removed.filter(emp=>!include(emp)),dirty:true,query:''};
    }
    const selected=state=>state.rows.filter(r=>r.fields.selected);
    const name=r=>sheet.display(r.emp,'employee_name',currentLang==='ar');
    function importReview(state,imported) {
        const byId=new Map(imported.rows.map(r=>[r.employee_id,r]));
        const matches=state.rows.filter(r=>byId.has(r.emp.employee_id));
        const returning=state.removed.filter(emp=>byId.has(emp.employee_id)).length;
        if(matches.length+returning+imported.added.length!==byId.size) throw Error();
        const overlaps=matches.filter(r=>r.touched).length;
        const other=selected(state).some(r=>!byId.has(r.emp.employee_id));
        if(imported.confirmTab||imported.placeholders?.length||returning||overlaps||other||imported.inferred.length) {
            const prompt=t(`Import ${byId.size} rows into ${state.month}?`,`استيراد ${byId.size} صف إلى شهر ${state.month}؟`);
            return {title:prompt,details:[
                imported.confirmTab?t(`Check that the worksheet “${imported.confirmTab}” belongs to this month.`,`تأكد من أن الورقة «${imported.confirmTab}» تخص هذا الشهر.`):'',
                imported.placeholders?.length?t('These cells contain only an employee number. Their rows will be skipped. ',
                    'تحتوي هذه الخلايا على رقم الموظف فقط. سيتم تخطي صفوفها. ')+imported.placeholders.join('، '):'',
                returning?t(`This adds back ${returning} deleted rows using the Excel values.`,
                    `سيُعاد إدراج الصفوف المحذوفة (${returning}) بقيم ملف إكسل.`):'',
                imported.inferred.length?t('Filled missing names or numbers from unique matches. Review these rows before release.',
                    'اكتملت الأسماء أو الأرقام الناقصة من تطابقات فريدة. راجع الصفوف قبل الإصدار.'):'',
                overlaps?t(`This replaces ${overlaps} matching draft rows, including blank fields.`,`سيتم استبدال ${overlaps} صف من المسودة، بما في ذلك الحقول الفارغة.`):'',
                other?t('Other rows stay in the draft and will be unchecked.','ستبقى الصفوف الأخرى في المسودة دون تحديد.'):''
            ].filter(Boolean),accept:t('Import rows','استيراد الصفوف')};
        }
        return null;
    }
    function withPeople(state,people) {
        const extra=create(people,{items:[]},state.month);
        return {...state,roster:state.roster.concat(people),rows:state.rows.concat(extra.rows),query:''};
    }
    function merge(state,imported,people) {
        if(people.length)state=withPeople(state,people);
        const ids=new Map(imported.added.map((emp,i)=>[emp.employee_id,people[i].employee_id]));
        const byId=new Map(imported.rows.map(r=>[ids.get(r.employee_id)||r.employee_id,r]));
        state=restoreRows(state,emp=>byId.has(emp.employee_id));
        const inferred=new Set(imported.inferred.map(r=>r.emp.employee_id));
        const rows=state.rows.map(row=>{
            const values=byId.get(row.emp.employee_id);
            const fields={...row.fields,selected:!!values};
            if(!values)return {...row,fields,pending:row.pending||row.fields.selected};
            for(const key of Object.keys(fields)) {
                if(key!=='selected' && key!=='employee_id')fields[key]=values[key];
            }
            const next={emp:row.emp,fields,touched:true,pending:true,changed:false,inferred:inferred.has(row.emp.employee_id)};
            calculate(next,state.month);
            if(next.error)throw new RangeError(next.error);
            return next;
        });
        return {...state,rows,dirty:true,query:''};
    }
    function mount(host,state,actions) {
        const ar=currentLang==='ar';
        const labels=sheet.headings(ar);
        const find=id=>host.querySelector('#'+id);
        const cell=(row,j)=>{
            const {emp,fields}=row,key=sheet.columns[j][0],v=fields[key],code=safe(emp.employee_code);
            const fixed=j===5&&emp.previous_loan!=null;
            const label=`${labels[j]} · ${code}`;
            if(j===0)return `<td><label><input type="checkbox" aria-label="${t('Include','تضمين')} ${code}"><bdi>${code}</bdi></label></td>`;
            if(j===1)return `<th scope="row"><bdi>${safe(name(row))}</bdi>
                ${emp.payroll_only?'<span class="pe-identity">'+t('Payroll only','للرواتب فقط')+'</span>':''}
                ${row.inferred?'<span class="pe-identity">'+t('Matched from Excel','مطابقة من إكسل')+'</span>':''}<small></small>
                <button type="button" class="pe-delete-row" aria-label="${t('Delete row','حذف الصف')} ${code}">${t('Delete row','حذف الصف')}</button></th>`;
            if([4,8,12].includes(j))return `<td data-result="${key}" dir="ltr"></td>`;
            const control=j===13?`<select data-key="${key}" aria-label="${label}">${sheet.methods.map(m=>
                `<option value="${m[0]}" ${m[0]===v?'selected':''}>${m[ar?1:0]}</option>`).join('')}</select>`:
                `<input data-key="${key}" autocomplete="off" value="${safe(v)}" aria-label="${label}"
                    ${fixed?'readonly tabindex="-1" title="'+t('Carried over','رصيد مرحّل')+'"':''}
                    ${j===14?'maxlength="500" dir="auto"':'inputmode="decimal" maxlength="16" dir="ltr" placeholder="'+(j===2||j===3?'—':'0.00')+'"'}>`;
            return `<td data-field="${key}">${control}</td>`;
        };
        const body=state.rows.map((row,i)=>`<tr data-index="${i}">${labels.map((_,j)=>cell(row,j)).join('')}</tr>`).join('');
        host.innerHTML=`<section class="pr-panel pe-panel">
            <header class="pr-head"><div><h3>${t('Enter payroll','إدخال الرواتب')} · <bdi>${state.month}</bdi></h3>
              <span id="peStatus" role="status"></span></div>
              <div class="pr-tools"><button class="pr-btn" id="peExit">${t('Back to register','العودة إلى السجل')}</button>
              <input type="file" id="prFile" hidden accept=".xlsx" onchange="payroll.upload(this)">
              <button class="pr-btn" id="peAddName">${t('Add payroll name','إضافة اسم للرواتب')}</button>
              <button class="pr-btn" id="peImport">${t('Import Excel','استيراد إكسل')}</button>
              <button class="pr-btn" id="peDelete" hidden>${t('Delete draft','حذف المسودة')}</button>
              <button class="pr-btn" id="peSave">${t('Save draft','حفظ المسودة')}</button>
              <button class="pr-btn pr-primary" id="peReview">${t('Review selected','مراجعة المحدد')}</button></div>
            </header>
            <p id="peNotice" role="alert" hidden></p>
            <div class="pe-controls">
              <input id="peSearch" type="search" autocomplete="off" value="${safe(state.query)}" aria-label="${t('Search employees','بحث عن موظف')}" placeholder="${t('Name or employee number','الاسم أو الرقم الوظيفي')}">
              <label class="pe-check"><input type="checkbox" id="peAll">${t('Select visible','تحديد الظاهر')}</label>
              <button type="button" id="peDeleteSelected" class="pr-btn pe-delete-selected" disabled></button>
              ${state.removed.length?`<div class="pe-restore">
                <select id="peRemoved" aria-label="${t('Deleted rows','الصفوف المحذوفة')}">
                    <option value="">${t('Deleted rows','الصفوف المحذوفة')} (${state.removed.length})</option>
                    ${state.removed.map((emp,i)=>`<option value="${i}">${safe(emp.employee_code)} · ${safe(name({emp}))}</option>`).join('')}
                </select>
                <button class="pr-btn" id="peRestore" disabled>${t('Add back','إعادة إدراج')}</button>
              </div>`:''}
              <div class="pe-total" aria-live="polite"><span id="peCount"></span><strong id="peTotal" dir="ltr"></strong></div>
            </div>
            <div class="pe-scroll" tabindex="0" role="region" aria-label="${t('Monthly payroll','مسير الرواتب الشهري')}">
              <table class="pe-sheet">
                <thead><tr>${labels.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
                <tbody id="peFields">${body}</tbody>
                <tfoot id="peSums"></tfoot>
              </table>
              <p id="peEmpty" hidden>${t('No matches','لا توجد نتائج')}</p>
            </div>
            <footer>${t('Editing selects the row. Press Enter to move down. Shaded totals and carried loans are calculated automatically.',
                'يُحدّد الصف عند التعديل. اضغط Enter للانتقال للأسفل. تُحسب الإجماليات المظللة والسلف المرحّلة تلقائياً.')}</footer>
        </section>`;
        const nodes=[...find('peFields').rows];
        const message=(msg='',error=false)=>{
            find('peNotice').hidden=!msg;
            find('peNotice').className=error?'pr-note pr-error':'pr-note';
            find('peNotice').textContent=msg;
        };
        const updateStatus=()=>{
            find('peDelete').hidden=!state.savedItems.length||!state.revision;
            find('peStatus').textContent=state.dirty?t('Unsaved changes','تغييرات غير محفوظة'):state.savedItems.length?
                t('Private draft saved','المسودة الخاصة محفوظة'):t('Private draft · Only you can see it','مسودة خاصة · لا يراها غيرك');
        };
        const visibleSelection=()=>state.rows.filter((row,i)=>!nodes[i].hidden&&row.fields.selected);
        find('peDeleteSelected').onclick=()=>actions.deleteRows(visibleSelection());
        function totals() {
            const chosen=selected(state);
            const visible=nodes.filter(n=>!n.hidden);
            const shown=visible.map(n=>state.rows[n.dataset.index]);
            const count=shown.filter(row=>row.fields.selected).length;
            find('peSums').innerHTML=actions.totalRow(shown.map(row=>row.result));
            const bulk=find('peDeleteSelected');
            bulk.disabled=!count;
            bulk.textContent=state.query.trim()?t(`Delete selected visible rows (${count})`,`حذف الصفوف الظاهرة المحددة (${count})`):
                t(`Delete selected (${count})`,`حذف المحدد (${count})`);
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
            el.classList.toggle('pe-selected',row.fields.selected);
            el.classList.toggle('pe-invalid',!!row.error&&(row.touched||row.fields.selected));
            el.querySelector('small').textContent=row.error&&(row.touched||row.fields.selected)?
                t('Check ','تحقق من ')+row.error:row.changed?t('Loan balance changed','تغيّر رصيد السلفة'):'';
            el.querySelector('select').parentElement.dataset.method=row.fields.payment_method;
            el.querySelector('[data-key=payroll_note]').title=row.fields.payroll_note;
            for(const out of el.querySelectorAll('[data-result]'))out.textContent=amount(row.result?.[out.dataset.result]);
        }
        function include(i,on) {
            const row=state.rows[i];
            row.fields.selected=on;
            row.touched=true;
            row.pending=true;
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
            totals();
        }
        const bodyEl=find('peFields');
        nodes.forEach((node,i)=>{
            node.querySelector('.pe-delete-row').onclick=()=>actions.deleteRows([state.rows[i]]);
            node.querySelector('input').onchange=e=>include(i,e.target.checked);
            refreshRow(i);
        });
        if(state.removed.length) {
            const removed=find('peRemoved');
            removed.onchange=()=>{find('peRestore').disabled=!removed.value;};
            find('peRestore').onclick=()=>actions.restore(state.removed[removed.value]);
        }
        find('peSearch').oninput=filter;
        find('peAll').onchange=e=>{
            nodes.forEach((n,i)=>{
                if(!n.hidden){state.rows[i].fields.selected=e.target.checked;state.rows[i].touched=true;state.rows[i].pending=true;refreshRow(i);}
            });
            state.dirty=true;
            message();totals();
        };
        bodyEl.oninput=e=>{
            const el=e.target,key=el.dataset.key;
            if(!key||el.readOnly)return;
            const i=Number(el.closest('tr').dataset.index);
            const row=state.rows[i];
            row.fields[key]=key==='payroll_note'?el.value:normalize(el.value);
            calculate(row,state.month);
            include(i,true);
        };
        bodyEl.onkeydown=e=>{
            if(e.key!=='Enter'||e.isComposing||!e.target.dataset.key||e.target.tagName==='SELECT')return;
            e.preventDefault();
            const step=e.shiftKey?-1:1;
            for(let row=e.target.closest('tr')[step>0?'nextElementSibling':'previousElementSibling'];row;
                row=row[step>0?'nextElementSibling':'previousElementSibling']) {
                const next=row.querySelector('[data-key="'+e.target.dataset.key+'"]');
                if(!row.hidden&&!next.readOnly){next.focus();next.select();break;}
            }
        };
        find('peAddName').onclick=actions.addName;
        find('peImport').onclick=()=>find('prFile').click();
        find('peExit').onclick=actions.exit;
        find('peDelete').onclick=actions.deleteDraft;
        find('peSave').onclick=()=>actions.save(false);
        find('peReview').onclick=()=>{
            const bad=state.rows.findIndex(r=>r.fields.selected&&r.error);
            if(bad>=0) {
                find('peSearch').value='';
                filter();
                const row=state.rows[bad];
                message(row.emp.employee_code+' · '+row.error,true);
                const j=labels.indexOf(row.error);
                const cell=nodes[bad].cells[j]?.querySelector('[data-key]:not([readonly])');
                (cell||nodes[bad].querySelector('[data-key]')).focus();
                return;
            }
            actions.save(true);
        };
        filter();
        return {message,updateStatus};
    }
    return {create,removeRows,restoreRows,importReview,withPeople,merge,mount,items,selected};
})();
