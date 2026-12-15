// Scoped document metadata. File content is requested only by the file action.
const documentCenter = (() => {
    const $ = id=>document.getElementById(id);
    const L = (en,ar)=>currentLang==='ar'?ar:en;
    const esc = value=>escapeHTML(String(value??'—'));
    let state;
    const scope = ()=>{
        const p=currentUserProfile;
        if (!currentUser?.id || currentView!=='documents' || p?.id!==currentUser.id ||
            p.profileUnavailable || p.is_active===false || window.originalUserRole || !hasExplicitPageGrant('documents')) return '';
        if (isAdminRole(currentUserRole) && isAdminRole(p.role)) return 'company';
        return ['SUPERVISOR','MANAGER'].includes(normalizeAccessValue(currentUserRole))?'team':'self';
    };
    function valid(s) {
        return !!s && s===state && s.user===currentUser?.id && s.epoch===viewSessionEpoch && s.scope===scope();
    }
    function reset() {
        state=null;
        $('docAction')?.remove();
        $('dcReport')?.remove();
        $('docCenter')?.remove();
        $('employeeDocumentUploadModal')?.remove();
        const modal=$('employeeDocumentModal');
        modal?.classList.remove('show','active');
        modal?.querySelector('form')?.reset();
        modal?.querySelectorAll('input,button').forEach(el=>{el.disabled=false;});
        modal?.querySelectorAll('input').forEach(el=>{el.value='';});
    }
    const openState = ()=>valid(state)?state:null;
    const get = id=>openState()?.docs.find(r=>r.id===id) || null;
    const kind = name=>{
        const value=String(name||'').toLowerCase();
        if (/iqama|إقامة|اقامة/.test(value)) return 'iqama';
        if (/passport|جواز/.test(value)) return 'passport';
        if (/contract|عقد/.test(value)) return 'contract';
        return 'other';
    };
    const types = ()=>({
        all:L('All types','كل الأنواع'),iqama:L('Iqama','الإقامة'),passport:L('Passport','جواز السفر'),
        contract:L('Contract','العقد'),other:L('Other','أخرى')
    });
    const decisions = ()=>({
        all:L('All reviews','كل المراجعات'),pending:L('Pending review','بانتظار المراجعة'),
        approved:L('Approved','معتمد'),returned:L('Changes requested','بحاجة إلى تعديل'),
        unknown:L('Review unavailable','المراجعة غير متاحة'),contract:L('Contract record','سجل عقد')
    });
    const filters = ()=>({
        all:L('All records','جميع السجلات'),expired:L('Expired','منتهي الصلاحية'),
        expiring:L('Due in 30 days','ينتهي خلال ٣٠ يومًا'),active:L('Over 30 days','أكثر من ٣٠ يومًا'),
        undated:L('No end date','بلا تاريخ انتهاء')
    });
    const classify = days=>['expired','expiring','active','undated'].find(k=>matchesDocumentExpiry(k,days));
    const date = value=>value?new Date(value+'T12:00:00Z').toLocaleDateString(L('en-GB','ar-SA-u-ca-gregory'),
        {year:'numeric',month:'short',day:'numeric',timeZone:'Asia/Riyadh'}):'—';
    function delivery(r) {
        if (r.last_notification_error) return L('Delivery issue','تعذر التسليم');
        const days=getDocumentExpiryInfo(r.expiration_date).daysLeft;
        const expected=days===null || days>30?null:days<=0?'Expired':'Expires Soon';
        if (expected && r.last_notification_status===expected && r.last_notified_at && Number.isFinite(Date.parse(r.last_notified_at)))
            return L('Sent','تم الإرسال')+' · '+date(getRiyadhDateISO(new Date(r.last_notified_at)));
        return expected?L('No confirmed delivery','لا يوجد تأكيد للتسليم'):L('Not due','لم يحن الموعد');
    }
    const key = r=>[r.source,r.id,r.expiration_date].join('/');
    const options = (labels,initial='all')=>Object.entries(labels).map(([k,v])=>`<option value="${k}"${initial===k?' selected':''}>${v}</option>`).join('');
    function documentName(name) {
        const labels={Iqaman:types().iqama,Iqama:types().iqama,Passport:types().passport,Contract:types().contract,
            License:L('License','رخصة'),Subscription:L('Subscription','اشتراك'),'CR File':L('CR File','السجل التجاري'),
            "Employee's Working License":L("Employee's Working License",'رخصة عمل الموظف')};
        const value=String(name||'—');
        const base=value.split(' (')[0];
        return Object.hasOwn(labels,base)?labels[base]+value.slice(base.length):value;
    }
    const button = (action,label,primary=false)=>`<button type="button" class="dc-btn${primary?' dc-primary':''}" onclick="documentCenter.${action}">${label}</button>`;
    const notice = text=>`<p role="status" class="dc-note">${text}</p>`;
    const reload = ()=>renderView('documents',true);
    async function load() {
        reset();
        const level=scope();
        if (!level) return notice(L('Document access unavailable','لا تتوفر صلاحية الوصول للمستندات'));
        const s=state={scope:level,user:currentUser.id,epoch:viewSessionEpoch,docs:[],rows:[],page:0,
            status:normalizeDocumentStatusFilter(new URLSearchParams(location.search).get('documentStatus'))||'all',
            schedule:hasExplicitPageGrant('schedule')};
        const directory=level==='self'?[currentUserProfile]:await db.fetchEmployeeDirectory(s.user,level).catch(()=>null);
        if (!valid(s)) return '';
        const names=new Map([[s.user,currentUserProfile.full_name]]);
        for (const p of directory||[]) {
            if (p.is_active!==false && (level==='company' || p.manager_id===s.user || p.id===s.user))
                names.set(p.id,p.full_name);
        }
        const ids=level==='company'?null:[...names.keys()];
        const visible=r=>r?.id && r.employee_id && (level==='company'||names.has(r.employee_id));
        const read=(source,owners=ids)=>db.fetchDocumentRegister(source,owners).catch(()=>null);
        const [docs,contracts,reminders]=await Promise.all([
            read('documents'),read('contracts'),s.schedule?read('reminders',[s.user]):null
        ]);
        if (!valid(s)) return '';
        s.reminders=reminders?new Map(reminders.filter(r=>r.user_id===s.user).map(r=>[r.renewal_key,r.due_date])):null;
        s.docs=(docs||[]).filter(visible);
        const uploaded=s.docs.map(r=>{
            const review=r.employee_document_reviews?.[0];
            return {...r,source:'upload',kind:kind(r.doc_name),name:documentName(r.doc_name),
                owner:r.owner_name||names.get(r.employee_id),review,decision:review?.decision||'unknown'};
        });
        const agreements=(contracts||[]).filter(r=>visible(r) && !r.is_archived).map(r=>({
            id:r.id,employee_id:r.employee_id,source:'contract',kind:'contract',name:L('Employment contract','عقد العمل'),
            owner:names.get(r.employee_id)||String(r.employee_id).slice(0,8),expiration_date:r.end_date,decision:'contract'
        }));
        s.rows=uploaded.concat(agreements).map(r=>{
            const {daysLeft}=getDocumentExpiryInfo(r.expiration_date);
            return {...r,days:daysLeft,status:classify(daysLeft)};
        }).sort((a,b)=>(a.days??Infinity)-(b.days??Infinity));
        s.rows.forEach((r,i)=>{r.index=i;});
        const initialType=new URLSearchParams(location.search).get('documentType')==='contract'?'contract':'all';
        const warnings=[];
        if (!directory && level==='team') warnings.push(L('Team unavailable. Showing personal records only.','تعذر تحميل الفريق. تظهر السجلات الشخصية فقط.'));
        if (!docs) warnings.push(L('Uploads unavailable','تعذر تحميل المستندات'));
        if (!contracts) warnings.push(L('Contract dates unavailable','تواريخ العقود غير متاحة'));
        if (uploaded.some(r=>!r.review)) warnings.push(L('Document reviews unavailable','مراجعات المستندات غير متاحة'));
        if (s.schedule && !reminders) warnings.push(L('Renewal reminders unavailable','تذكيرات التجديد غير متاحة'));
        s.partial=!docs||!contracts||(!directory && level==='team');
        const scopeLabel=level==='company'?L('Company','الشركة'):level==='team'?L('My team & me','فريقي وأنا'):L('My records','سجلاتي');
        return `<section id="docCenter">
            <div class="dc-head"><div><h2>${L('Document center','مركز المستندات')}</h2>
            <span>${scopeLabel} · ${date(getRiyadhDateISO())}</span></div>
            <div class="dc-actions">${button('reload()',L('Refresh','تحديث'))}
            ${button('exportReport()',L('Download report','تنزيل التقرير'))}
            ${button('upload()',L('Upload document','رفع مستند'),true)}</div></div>
            ${warnings.length?notice(warnings.join(' · ')):''}
            <div class="dc-stats">${Object.entries(filters()).map(([k,label])=>
                `<button type="button" data-expiry="${k}" aria-pressed="${s.status===k}" onclick="documentCenter.status('${k}')">
                <span>${label}</span><strong>${s.rows.filter(r=>k==='all'||r.status===k).length}</strong></button>`).join('')}</div>
            <div class="dc-panel"><div class="dc-tools">
            <input type="search" id="dcFind" autocomplete="off" aria-label="${L('Search records','بحث في السجلات')}"
              placeholder="${L('Search name, document or ID','البحث بالاسم أو المستند أو الرقم')}" oninput="documentCenter.filter()">
            <select id="dcType" aria-label="${L('Document type','نوع المستند')}" onchange="documentCenter.typeChanged()">${options(types(),initialType)}</select>
            <select id="dcReview" aria-label="${L('Review status','حالة المراجعة')}" onchange="documentCenter.filter()">${options(decisions())}</select>
            ${button('clear()',L('Reset','مسح الفلاتر'))}</div>
            <div id="dcResults">${results(s,s.rows.filter(r=>(initialType==='all'||r.kind===initialType) && (s.status==='all'||s.status===r.status)))}</div></div>
            </section>`;
    }
    function selected(s) {
        const search=$('dcFind').value.trim().toLowerCase();
        return s.rows.filter(r=>(s.status==='all'||s.status===r.status) &&
            ($('dcType').value==='all'||$('dcType').value===r.kind) &&
            ($('dcReview').value==='all'||$('dcReview').value===r.decision) &&
            [r.owner,r.name,r.document_id,types()[r.kind]].some(v=>String(v??'').toLowerCase().includes(search)));
    }
    function filter(page=0) {
        if (!valid(state)) return;
        state.page=page;
        $('dcResults').innerHTML=results(state,selected(state));
    }
    function status(value) {
        if (!valid(state) || !Object.hasOwn(filters(),value)) return;
        state.status=value;
        document.querySelectorAll('#docCenter [data-expiry]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.expiry===value));
        const url=new URL(location.href);
        if (value==='all') url.searchParams.delete('documentStatus');
        else url.searchParams.set('documentStatus',value);
        history.replaceState(history.state,'',url);
        filter();
    }
    function typeChanged() {
        const url=new URL(location.href);
        if ($('dcType').value==='contract') url.searchParams.set('documentType','contract');
        else url.searchParams.delete('documentType');
        history.replaceState(history.state,'',url);
        filter();
    }
    function clear() {
        $('dcFind').value='';
        $('dcType').value=$('dcReview').value='all';
        typeChanged();
        status('all');
    }
    const timeLeft = r=>r.days===null?filters().undated:r.days===0?L('Expires today','ينتهي اليوم'):
        r.days<0?L(`${-r.days} days overdue`,`متأخر ${ -r.days } يوم`):L(`${r.days} days left`,`متبقٍ ${r.days} يوم`);
    function results(s,rows) {
        if (!rows.length) return notice(s.partial?L('No matching records in the available data','لا توجد نتائج في البيانات المتاحة'):
            L('No matching records','لا توجد سجلات مطابقة'));
        const start=s.page*15;
        return `<div class="dc-count" role="status">${L('Records','السجلات')} · ${start+1}–${Math.min(rows.length,start+15)} / ${rows.length}</div>
        <div class="dc-list">${rows.slice(start,start+15).map(r=>`<article>
            <div class="dc-title"><strong>${esc(r.name)}</strong>
                <small>${esc(r.owner)}${r.document_id?' · '+esc(r.document_id):''}</small></div>
            <div><bdi>${r.days===null?'—':date(r.expiration_date)}</bdi>
                <small class="dc-${r.status}">${timeLeft(r)}</small></div>
            <div><span class="dc-badge dc-${r.decision}">${decisions()[r.decision]||decisions().unknown}</span>
                ${s.reminders?.has(key(r))?`<small>${L('Reminder set','تم ضبط التذكير')}</small>`:''}</div>
            ${button(`open(${r.index})`,canReview(s,r)?L('Review','مراجعة'):L('Details','التفاصيل'))}
        </article>`).join('')}</div>
        <div class="dc-actions">${start?button(`filter(${s.page-1})`,L('Previous','السابق')):''}
        ${start+15<rows.length?button(`filter(${s.page+1})`,L('Next','التالي')):''}</div>`;
    }

    function canReview(s,r) {
        return r.source==='upload' && s.scope!=='self' && r.employee_id!==s.user &&
            r.decision==='pending' && r.review?.id && r.review.submitted_by!==s.user;
    }
    function exportReport() {
        const s=openState();
        if (!s) return;
        if (s.partial) return showToast(L('Refresh missing records before exporting','حدّث السجلات غير المتاحة قبل التصدير'),'warning');
        const rows=selected(s);
        if (!rows.length) return showToast(L('No records to export','لا توجد سجلات للتصدير'),'info');
        if ($('dcReport')?.open) return;
        $('dcReport')?.remove();
        const dialog=document.createElement('dialog');
        dialog.id='dcReport';
        dialog.setAttribute('aria-labelledby','dcReportTitle');
        const searchLabel=L('Search name, document or ID','البحث بالاسم أو المستند أو الرقم');
        dialog.innerHTML=`<h2 id="dcReportTitle">${L('Download report','تنزيل التقرير')}</h2>
            <p>${L('Choose records from the filtered results for your Excel report. Files are excluded.',
                'اختر السجلات من النتائج المصفّاة لتقرير Excel. لا يشمل التقرير الملفات المرفقة.')}</p>
            <input type="search" class="form-control" id="dcReportFind" autocomplete="off" aria-label="${searchLabel}" placeholder="${searchLabel}">
            <div class="dc-report-tools">
                <label><input type="checkbox" id="dcReportAll"> ${L('Select all matches','تحديد كل النتائج')}</label>
                <button class="dc-btn" type="button" id="dcReportClear">${L('Clear selection','إلغاء التحديد')}</button>
            </div>
            <div id="dcReportRows"></div>
            <span id="dcReportError" role="alert"></span>
            <footer><span role="status"></span>
                <button class="dc-btn" type="button" id="dcReportCancel">${L('Cancel','إلغاء')}</button>
                <button class="dc-btn dc-primary" type="button" id="dcReportSave" disabled>${L('Download Excel','تنزيل Excel')}</button>
            </footer>`;
        document.body.append(dialog);
        const list=$('dcReportRows'), search=$('dcReportFind'), all=$('dcReportAll');
        const save=$('dcReportSave'), clearSelection=$('dcReportClear');
        const picked=new Set();
        let matches=[];
        const sync=()=>{
            const checked=matches.filter(r=>picked.has(r)).length;
            all.disabled=!matches.length;
            all.checked=!!checked && checked===matches.length;
            all.indeterminate=!!checked && checked<matches.length;
            save.disabled=clearSelection.disabled=!picked.size;
            dialog.querySelector('[role=status]').textContent=L(`${picked.size} selected`,`المحدد · ${picked.size}`);
        };
        const draw=()=>{
            const q=search.value.trim().toLowerCase();
            matches=rows.filter(r=>[r.name,r.owner,r.document_id,r.doc_name,types()[r.kind]]
                .some(v=>String(v??'').toLowerCase().includes(q)));
            list.innerHTML=matches.map((r,i)=>`<label>
                <input type="checkbox" value="${i}" ${picked.has(r)?'checked':''}>
                <span><strong>${esc(r.name)}</strong><small>${esc(r.owner)}${r.document_id?' · '+esc(r.document_id):''}</small></span>
                <bdi>${r.days===null?'—':date(r.expiration_date)}</bdi></label>`).join('') ||
                notice(L('No matching records','لا توجد سجلات مطابقة'));
            sync();
        };
        search.oninput=()=>{ draw(); list.scrollTop=0; };
        list.onchange=e=>{
            const r=matches[Number(e.target.value)];
            if (!r) return;
            if (e.target.checked) picked.add(r); else picked.delete(r);
            sync();
        };
        all.onchange=()=>{
            for (const r of matches) {
                if (all.checked) picked.add(r); else picked.delete(r);
            }
            draw();
        };
        clearSelection.onclick=()=>{ picked.clear(); draw(); };
        $('dcReportCancel').onclick=()=>dialog.close();
        dialog.onclose=()=>dialog.remove();
        save.onclick=()=>{
            if (!valid(s) || !dialog.open || !picked.size) return;
            const chosen=selected(s).filter(r=>picked.has(r));
            if (chosen.length!==picked.size) return dialog.close();
            try {
                writeReport(chosen);
                dialog.close();
            } catch {
                $('dcReportError').textContent=L('Report download failed. Please try again.','تعذر تنزيل التقرير. حاول مجددًا.');
            }
        };
        draw();
        dialog.showModal();
    }
    function writeReport(rows) {
        const data=rows.map(r=>({
            [L('Source','المصدر')]:r.source==='contract'?decisions().contract:L('Upload','ملف مرفوع'),
            [t('doc_document_id')]:String(r.document_id||''),
            [t('doc_document_name')]:String(r.name),
            [t('doc_owner_name')]:String(r.owner||''),
            [t('doc_expiry_date')]:r.days===null?'':r.expiration_date,
            [t('doc_days_left')]:r.days,
            [L('Expiry status','حالة الصلاحية')]:filters()[r.status],
            [L('Review','المراجعة')]:decisions()[r.decision],
            [L('Expiry email','بريد انتهاء الصلاحية')]:r.source==='upload'?delivery(r):'—'
        }));
        const book=XLSX.utils.book_new();
        const sheet=XLSX.utils.json_to_sheet(data);
        sheet['!cols']=[21,18,32,29,17,14,21,23,28].map(wch=>({wch}));
        sheet['!autofilter']={ref:sheet['!ref']};
        book.Workbook={Views:[{RTL:currentLang==='ar'}]};
        XLSX.utils.book_append_sheet(book,sheet,'Documents');
        XLSX.writeFile(book,`SYS-HR-documents-${getRiyadhDateISO()}.xlsx`);
    }
    function renewal(s,r) {
        if (!s.reminders || r.days===null) return '';
        const saved=s.reminders.get(key(r));
        if (saved) return notice(L('Personal reminder','تذكير شخصي')+' · '+date(getRiyadhDateISO(new Date(saved))));
        const tomorrow=getRiyadhDateISO(new Date(Date.now()+86400000));
        const proposed=getRiyadhDateISO(new Date(Date.parse(r.expiration_date+'T12:00:00Z')-30*86400000));
        return `<div class="dc-remind"><label for="dcWhen">${L('Personal reminder at 09:00 Riyadh time','تذكير شخصي الساعة ٩ صباحًا بتوقيت الرياض')}</label>
            <div class="dc-actions"><input type="date" id="dcWhen" value="${proposed>tomorrow?proposed:tomorrow}" min="${getRiyadhDateISO()}">
            ${button('remind()',L('Add to schedule','أضف إلى الجدول'))}</div></div>`;
    }
    function open(index) {
        const s=openState();
        const r=s?.rows[index];
        if (!r || s.busy) return;
        $('docAction')?.remove();
        s.active=r;
        const dialog=document.createElement('dialog');
        dialog.id='docAction';
        dialog.setAttribute('aria-labelledby','dcTitle');
        const upload=r.source==='upload';
        const line=(label,value)=>`<div><dt>${esc(label)}</dt><dd>${esc(value||'—')}</dd></div>`;
        dialog.innerHTML=`<div class="dc-head"><h2 id="dcTitle">${esc(r.name)}</h2>${button('close()',L('Close','إغلاق'))}</div>
            <dl>${line(t('doc_owner_name'),r.owner)}
            ${upload?line(t('doc_document_id'),r.document_id)+line(t('doc_responsible_name'),r.responsible_name):''}
            ${line(t('doc_expiry_date'),r.days===null?'—':date(r.expiration_date)+' · '+timeLeft(r))}
            ${upload?line(L('Expiry email','بريد انتهاء الصلاحية'),delivery(r)):''}
            ${line(L('Review','المراجعة'),decisions()[r.decision])}
            ${r.review?.reviewed_at?line(L('Reviewed','تاريخ المراجعة'),date(getRiyadhDateISO(new Date(r.review.reviewed_at)))):''}
            ${r.review?.reason?line(L('Reviewer note','ملاحظة المراجع'),r.review.reason):''}</dl>
            ${upload?`<div class="dc-actions">
                ${button('action(0)',L('Open file','فتح الملف'))}
                ${button('action(1)',L('Full details','كل التفاصيل'))}
                ${button('action(2)',L('Edit','تعديل'))}
                ${button('action(3)',L('Print','طباعة'))}
                ${button('action(4)',L('Delete','حذف'))}</div>`:''}
            ${canReview(s,r)?`<div class="dc-decision">
                <label for="dcNote">${L('Note to employee · Required for changes','ملاحظة للموظف · مطلوبة لطلب التعديل')}</label>
                <textarea id="dcNote" maxlength="500" rows="2"></textarea>
                ${r.days>0?'':notice(L('Approval requires a future expiry date','يتطلب الاعتماد تاريخ انتهاء مستقبليًا'))}
                <div class="dc-actions">${button("decide('returned')",L('Request changes','طلب تعديل'))}
                ${r.days>0?button("decide('approved')",L('Approve','اعتماد'),true):''}</div></div>`:''}
            ${renewal(s,r)}<p role="alert" id="dcError"></p>`;
        document.body.append(dialog);
        dialog.oncancel=e=>{if(s.busy)e.preventDefault();};
        dialog.onclose=()=>dialog.remove();
        dialog.showModal();
    }
    function close() { if (!state?.busy) $('docAction')?.close(); }
    function action(n) {
        const s=openState(), r=s?.active;
        if (!r || s.busy || !$('docAction')?.open || !get(r.id) || r.source!=='upload') return;
        if (n===0) return openLegacyEmployeeDocumentFile(r.id);
        close();
        [null,viewEmployeeDocument,editEmployeeDocument,printEmployeeDocument,deleteEmployeeDocument][n]?.(r.id);
    }
    function lock(s,busy) {
        s.busy=busy;
        $('docAction')?.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=busy);
    }
    async function decide(decision) {
        const s=openState(), r=s?.active;
        if (!r || s.busy || !$('docAction')?.open || !canReview(s,r) ||
            !['approved','returned'].includes(decision) || (decision==='approved' && !(getDocumentExpiryInfo(r.expiration_date).daysLeft>0))) return;
        const reason=$('dcNote').value.trim();
        if (decision==='returned' && !reason) {
            $('dcError').textContent=L('Explain the changes needed','وضح التعديلات المطلوبة');
            $('dcNote').focus();
            return;
        }
        lock(s,true);
        const saved=await db.reviewEmployeeDocument(r.id,r.review.id,decision,reason).catch(()=>false);
        if (!valid(s)) return;
        lock(s,false);
        showToast(saved?L('Review saved','تم حفظ المراجعة'):L('Review unconfirmed. Check the refreshed record.','تعذر تأكيد المراجعة. تحقق من السجل المحدث.'),saved?'success':'warning');
        await reload();
    }
    async function remind() {
        const s=openState(), r=s?.active;
        if (!r || s.busy || !s.reminders || !hasExplicitPageGrant('schedule') ||
            s.reminders.has(key(r)) || !$('docAction')?.open || !$('dcWhen')) return;
        const due=Date.parse($('dcWhen').value+'T09:00:00+03:00');
        if (!Number.isFinite(due) || due<=Date.now()) {
            $('dcError').textContent=L('Select a future reminder time','حدد وقت تذكير مستقبلي');
            return;
        }
        const due_date=new Date(due).toISOString();
        lock(s,true);
        const response=await db.createReminder({
            user_id:s.user,title:L('Renewal','تجديد')+' · '+types()[r.kind],
            description:[r.document_id || String(r.id).slice(0,8),r.expiration_date].join(' · '),
            due_date,status:'pending',recurrence_type:'NONE',recurrence_interval:1,renewal_key:key(r)
        }).catch(()=>null);
        if (!valid(s)) return;
        lock(s,false);
        if (!response?.success) {
            $('dcError').textContent=L('Unable to add reminder. Check your schedule before retrying.','تعذر إضافة التذكير. تحقق من جدولك قبل إعادة المحاولة.');
            return;
        }
        s.reminders.set(key(r),due_date);
        delete window.viewHTMLCache.schedule;
        filter(s.page);
        open(r.index);
        showToast(L('Reminder added to your schedule','تمت إضافة التذكير لجدولك'),'success');
    }
    function upload() {
        if (!valid(state)) return;
        const modal=$('employeeDocumentUploadModal');
        modal.classList.add('active');
        $('empDocName').focus();
    }
    function signature(bytes,mime) {
        const signatures={'application/pdf':[37,80,68,70,45],'image/jpeg':[255,216,255],
            'image/png':[137,80,78,71,13,10,26,10],'image/gif':[71,73,70,56],'image/webp':[82,73,70,70]};
        return signatures[mime]?.every((v,i)=>bytes[i]===v) &&
            (mime!=='image/webp' || [87,69,66,80].every((v,i)=>bytes[i+8]===v));
    }
    return {load,reset,openState,get,valid,delivery,filter,status,typeChanged,clear,open,close,action,
        reload,remind,decide,exportReport,upload,signature};
})();
window.resetDocumentsSession=documentCenter.reset;
