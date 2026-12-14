// A conversation lives only in the open dialog. Only a deliberate summary click
// calls the database, with a fixed topic. No HR record is passed to the matcher.
window.hrAssistant = (() => {
    const trigger = document.getElementById('hrAssistantButton');
    const {topics,match,normalize} = assistantTopics;
    const summaries = new Set(['annual','sick','attendance','requests']);
    let session;
    const lang = () => currentLang==='ar'?'ar':'en';
    const label = (locale,en,ar) => locale==='ar'?ar:en;
    const role = () => normalizeAccessValue(currentUserRole || currentUserProfile?.role);
    function rules() {
        const dept = currentUserProfile?.department_id || currentUser?.department_id;
        return (window.appRolePermissionsCache||[]).filter(r=>normalizeAccessValue(r.role)===role() ||
            (dept && r.role==='DEPT_'+dept));
    }
    const enabled = key => isAdminRole(role()) || (canCurrentUserUseFeature(key) &&
        !rules().some(r=>r.disabled_features?.includes(key)));
    const available = () => !!currentUser?.id && currentView!=='login' && currentUserProfile?.is_active!==false &&
        (!currentUserProfile?.id || currentUserProfile.id===currentUser.id) && enabled('hr_assistant');
    function allowed(topic) {
        if (!topic || !hasExplicitPageGrant(topic.page) || (topic.feature && !enabled(topic.feature))) return false;
        if (isAdminRole(role())) return true;
        if (window.appUserDisabledPages?.includes(topic.page) || rules().some(r=>r.disabled_pages?.includes(topic.page))) return false;
        if (topic.page==='admin_page_access') return false;
        if (topic.page==='ats_beta') return ['HR MANAGER','MANAGER'].includes(role());
        if (topic.page==='approvals') return ['MANAGER','SUPERVISOR'].includes(role()) ||
            /manager|supervisor/i.test(currentUserProfile?.job_title||'');
        return true;
    }
    const canRead = topic => summaries.has(topic.id) && enabled('assistant_personal') && allowed(topic);
    function reset() {
        trigger.hidden=true;
        if (!session) return;
        const {dialog,input}=session;
        session=null;
        input.value='';
        dialog.close();
        dialog.replaceChildren();
        dialog.remove();
    }
    function sync() {
        if (session && !active(session)) reset();
        trigger.hidden=!available();
        trigger.title=label(lang(),'Ask the HR assistant','اسأل مساعد الموارد البشرية');
        trigger.setAttribute('aria-label',trigger.title);
    }
    const active = s => session===s && s.epoch===viewSessionEpoch && s.user===currentUser?.id &&
        s.role===role() && s.view===currentView && available();
    function close(s) {
        if (session!==s) return;
        reset();
        sync();
        if (!trigger.hidden) trigger.focus({preventScroll:true});
    }
    function node(tag,cls,text) {
        const el=document.createElement(tag);
        el.className=cls;
        if (text) el.textContent=text;
        return el;
    }
    function button(text,icon,action,cls='ha-choice') {
        const btn=node('button',cls);
        btn.type='button';
        const mark=node('i','');
        mark.dataset.lucide=icon;
        mark.setAttribute('aria-hidden','true');
        btn.append(mark,node('span','',text));
        btn.addEventListener('click',action);
        return btn;
    }
    function finish(s) {
        while (s.log.children.length>20) s.log.firstElementChild.remove();
        window.lucide?.createIcons({root:s.dialog});
        s.log.scrollTop=s.log.scrollHeight;
    }
    function bubble(s,text,locale,mine=false) {
        const item=node('div',mine?'ha-message ha-mine':'ha-message');
        item.lang=locale;
        item.dir=locale==='ar'?'rtl':'ltr';
        item.append(node('p','',text));
        s.log.append(item);
        return item;
    }
    function choices(s,host,items,locale) {
        const list=node('div','ha-choices');
        for (const t of items.filter(allowed)) {
            const btn=button(t[locale],t.icon,()=>send(s,t[locale],t));
            btn.dataset.topic=t.id;
            list.append(btn);
        }
        if (list.children.length) host.append(list);
    }
    function suggestions(s) {
        const picks=topics.filter(allowed).sort((a,b)=>Number(b.page===s.view)-Number(a.page===s.view));
        return picks.filter((t,i)=>picks.findIndex(other=>other.page===t.page)===i).slice(0,4);
    }
    function welcome(s) {
        s.last=null;
        s.input.value='';
        s.log.replaceChildren();
        const items=suggestions(s);
        const box=node('div','ha-welcome');
        box.append(node('h3','',label(lang(),'How can I help?','كيف أقدر أساعدك؟')),
            node('p','',items.length?label(lang(),'Ask in English or Arabic, or choose a topic.','اسأل بالعربية أو الإنجليزية، أو اختر موضوعًا.'):
                label(lang(),'No help topics are available for your access level.','لا توجد مواضيع متاحة ضمن صلاحياتك.')));
        choices(s,box,items,lang());
        if (topics.filter(allowed).length>items.length) {
            const more=button(label(lang(),'All topics','جميع المواضيع'),'layout-grid',()=>{
                if (!active(s)) return close(s);
                more.remove();
                choices(s,box,topics.filter(t=>!items.includes(t)),lang());
                window.lucide?.createIcons({root:box});
            },'ha-more');
            box.append(more);
        }
        s.log.append(box);
        finish(s);
    }
    function summaryText(t,data,locale) {
        const L=(en,ar)=>label(locale,en,ar);
        const count=n=>Number.isSafeInteger(n)&&n>=0;
        if (!data) return '';
        if (t.id==='attendance') {
            if (data.state==='in') return L('You’re clocked in. Today’s shift is open.','سجّلت حضورك اليوم وما زالت ورديتك مفتوحة.');
            if (data.state==='out') return L('You’ve clocked out. No shift is open today.','سجّلت انصرافك ولا توجد وردية مفتوحة اليوم.');
            return data.state==='none'?L('There is no clock-in recorded for today.','لا يوجد تسجيل حضور لهذا اليوم.'):'';
        }
        if (!count(data.pending)) return '';
        if (t.id==='requests') {
            if (!count(data.total)||data.total<data.pending) return '';
            return data.total?L(`Pending requests · ${data.pending} of ${data.total}`,`الطلبات قيد الانتظار · ${data.pending} من ${data.total}`):
                L('You have no recorded requests.','لا توجد طلبات مسجّلة لك.');
        }
        if (!count(data.approved)) return '';
        const allowance=leavePlanner.allowance(data.allowance);
        const left=leavePlanner.number(leavePlanner.remaining(allowance,data));
        const year=getRiyadhDateISO().slice(0,4);
        const result=allowance===null?L('Allowance unavailable','الرصيد غير متوفر'):
            L(`Days remaining · ${left} of ${allowance}`,`الأيام المتبقية · ${left} من ${allowance}`);
        return `${t[locale]} · ${year}\n${result}\n`+L(`Approved · ${data.approved}   Pending · ${data.pending}`,
            `المعتمد · ${data.approved}   قيد الانتظار · ${data.pending}`);
    }
    async function read(s,t,locale,btn,box) {
        if (!active(s)||!canRead(t)) return close(s);
        if (btn.disabled) return;
        btn.disabled=true;
        const L=(en,ar)=>label(locale,en,ar);
        box.textContent=L('Checking your records…','جارٍ مراجعة سجلك…');
        finish(s);
        let data;
        try { data=await db.fetchAssistantSummary(t.id,s.user); } catch { data=null; }
        if (!box.isConnected || session!==s) return;
        if (!active(s)||!canRead(t)) return close(s);
        const message=summaryText(t,data,locale);
        box.textContent=message || L('Summary unavailable. Retry or check the page directly.','تعذر عرض الملخص. أعد المحاولة أو افتح الصفحة مباشرة.');
        btn.querySelector('span').textContent=message?L('Refresh summary','تحديث الملخص'):L('Retry','إعادة المحاولة');
        btn.disabled=false;
        finish(s);
    }
    function answer(s,t,locale) {
        if (!allowed(t)) return close(s);
        s.last=t;
        const L=(en,ar)=>label(locale,en,ar);
        const item=bubble(s,L(t.answer,t.arabic),locale);
        const actions=node('div','ha-choices');
        if (canRead(t)) {
            const box=node('div','ha-result');
            box.setAttribute('role','status');
            const btn=button(L('Show my summary','عرض ملخصي'),'lock-keyhole',()=>read(s,t,locale,btn,box),'ha-summary');
            item.append(box);
            actions.append(btn);
        }
        const page=document.querySelector(`.sidebar-nav [data-view="${t.page}"] span`)?.textContent.trim();
        const link=button((page?L('Open ','فتح ')+page:L('Open page','فتح الصفحة')),'arrow-up-right',()=>{
            const ok=active(s)&&allowed(t);
            close(s);
            if (ok) window.renderView(t.page);
        },'ha-link');
        actions.append(link);
        item.append(actions);
    }
    function send(s,raw,selection) {
        if (!active(s)) return close(s);
        const text=raw.trim().slice(0,400);
        if (!text) return;
        s.input.value='';
        s.log.querySelector('.ha-welcome')?.remove();
        const q=normalize(text);
        let locale=/[ء-ي]/.test(text)?'ar':/[A-Za-z]/.test(text)?'en':lang();
        const translate=/^(in arabic|arabic|بالعربي|بالعربيه|عربي|in english|english|بالانجليزي|بالانجليزيه)$/.test(q);
        if (translate) locale=/arabic|عربي/.test(q)?'ar':'en';
        const L=(en,ar)=>label(locale,en,ar);
        // Omit likely credentials and identifiers even from the conversation display.
        const sensitive=/@|(?:[0-9٠-٩۰-۹][\s-]*){6}/.test(text) ||
            /password|passcode|api key|\botp\b|كلمه (المرور|السر)|رمز التحقق/.test(q);
        bubble(s,sensitive?L('Private details hidden','تم إخفاء البيانات الخاصة'):text,locale,true);
        if (sensitive) {
            bubble(s,L('Leave out passwords, codes, contact details and ID numbers. Ask about the task instead.',
                'تجنب كتابة كلمات المرور والرموز وبيانات الاتصال وأرقام الهوية. اسأل عن الإجراء المطلوب.'),locale);
        } else if (/\b(other employees?|someone else|co[ -]?workers?|all employees|my team|colleague)\b|زميلي|موظف اخر|كل الموظفين|جميع الموظفين/.test(q)) {
            bubble(s,L('I can only summarize your own records. For team requests, use the pages available to your role.',
                'يمكنني عرض ملخص سجلاتك فقط. لطلبات الفريق استخدم الصفحات المتاحة لدورك.'),locale);
        } else if (/^(thanks|thank you|شكرا|يعطيك العافيه)$/.test(q)) {
            bubble(s,L('You’re welcome.','على الرحب والسعة.'),locale);
        } else {
            const matches=selection?[selection]:translate&&s.last?[s.last]:match(text);
            const visible=matches.filter(allowed);
            if (visible.length===1) answer(s,visible[0],locale);
            else if (!visible.length && matches.length) {
                s.last=null;
                bubble(s,L('This topic isn’t available with your current permissions.','هذا الموضوع غير متاح ضمن صلاحياتك الحالية.'),locale);
            } else {
                s.last=null;
                const prompt=visible.length?L('Which topic did you mean?','أي موضوع تقصد؟'):
                    L('I can help with SYS.HR workflows. Choose a topic or ask HR for a policy decision.',
                        'يمكنني شرح إجراءات النظام. اختر موضوعًا أو تواصل مع الموارد البشرية للاستفسار عن السياسات.');
                choices(s,bubble(s,prompt,locale),visible.length?visible:suggestions(s),locale);
            }
        }
        if (session===s) finish(s);
    }
    function open() {
        if (!available()||session) return;
        const L=(en,ar)=>label(lang(),en,ar);
        const dialog=node('dialog','');
        dialog.id='hrAssistant';
        dialog.setAttribute('aria-labelledby','haTitle');
        dialog.setAttribute('aria-describedby','haPrivacy');
        dialog.innerHTML=`<div class="ha-head"><div class="ha-mark"><i data-lucide="sparkles"></i></div>
            <div><h2 id="haTitle">${L('HR assistant','مساعد الموارد البشرية')}</h2>
            <p>${L('On this device · Read only','على هذا الجهاز · للقراءة فقط')}</p></div></div>
            <div class="ha-log" role="log" aria-live="polite"></div>
            <form autocomplete="off"><div class="ha-compose"><input type="text" dir="auto" maxlength="400" spellcheck="false"
                aria-label="${L('Your question','سؤالك')}" placeholder="${L('Ask about SYS.HR…','اسأل عن النظام…')}" autocomplete="off" enterkeyhint="send"></div>
            <p id="haPrivacy">${L('Questions stay here. Close to clear. Leave out sensitive details.','تبقى الأسئلة هنا وتُمسح عند الإغلاق. تجنب البيانات الحساسة.')}</p></form>`;
        const input=dialog.querySelector('input');
        const s=session={dialog,input,log:dialog.querySelector('.ha-log'),user:currentUser.id,epoch:viewSessionEpoch,role:role(),view:currentView};
        const control=(name,icon,fn)=>{
            const btn=button(name,icon,fn,'ha-icon');
            btn.title=name;
            btn.setAttribute('aria-label',name);
            return btn;
        };
        dialog.querySelector('.ha-head').append(control(L('New chat','محادثة جديدة'),'square-pen',()=>{
            if (!active(s)) return close(s);
            welcome(s);
            input.focus();
        }),control(L('Close','إغلاق'),'x',()=>close(s)));
        const submit=control(L('Send','إرسال'),'arrow-up',()=>{});
        submit.type='submit';
        dialog.querySelector('.ha-compose').append(submit);
        dialog.querySelector('form').addEventListener('submit',e=>{e.preventDefault();send(s,input.value);});
        dialog.addEventListener('cancel',e=>{e.preventDefault();close(s);});
        dialog.addEventListener('close',()=>close(s));
        document.body.append(dialog);
        welcome(s);
        dialog.showModal();
        input.focus({preventScroll:true});
    }
    trigger.addEventListener('click',open);
    window.addEventListener('pagehide',reset);
    window.addEventListener('pageshow',sync);
    return {reset,sync};
})();
