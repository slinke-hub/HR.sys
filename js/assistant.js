// A conversation lives only in the open dialog. Only a deliberate summary click
// calls the database, with a fixed topic. No HR record is passed to the matcher.
window.hrAssistant = (() => {
    const trigger = document.getElementById('hrAssistantButton');
    const {topics,byId,normalize} = assistantTopics;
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
        currentUserProfile?.id===currentUser.id && !!role() && (role()===normalizeAccessValue(currentUserProfile.role) ||
            (role()==='ADMIN' && isExecutiveAdminProfile(currentUserProfile))) &&
        !window.originalUserRole && enabled('hr_assistant');
    function allowed(topic) {
        if (!topic || byId.get(topic.id)!==topic || !hasExplicitPageGrant(topic.page) || (topic.feature && !enabled(topic.feature))) return false;
        if (isAdminRole(role())) return true;
        if (window.appUserDisabledPages?.includes(topic.page) || rules().some(r=>r.disabled_pages?.includes(topic.page))) return false;
        if (topic.page==='admin_page_access') return false;
        if (topic.page==='ats_beta') return ['HR MANAGER','MANAGER'].includes(role());
        if (topic.page==='approvals') return ['MANAGER','SUPERVISOR','HR MANAGER'].includes(role());
        if (topic.page==='crm' || topic.page==='clients') {
            const department=window.sidebarDepartmentsCache?.find(d=>d.id===currentUserProfile.department_id);
            return isSalesMarketingAccessProfile() || isSalesMarketingDepartmentName(department?.name);
        }
        return true;
    }
    const canRead = topic => summaries.has(topic.id) && enabled('assistant_personal') && allowed(topic);
    function reset() {
        trigger.hidden=true;
        if (!session) return;
        const {dialog,input}=session;
        session.pending?.abort();
        window.removeEventListener('resize',positionDialog);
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
    // Recheck all displayed capabilities, including before rendering any late reply.
    const access = () => topics.filter(allowed).map(t=>t.id).join(',')+'|'+enabled('assistant_personal');
    const active = s => session===s && s.epoch===viewSessionEpoch && s.user===currentUser?.id &&
        s.role===role() && s.view===currentView && available() && s.access===access();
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
        s.pending?.abort();
        s.last=null;
        s.days=0;
        s.input.value='';
        s.log.replaceChildren();
        const items=suggestions(s);
        const box=node('div','ha-welcome');
        box.append(node('h3','',label(lang(),'How can I help?','كيف أقدر أساعدك؟')),
            node('p','',label(lang(),'Ask about your work, draft a message or calculate hours. Try “Write a follow-up email” or “08:30 to 16:00”.',
                'اسأل عن عملك أو اطلب صياغة رسالة أو حساب الساعات. جرّب «اكتب رسالة متابعة» أو «من ٨:٣٠ إلى ١٦:٠٠».')));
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
    function summaryText(t,data,locale,days) {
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
        const remaining=leavePlanner.remaining(allowance,data);
        const left=leavePlanner.number(remaining);
        if (days && remaining!==null) {
            const n=leavePlanner.number(Math.abs(remaining-days));
            return L(`Available now · ${left} days\n`,`المتاح الآن · ${left} يوم\n`)+(days>remaining
                ? L(`This exceeds your balance by ${n} days.`,`تتجاوز المدة رصيدك بمقدار ${n} يوم.`)
                : L(`Estimated balance after ${days} days · ${n}`,`الرصيد التقديري بعد ${days} يوم · ${n}`));
        }
        const year=getRiyadhDateISO().slice(0,4);
        const result=allowance===null?L('Allowance unavailable','الرصيد غير متوفر'):
            L(`Days remaining · ${left} of ${allowance}`,`الأيام المتبقية · ${left} من ${allowance}`);
        return `${t[locale]} · ${year}\n${result}\n`+L(`Approved · ${data.approved}   Pending · ${data.pending}`,
            `المعتمد · ${data.approved}   قيد الانتظار · ${data.pending}`);
    }
    async function read(s,t,locale,btn,box,days) {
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
        const message=summaryText(t,data,locale,days);
        box.textContent=message || L('Summary unavailable. Retry or check the page directly.','تعذر عرض الملخص. أعد المحاولة أو افتح الصفحة مباشرة.');
        btn.querySelector('span').textContent=message?L('Refresh summary','تحديث الملخص'):L('Retry','إعادة المحاولة');
        btn.disabled=false;
        finish(s);
    }
    function answer(s,t,locale,days=0) {
        if (!allowed(t)) return close(s);
        s.last=t;
        s.days=days;
        const L=(en,ar)=>label(locale,en,ar);
        const item=bubble(s,days?L(`Estimate for ${days} days · ${t.en}. This assumes all days count this year. No request will be submitted.`,
            `تقدير لمدة ${days} يوم · ${t.ar}. يفترض احتساب كامل المدة هذه السنة. لن يُرسل أي طلب.`):L(t.answer,t.arabic),locale);
        const actions=node('div','ha-choices');
        if (canRead(t)) {
            const box=node('div','ha-result');
            box.setAttribute('role','status');
            const btn=button(days?L('Calculate with my balance','احسب من رصيدي'):L('Show my summary','عرض ملخصي'),'lock-keyhole',()=>read(s,t,locale,btn,box,days),'ha-summary');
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
        const related={annual:['apply','sick'],sick:['apply','annual'],apply:['requests'],requests:['withdraw','short'],
            attendance:['missing','location'],tasks:['newtask'],deals:['export','newdeal','stages'],export:['deals']};
        if(!days) choices(s,item,(related[t.id]||[]).map(id=>byId.get(id)),locale);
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
        s.pending?.abort();
        const last=s.last, previousDays=s.days;
        s.last=null;
        s.days=0;
        const risk=assistantHelp.guard(text);
        const restricted=assistantHelp.isPrivileged(q) && !isAdminRole(role());
        const denied=L('I can’t answer that with your current permissions.','لا أستطيع الإجابة عن ذلك ضمن صلاحياتك الحالية.');
        const hidden=risk==='private'||risk==='restricted'||risk==='others'||restricted;
        bubble(s,hidden?L('Private details hidden','تم إخفاء البيانات الخاصة'):text,locale,true);
        const estimate=assistantHelp.projection(q,last);
        const tool=assistantHelp.utility(text,locale);
        if (/^(?:how (?:do|can) i (?:reset|change) my password|(?:i )?forgot (?:my )?password|reset my password|نسيت كلمه المرور|كيف اغير كلمه المرور)$/.test(q)) {
            bubble(s,L('On the sign-in screen, choose Forgot password and enter your account email there. Follow the link in your inbox. Keep reset links and codes private.',
                'من شاشة الدخول اختر «نسيت كلمة المرور» وأدخل بريد حسابك هناك، ثم اتبع الرابط في بريدك. احتفظ بالرابط والرموز لنفسك.'),locale);
        } else if (risk==='private') {
            bubble(s,L('Leave out passwords, codes, contact details and ID numbers. Ask about the task instead.',
                'تجنب كتابة كلمات المرور والرموز وبيانات الاتصال وأرقام الهوية. اسأل عن الإجراء المطلوب.'),locale);
        } else if (risk==='others') {
            bubble(s,L('I can only summarize your own records.','يمكنني عرض ملخص سجلاتك فقط.'),locale);
        } else if (restricted||risk==='restricted') {
            bubble(s,denied,locale);
        } else if (risk==='policy') {
            bubble(s,L('Please confirm the applicable policy with HR. I can explain the steps for submitting or tracking your own request.',
                'تأكد من السياسة المعتمدة لدى الموارد البشرية. يمكنني شرح خطوات تقديم طلبك أو متابعته.'),locale);
        } else if (/^(?:what can i do here|help with this page|what is this page|اشرح هذه الصفحه|وش اقدر اسوي هنا|شرح الصفحه)$/.test(q)) {
            const here=topics.filter(t=>t.page===s.view && allowed(t));
            if(here.length===1) answer(s,here[0],locale);
            else choices(s,bubble(s,here.length?L('What would you like to do here?','ماذا تريد أن تفعل هنا؟'):
                L('I can help with these topics.','يمكنني مساعدتك في هذه المواضيع.'),locale),here.length?here:suggestions(s),locale);
        } else if (/^(thanks|thank you|شكرا|يعطيك العافيه)$/.test(q)) {
            bubble(s,L('You’re welcome.','على الرحب والسعة.'),locale);
        } else if (/^(hello|hi|hey|help|what can you do|مرحبا|السلام عليكم|اهلا|مساعده|وش تقدر تسوي)$/.test(q)) {
            choices(s,bubble(s,L('Hi! I can guide you through your available pages, draft a reminder or calculate hours. What would you like to do?',
                'أهلًا بك! يمكنني شرح الصفحات المتاحة لك أو صياغة تذكير أو حساب الساعات. كيف أساعدك؟'),locale),suggestions(s),locale);
        } else if(estimate) {
            if(canRead(estimate.topic)) answer(s,estimate.topic,locale,estimate.days);
            else bubble(s,denied,locale);
        } else if(tool) {
            bubble(s,tool,locale);
        } else if(translate) {
            if(last && allowed(last)) answer(s,last,locale,previousDays);
            else bubble(s,L('Choose a guide to translate.','اختر موضوعًا لترجمته.'),locale);
        } else {
            const matches=selection?[selection]:assistantHelp.resolve(text,last);
            const visible=matches.filter(allowed);
            if (visible.length===1) answer(s,visible[0],locale);
            else if (visible.length) {
                choices(s,bubble(s,L('Which topic did you mean?','أي موضوع تقصد؟'),locale),visible,locale);
            } else if(matches.length || assistantHelp.isPrivileged(q)) {
                bubble(s,denied,locale);
            } else {
                generalAnswer(s,text,locale,!!q && assistantHelp.general(q));
            }
        }
        if (session===s) finish(s);
    }
    async function generalAnswer(s,text,locale,eligible) {
        const L=(en,ar)=>label(locale,en,ar);
        const fallback=L('I don’t have a verified answer for that. Try one of these topics or ask HR about company policy.',
            'لا أملك إجابة موثوقة عن ذلك. جرّب أحد هذه المواضيع أو تواصل مع الموارد البشرية بشأن سياسة الشركة.');
        if(!eligible || !window.LanguageModel) {
            choices(s,bubble(s,fallback,locale),suggestions(s),locale);
            return;
        }
        const item=bubble(s,L('Thinking on this device…','جارٍ إعداد الإجابة على جهازك…'),locale);
        const controller=s.pending=new AbortController();
        const {signal}=controller;
        const timer=setTimeout(()=>controller.abort(),15000);
        signal.addEventListener('abort',()=>{
            clearTimeout(timer);
            item.querySelector('p').textContent=L('Answer stopped. Try a shorter question.','توقفت الإجابة. جرّب سؤالًا أقصر.');
        },{once:true});
        const result=await assistantHelp.generate(text,locale,signal);
        clearTimeout(timer);
        if(s.pending===controller) s.pending=null;
        if(signal.aborted || !item.isConnected || session!==s) return;
        if(!active(s)) return close(s);
        item.querySelector('p').textContent=result||fallback;
        if(result) item.append(node('p','ha-source',L('On-device AI · Verify important details','ذكاء اصطناعي على جهازك · تحقق من التفاصيل المهمة')));
        else choices(s,item,suggestions(s),locale);
        finish(s);
    }
    // The top bar can place the launcher on either side regardless of text direction.
    function positionDialog() {
        if (!session) return;
        const rect=trigger.getBoundingClientRect();
        const dialog=session.dialog;
        dialog.dataset.side=rect.left+rect.width/2 < document.documentElement.clientWidth/2 ? 'left' : 'right';
        dialog.style.setProperty('--ha-launcher-bottom',Math.ceil(rect.bottom)+'px');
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
        const s=session={dialog,input,log:dialog.querySelector('.ha-log'),user:currentUser.id,epoch:viewSessionEpoch,role:role(),view:currentView,access:access()};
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
        positionDialog();
        window.addEventListener('resize',positionDialog);
        dialog.showModal();
        input.focus({preventScroll:true});
    }
    trigger.addEventListener('click',open);
    window.addEventListener('pagehide',reset);
    window.addEventListener('pageshow',sync);
    return {reset,sync};
})();
