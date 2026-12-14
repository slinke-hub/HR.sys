// The classifier can only select a reviewed answer. Never interpret a prompt as an action.
const assistantTopics = (() => {
    const topics = [];
    function add(id, page, icon, en, ar, answer, arabic, examples, feature) {
        topics.push({id,page,icon,en,ar,answer,arabic,examples:[en,ar,...examples.split('|')],feature});
    }
    add('annual','leave','calendar-days','My leave balance','رصيد إجازاتي',
        'Leave shows your annual allowance and remaining days for the selected year. Both approved and pending days reduce the available balance.',
        'تعرض صفحة الإجازات رصيدك السنوي والمتبقي للسنة المحددة. تُخصم الأيام المعتمدة والأيام قيد الانتظار من الرصيد المتاح.',
        'annual leave|leave balance|vacation balance|vacation days left|how many days off do I have left|remaining annual vacation|how much leave do I have|time off balance|leave days remaining|كم باقي لي إجازة|رصيد الإجازات السنوية|كم يوم إجازة متبقي|رصيدي السنوي|كم يوم باقي من رصيد اجازتي|الإجازة السنوية');
    add('apply','leave','calendar-plus','Request time off','تقديم طلب إجازة',
        'In Leave, choose Request leave. Select the type and dates, check the duration and submit it for review. I can guide you through the steps, but only you can submit it.',
        'من صفحة الإجازات اختر «طلب إجازة». حدّد النوع والتواريخ، ثم راجع المدة وأرسل الطلب للاعتماد. يمكنك إرساله بنفسك من الصفحة.',
        'apply for leave|apply for annual leave|apply for vacation|book vacation|request leave|take a day off|submit a leave request|new leave|request sick leave|كيف أقدم إجازة|أبغى إجازة|أبغى أطلب إجازة|طلب اجازة مرضية|تقديم اجازة سنوية|طلب إجازة|استئذان','request_edit');
    add('sick','leave','heart-pulse','My sick leave balance','رصيد الإجازة المرضية',
        'Check the sick leave row in Leave for the selected year. A dash means the allowance is unavailable. HR can confirm the allowance and any required paperwork.',
        'راجع بند الإجازة المرضية للسنة المحددة. تشير الشرطة إلى عدم توفر الرصيد. تواصل مع الموارد البشرية لتأكيد الرصيد والمستندات المطلوبة.',
        'sick days|sick leave remaining|sick leave|medical leave balance|مرضية|الإجازات المرضية|رصيدي المرضي|كم يوم مرضي باقي');
    add('attendance','time','clock','Did I clock in today?','هل سجلت حضوري اليوم؟',
        'Open Time & Attendance and check today’s shift. An entry with a start time and no end time means you are still clocked in. Times follow Riyadh.',
        'افتح الحضور والانصراف وراجع وردية اليوم. وجود وقت حضور دون وقت انصراف يعني أن ورديتك ما زالت مفتوحة. التوقيت حسب الرياض.',
        'attendance|am I clocked in|check in|clock out|punch in|shift today|time and attendance|check out|where to clock in|حضور|انصراف|دوام اليوم|سجل الحضور والانصراف|وقت الدوام|بصمة|هل بصمت اليوم|تسجيل الدخول للدوام');
    add('requests','requests','inbox','My pending requests','طلباتي المعلقة',
        'Open Requests and find the request by date and type. Check its status and the current approval stage before submitting a duplicate.',
        'افتح الطلبات وابحث عن طلبك حسب التاريخ والنوع. راجع الحالة ومرحلة الاعتماد الحالية قبل تقديم طلب مكرر.',
        'track my request|request status|my requests|was my request approved|pending approvals for my requests|status of my leave request|how many pending requests|حالة طلبي|طلباتي|متابعة الطلبات|كم طلب معلق|وين وصل طلبي|تمت الموافقة على طلبي|حالة طلب الإجازة');
    add('payslip','payroll','receipt','Find my payslip','عرض قسيمة راتبي',
        'In Payroll, open a released payslip for the month you need. Choose Print / Save PDF for a copy. If the period is missing, ask Payroll whether it has been released.',
        'من الرواتب افتح قسيمة الراتب الصادرة للشهر المطلوب. اختر «طباعة / حفظ PDF» للحصول على نسخة. إذا لم يظهر الشهر، استفسر من قسم الرواتب عن الإصدار.',
        'payslip|pay slip|salary|salary slip|payroll|download my payslip|paystub|راتبي|مسير الرواتب|قسيمة الراتب|كشف راتب|طباعة قسيمة');
    add('documents','documents','files','Check document expiry','متابعة انتهاء المستندات',
        'In Documents, filter by expiry status and open a record to check its date and review status. Use Upload document to submit a new file for review.',
        'في المستندات اختر حالة الصلاحية، ثم افتح السجل لمراجعة تاريخ الانتهاء وحالة المراجعة. اختر «رفع مستند» لإرسال ملف جديد للمراجعة.',
        'documents|upload a document|renew my ID|expired files|expiring iqama|passport|مستنداتي|رفع مستند|رفع ملف|الوثائق|انتهاء الإقامة|تجديد الهوية|صلاحية الجواز');
    add('profile','profile','user-round','My profile','ملفي الشخصي',
        'Open your profile to check your contact and employment details. For a field you cannot edit, ask HR to correct it.',
        'افتح ملفك الشخصي لمراجعة بيانات التواصل والعمل. اطلب من الموارد البشرية تصحيح الحقول التي لا يمكنك تعديلها.',
        'profile|change phone number|personal details|update my information|رقم جوالي|تحديث بياناتي|الملف الشخصي');
    add('tasks','tasks','list-checks','Find my tasks','البحث عن مهامي',
        'Open Task Manager and filter by assignee or status. Open the task to check its due date and latest comments.',
        'افتح إدارة المهام وصفِّ المهام حسب المسؤول أو الحالة. افتح المهمة لمراجعة الموعد النهائي وآخر التعليقات.',
        'tasks|my assignments|task|overdue tasks|مهامي|المهام المتأخرة|إدارة المهام');
    add('goals','performance','target','Track my goals','متابعة أهدافي',
        'Open Performance, choose a goal and update its progress in the same unit as its target. Reaching the target completes the goal.',
        'افتح الأداء واختر هدفًا، ثم حدّث التقدم بوحدة القياس نفسها المستخدمة في المستهدف. يكتمل الهدف عند بلوغ المستهدف.',
        'kpi|goals|performance|progress|performance targets|الأداء|مؤشرات الأداء|تحديث الهدف|أهداف');
    add('reviews','appraisals_beta','clipboard-check','Read my appraisal','مراجعة تقييمي',
        'Open Appraisals to read a published review. You can acknowledge it and add feedback. Drafts stay private to the reviewer.',
        'افتح التقييمات لقراءة التقييم المنشور. يمكنك تأكيد الاطلاع وإضافة تعليق. لا يطّلع على المسودة إلا كاتب التقييم.',
        'appraisals|performance review|annual review|تقييم الأداء|التقييم السنوي|تقييم الموظف');
    add('training','lms_beta','graduation-cap','My training','تدريبي',
        'In Training, check which activities are required and their due dates. Start an assignment and mark it complete after you finish.',
        'في التدريب راجع الأنشطة المطلوبة ومواعيدها. ابدأ النشاط وسجّل اكتماله بعد الانتهاء منه.',
        'courses|training|learning|التدريب|الدورات|دورة');
    add('recruit','ats_beta','users','Schedule an interview','جدولة مقابلة',
        'In Recruitment, screen the application and schedule a 30-minute interview in Riyadh time. Send the invitation separately. After the start time, record the rating and notes and request independent approval.',
        'في التوظيف راجع الطلب وحدّد مقابلة لمدة ٣٠ دقيقة بتوقيت الرياض. أرسل الدعوة بشكل منفصل. بعد موعد البدء سجّل التقييم والملاحظات واطلب اعتمادًا مستقلًا.',
        'recruitment|vacancies|hiring candidates|screen applicants|interviews|hiring approval|who can approve a hiring request|التوظيف|الشواغر|اعتماد التوظيف|المرشحين|مقابلة عمل');
    add('onboard','ats_beta','clipboard-list','Onboard a new hire','تهيئة موظف جديد',
        'After approval, record the offer and confirm the accepted hire with a start date. In Onboarding, track the account, contract, documents, equipment and orientation. Account creation is a separate admin step.',
        'بعد الاعتماد سجّل العرض وقبول التوظيف وتاريخ المباشرة. في التهيئة تابع الحساب والعقد والمستندات والتجهيزات والتعريف بالعمل. ينشئ المسؤول الحساب بشكل منفصل.',
        'onboarding|new hire checklist|employee onboarding|تهيئة|مباشرة موظف جديد|التهيئة الوظيفية');
    add('approvals','approvals','check-check','Review approvals','مراجعة الاعتمادات',
        'Open Approvals and review the details of an item assigned to you. Make the decision there. This chat cannot approve or reject a request.',
        'افتح الاعتمادات وراجع تفاصيل الطلب المسند إليك. اتخذ القرار من الصفحة نفسها. لا يمكن اعتماد الطلب أو رفضه من المحادثة.',
        'approval queue|approve requests|pending approvals|approve a request|الموافقات|طلبات بانتظار اعتمادي|اعتماد الطلبات','request_approval');
    add('controls','admin_page_access','sliders-horizontal','Manage the assistant','إعدادات المساعد',
        'In Page Access Controls, expand Feature controls. Disable HR assistant or just its personal summaries for a role, department or user. Removing the restriction restores the default.',
        'في صلاحيات الصفحات افتح «التحكم في الميزات». عطّل مساعد الموارد البشرية أو الملخصات الشخصية لدور أو قسم أو مستخدم. أزل القيد لاستعادة الإعداد الافتراضي.',
        'assistant settings|disable assistant|feature controls|assistant permissions|تعطيل المساعد|التحكم في المساعد|صلاحيات المساعد');

    add('withdraw','requests','undo-2','Withdraw my request','سحب طلبي',
        'Find your pending item in Requests. If Withdraw is available, check the dates and type before confirming. If it has already been processed, contact HR about a correction.',
        'ابحث عن طلبك المعلّق في الطلبات. إذا ظهر خيار السحب، راجع التواريخ والنوع قبل التأكيد. إذا تمت معالجة الطلب فتواصل مع الموارد البشرية لتصحيحه.',
        'cancel my leave request|withdraw a pending request|undo my request|cancel request|سحب الطلب|الغي طلب اجازتي|إلغاء طلب معلق|كيف اسحب الطلب','request_edit');
    add('short','requests','timer','Request a few hours off','طلب استئذان بالساعات',
        'For today, open Requests → New request → Leave request → Short leave. Choose the reason and duration, then review before submitting.',
        'لاستئذان اليوم، افتح الطلبات ثم طلب جديد، واختر طلب إجازة ثم استئذان قصير. اختر السبب والمدة وراجع الطلب قبل إرساله.',
        'short leave|leave early|hourly leave|two hours off|permission to leave early|استئذان ساعتين|خروج مبكر|اطلع بدري|استاذن ساعه','request_edit');
    add('support','requests','headphones','Request IT support','طلب دعم فني',
        'Choose New request in Requests and select IT Support. Review the request and submit it once. Check its status in Requests. Never send passwords or sign-in codes.',
        'من الطلبات اختر طلبًا جديدًا ثم الدعم الفني. راجع الطلب وأرسله مرة واحدة وتابع حالته في الطلبات. لا ترسل كلمات المرور أو رموز الدخول.',
        'tech support|contact IT|technical help|it ticket|مشكلة تقنية|الدعم الفني|طلب صيانة','request_edit');
    add('loan','requests','wallet','Apply for a loan','تقديم طلب سلفة',
        'In Requests, choose New request and then Loan. Enter the amount and reason in the form, review them and submit. Ask HR about eligibility and repayment terms.',
        'من الطلبات اختر طلبًا جديدًا ثم سلفة. أدخل المبلغ والسبب في النموذج وراجعهما قبل الإرسال. استفسر من الموارد البشرية عن الشروط وآلية السداد.',
        'loan request|request a loan|salary advance|طلب قرض|طلب سلفه|كيف اطلب سلفه','request_edit');
    add('clients','clients','contact','Add a client','إضافة عميل',
        'In Clients, check for an existing record first. Choose New Client, fill in the required details and review them before saving. Enter contact details only in the form.',
        'تحقق أولًا من وجود العميل في صفحة العملاء. اختر عميلًا جديدًا وأكمل الحقول المطلوبة وراجعها قبل الحفظ. أدخل بيانات التواصل في النموذج فقط.',
        'new client|create client|add customer|عميل جديد|انشاء عميل جديد|اضافه عميل جديد');
    add('missing','time','clock-alert','Fix a missing punch','نسيت تسجيل الحضور أو الانصراف',
        'Check the date and shift in Time & Attendance. For a missing punch, send the date and actual start or end time to HR for review. A new punch today cannot correct a previous day.',
        'راجع تاريخ الوردية في الحضور والانصراف. إذا نقص تسجيل، أرسل التاريخ ووقت الحضور أو الانصراف الفعلي للموارد البشرية للمراجعة. التسجيل اليوم لا يصحّح يومًا سابقًا.',
        'missed punch|forgot to clock out|forgot to clock in|wrong attendance time|نسيت ابصم|نسيت اسجل خروج|تعديل البصمة|بصمة ناقصة');
    add('location','time','map-pin','Clock-in location help','مشكلة موقع الحضور',
        'Allow location for this site and turn on location services. If a photo is requested, allow camera access. Retry from your actual work location. If it still fails, report the time and message to HR.',
        'فعّل خدمة الموقع واسمح للموقع باستخدامها. إذا طُلبت صورة، اسمح باستخدام الكاميرا. أعد المحاولة من مكان عملك الفعلي. إذا استمرت المشكلة أبلغ الموارد البشرية بالوقت والرسالة.',
        'cannot clock in|clock in location|location denied|gps not working|attendance camera|مشكله الموقع|رفض الموقع|ما اقدر ابصم|الكاميرا لا تعمل','attendance_clock');
    add('newtask','tasks','list-plus','Create a task','إنشاء مهمة',
        'In Task Manager, choose a list where you can add tasks. Give the task a clear title, choose the assignee and due date, then save. Include the expected result in the description.',
        'في إدارة المهام اختر قائمة تتيح لك الإضافة. اكتب عنوانًا واضحًا وحدد المسؤول والموعد النهائي ثم احفظ. اذكر النتيجة المطلوبة في الوصف.',
        'new task|assign a task|add a task|انشاء مهمه|اضافه مهمه|اسناد مهمه','task_create');
    add('alerts','notifications','bell','Find unread notifications','الإشعارات غير المقروءة',
        'Open Notifications and filter for unread items. Open an item to check its details. If the related record is no longer available, check with the sender.',
        'افتح الإشعارات واختر غير المقروءة. افتح الإشعار لمراجعة التفاصيل. إذا لم يعد السجل المرتبط متاحًا، تواصل مع المرسل.',
        'my notifications|unread alerts|inbox|اشعاراتي|التنبيهات|الرسائل غير المقروءه','notifications');
    add('projects','projects','folder-kanban','Find a project','البحث عن مشروع',
        'Open Projects and search for the project by name. Open the matching project to review its tasks and deadlines. Ask the project lead if it is missing.',
        'افتح المشاريع وابحث بالاسم. اختر المشروع لمراجعة مهامه ومواعيده. إذا لم يظهر، تواصل مع مسؤول المشروع.',
        'my projects|project tasks|project deadlines|مشاريعي|المشاريع|مهام مشروع');
    add('deals','crm','columns-3','Find a CRM deal','البحث عن صفقة',
        'In CRM, search by deal, client or creator. Select the card to open details. The creator and the assigned employee can be different. For a lost deal, the card opens the loss summary.',
        'في إدارة العملاء ابحث باسم الصفقة أو العميل أو منشئ الصفقة. افتح البطاقة للتفاصيل. قد يختلف المنشئ عن الموظف المكلّف. تعرض بطاقة الصفقة الخاسرة ملخص الخسارة.',
        'crm|deal creator|who created the deal|open deal details|deal card|مين انشا الصفقة|منشئ الصفقه|تفاصيل الصفقه|بطاقه الصفقه');
    add('export','crm','file-spreadsheet','Download CRM deals','تنزيل الصفقات',
        'From the pipeline, choose Download. Pick a period or enter both dates. The range uses creation dates and includes both days in Riyadh time. Check the filters and deal count before downloading Excel.',
        'من مسار الصفقات اختر التنزيل. اختر فترة أو حدّد تاريخي البداية والنهاية. تعتمد الفترة على تاريخ الإنشاء وتشمل اليومين بتوقيت الرياض. راجع التصفية وعدد الصفقات قبل تنزيل ملف إكسل.',
        'export crm|download deals by date|export deals to excel|download crm data|تصدير الصفقات|تحميل الصفقات حسب التاريخ|تصدير اكسل');
    add('newdeal','crm','plus','Add a new deal','إضافة صفقة جديدة',
        'Choose New deal in CRM, select the client and enter a clear title. Complete the required fields and review the assignment before saving.',
        'اختر صفقة جديدة في إدارة العملاء. حدّد العميل واكتب عنوانًا واضحًا. أكمل الحقول المطلوبة وراجع التكليف قبل الحفظ.',
        'create deal|new deal|add deal|اضافه صفقه|انشاء صفقه','crm_create_deal');
    add('stages','crm','arrow-right-left','Move a deal','تغيير مرحلة الصفقة',
        'Open the deal and choose an available move. The five stages are Lead, Qualification, Discussion, Won and Lost. Complete the required steps on the card before moving forward.',
        'افتح الصفقة واختر انتقالًا متاحًا. المراحل الخمس هي عميل محتمل والتأهيل والمناقشة والفوز والخسارة. أكمل الخطوات المطلوبة في البطاقة قبل الانتقال.',
        'pipeline stages|change deal stage|crm stages|deal stages|مراحل الصفقات|نقل الصفقه|تغيير المرحله','crm_stage_change');

    // Local nearest-neighbour classification. Each example is a sparse TF-IDF vector
    // combining words and boundary-aware trigrams for inflections and typing errors.
    const normalize = text => text.toLowerCase().normalize('NFKC')
        .replace(/[\p{Cf}\u064B-\u065F\u0670ـ]/gu,'').replace(/[آأإٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
        .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const stop = new Set('i is a the my me you can please for to how do want where get show find what about كم هل كيف لي من علي في وين ممكن اريد ابغي'.split(' '));
    function features(text) {
        const result = new Set();
        for (let word of normalize(text).split(' ')) {
            if (!word || stop.has(word)) continue;
            if (word.length>4) word=word.replace(/^ال/,'');
            result.add('w:'+word);
            const bounded='^'+word+'$';
            for (let i=0;i<bounded.length-2;i++) result.add(bounded.slice(i,i+3));
        }
        return result;
    }
    const examples=topics.flatMap(topic=>topic.examples.map(q=>({topic,keys:features(q)})));
    const freq=new Map();
    for (const row of examples) for (const k of row.keys) freq.set(k,(freq.get(k)||0)+1);
    const weight=k=>(k.startsWith('w:')?2:1)*Math.log(1+examples.length/(1+(freq.get(k)||0)))**2;
    const size=keys=>Math.sqrt([...keys].reduce((sum,k)=>sum+weight(k),0));
    for (const row of examples) row.size=size(row.keys);
    const byId=new Map(topics.map(t=>[t.id,t]));
    function match(text) {
        const exact=topics.find(t=>t.en.toLowerCase()===text.toLowerCase() || t.ar===text);
        if (exact) return [exact];
        const query=features(text), length=size(query);
        if (!length) return [];
        const scores=new Map();
        for (const row of examples) {
            let dot=0;
            for (const k of row.keys) if (query.has(k)) dot+=weight(k);
            const score=dot/(length*row.size);
            if (score>=.43 && score>(scores.get(row.topic)||0)) scores.set(row.topic,score);
        }
        const ranked=[...scores].sort((a,b)=>b[1]-a[1]);
        return ranked.filter(([,score])=>score>=ranked[0][1]-.09).slice(0,3).map(([topic])=>topic);
    }
    return {topics,match,normalize,byId};
})();
