'use strict';
function mountTaskWorkspace(root=document,bridge=null){
const lifecycle=new AbortController(), {signal}=lifecycle;
const surface=bridge?root.querySelector('.workspace-body'):document.body;
const locale=bridge?surface:document.documentElement;
const $=s=>root.querySelector(s), $$=s=>[...root.querySelectorAll(s)];
function icons(){
 if(!bridge)return lucide.createIcons();
 for(const el of $$('i[data-lucide]')){
  const key=el.dataset.lucide.replace(/(^|-)([a-z0-9])/g,(_,sep,c)=>c.toUpperCase());
  const definition=lucide.icons[key];
  if(!definition)continue;
  const svg=lucide.createElement(definition);
  svg.classList.add('lucide');svg.setAttribute('aria-hidden','true');
  el.replaceWith(svg);
 }
}
const listen=(node,type,cb)=>node.addEventListener(type,cb,{signal});
const app=$('#app'),modal=$('#popup'),toast=$('#toast');
let listId="",S,ctx,project,view='board',q='',filters={},focusId,dirty=false,loading=false,notice,dragged,selected=new Set(),page=0,sort='title',asc=1,period='month',date,menu,inspect=false;
// The app remounts this workspace on language changes. Only standalone V2 owns a locale preference.
let prefs={},ar=bridge?.language==='ar',light=false;
let insightsOpen=false;
let reportReturn=null;
const tr=(en,arabic)=>ar?arabic:en;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>`<i data-lucide="${n}" aria-hidden="true"></i>`;
const btn=(act,label,ic='',cls='',id='',extra='')=>`<button type="button" data-do="${act}" data-id="${esc(id)}" class="${cls}" title="${esc(label)}" aria-label="${esc(label)}" ${extra}>${ic?icon(ic):''}${cls.includes('solo')?'':esc(label)}</button>`;
const opt=(id,label,current)=>`<option value="${esc(id)}" ${id===current?'selected':''}>${esc(label)}</option>`;
const statuses=['todo','in_progress','review','completed'],priorities=['low','medium','high','urgent'];
const labels={
 board:['Task Manager','المهام'],
 list:['List','قائمة'],
 projects:['Projects','المشاريع'],
 day:['My Day','يومي'],
 calendar:['Calendar','التقويم'],
 reports:['Reports','التقارير'],
 settings:['Settings','الإعدادات'],
 dashboard:['Dashboard','الرئيسية'],
 todo:['Backlog','قائمة الانتظار'],
 in_progress:['In Progress','قيد التنفيذ'],
 review:['In Review','قيد المراجعة'],
 completed:['Done','مكتمل'],
 low:['Low','منخفضة'],
 medium:['Medium','متوسطة'],
 high:['High','عالية'],
 urgent:['Urgent','عاجلة'],
 mine:['My Tasks','مهامي'],
 important:['High Priority','أولوية عالية'],
 week:['Due This Week','هذا الأسبوع'],
 late:['Overdue','متأخر'],
 unassigned:['Unassigned','غير مسندة'],
 cycle:['With recorded cycle time','مع مدة إنجاز مسجلة'],
 noCategory:['Uncategorized','بلا فئة'],noPriority:['No priority','بلا أولوية'],
 Work:['Work','العمل'],
 Personal:['Personal','شخصي'],
 Meeting:['Meeting','اجتماع'],
 Other:['Other','أخرى'],
 CRM:['CRM','إدارة علاقات العملاء'],
 priority:['Priority','الأولوية'],
 category:['Category','الفئة'],
 status:['Status','الحالة'],
 due_date:['Due date','الاستحقاق'],
 start_date:['Start date','البداية'],
 title:['Task','المهمة'],
 people:['Assignees','المكلفون'],
 related:['Related employee','الموظف المرتبط'],
 progress:['Progress','التقدم'],
 month:['Month','شهر'],
 weekCal:['Week','أسبوع'],
 dayCal:['Day','يوم'],
 all:['All tasks','كل المهام'],
 'Pending Approval':['Pending Approval','بانتظار الموافقة'],
 Approved:['Approved','موافق عليها'],
 Rejected:['Rejected','مرفوضة'],
 pending:['Pending','قيد الانتظار'],Critical:['Critical','حرجة'],Canceled:['Canceled','ملغاة'],Cancelled:['Cancelled','ملغاة'],
 General:['General','عام'],critical:['Critical','حرجة'],canceled:['Canceled','ملغاة'],cancelled:['Cancelled','ملغاة'],
 pending_approval:['Pending Approval','بانتظار الموافقة'],approved:['Approved','معتمدة'],rejected:['Rejected','مرفوضة'],
 'Task assigned':['Task assigned','تم إسناد مهمة إليك'],'Task deadline reminder':['Task deadline reminder','تذكير بموعد استحقاق المهمة'],
 PLANNING:['Planning','قيد التخطيط'],ACTIVE:['Active','نشط'],ON_HOLD:['On hold','معلّق'],COMPLETED:['Completed','مكتمل'],CANCELLED:['Cancelled','ملغى']
};
const L=k=>Object.hasOwn(labels,k)?tr(...labels[k]):k;
function columnLabel(c){
 // Reordering a built-in lane used to save its translated default as a custom title.
 const builtIn=c.id===c.status&&Object.hasOwn(labels,c.id);
 return !c.label||(builtIn&&labels[c.id].includes(c.label))?L(c.id):c.label;
}
const person=id=>S.people.find(p=>p.id===id);
const name=id=>person(id)?.name||tr('Unavailable employee','موظف غير متاح');
const face=id=>`<span role="img" aria-label="${esc(name(id))}" title="${esc(name(id))}" class="avatar">${esc(name(id).trim().split(/\s+/).slice(0,2).map(part=>part[0]).join(''))}</span>`;
const avatars=t=>t.people.length?`<span class="avatars">${t.people.map(face).join('')}</span>`:`<span class="badge">${L('unassigned')}</span>`;
const task=id=>S?.tasks.find(t=>t.id===id);
const projectName=id=>S.projects.find(p=>p.id===id)?.name||L('all');
const dateObj=s=>new Date(s+'T12:00:00Z');
function add(s,n){let d=dateObj(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const fmt=(s,options={month:'short',day:'numeric'})=>s?dateObj(s).toLocaleDateString(ar?'ar-EG':'en-US',{timeZone:'Asia/Riyadh',...options}):'—';
const dayOf=s=>dateObj(s).getUTCDay();
const dueWarning=()=>tr('Check due date','تحقق من تاريخ الاستحقاق');
const dueText=t=>t.invalidDue?dueWarning():fmt(t.due_date);
const done=t=>t.status==='completed',late=t=>!!t.due_date&&!done(t)&&t.due_date<S.today;
const percent=t=>done(t)?100:t.checklist?.length?Math.round(100*t.checklist.filter(x=>x.done).length/t.checklist.length):t.progress;
const meter=p=>`<div class="meter" role="progressbar" aria-label="${L('progress')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div>`;
const localDate=time=>time&&Number.isFinite(Date.parse(time))?new Date(time).toLocaleDateString('sv-SE',{timeZone:'Asia/Riyadh'}):'';
function cycleMs(t){
 const ms=Date.parse(t.completed_at)-Date.parse(t.started_at);
 return done(t)&&Number.isFinite(ms)&&ms>=0?ms:null
}
const predicates={
 mine:t=>t.people.includes(S.me),important:t=>['high','urgent'].includes(t.priority),
 week:t=>t.due_date&&t.due_date>=add(S.today,-dayOf(S.today))&&t.due_date<=add(S.today,6-dayOf(S.today)),
 late,unassigned:t=>!t.people.length,completed:done,cycle:t=>cycleMs(t)!==null,
 person:(t,v)=>t.people.includes(v),status:(t,v)=>t.status===v,
 priority:(t,v)=>t.priority===v,category:(t,v)=>t.category===v,
 noCategory:t=>!t.category,noPriority:t=>!t.priority,
 from:(t,v)=>t.due_date&&t.due_date>=v,to:(t,v)=>t.due_date&&t.due_date<=v,
 finished:(t,v)=>done(t)&&localDate(t.completed_at).slice(0,7)===v
};
const matches=(t,k,criteria=filters)=>Object.hasOwn(predicates,k)&&predicates[k](t,criteria[k]);
function visible(criteria=filters){
 const ids=listId?new Set(bridge.tools().lists.find(l=>l.id===listId)?.ids):null;
 return S.tasks.filter(t=>(!ids||ids.has(t.id))&&(!project||t.project_id===project)&&(!q||[t.title,t.description,t.category,L(t.category),t.id,...t.people.map(name)].join(' ').toLowerCase().includes(q.toLowerCase()))&&Object.keys(criteria).every(k=>!criteria[k]||matches(t,k,criteria)))}
function message(s){(modal.open?modal:surface).append(toast);toast.textContent=s;toast.hidden=false;clearTimeout(notice);notice=setTimeout(()=>toast.hidden=true,4000)}
let webCall;
async function call(op,data={}){
 webCall??=webAdapter(window,signal,bridge);
 if(signal.aborted || (bridge&&!bridge.live()))throw Error("401");
 const result=await webCall(op,data);
 if(signal.aborted || (bridge&&!bridge.live()))throw Error("401");
 return result
}
const api=data=>call('v2',data);
const updates=typeof BroadcastChannel==='function'?new BroadcastChannel('hrsys-task-v2-web'):null;
let revision=0,waiting=false,syncing=false,resolveRecovery=null;
const busy=()=>bridge?.busy()||modal.open||loading||dragged||selected.size||root.activeElement?.id==='search';
async function sync(){
 if(!S||!waiting||busy()||syncing)return;
 waiting=false;syncing=true;
 try{await refresh(true)}catch(e){failure(e)}
 finally{syncing=false;if(waiting&&!busy())void sync()}
}
function requestSync(){waiting=true;void sync()}
updates?.addEventListener('message',requestSync);
listen(window,'online',requestSync);
modal.addEventListener('close',()=>{
 if(!modal.open&&focusId){
   const source=focusId;
   focusId=null;
   if(!source.isConnected&&!app.inert)restoreControl(source);
 }
 void sync()
});
root.addEventListener('focusout',()=>queueMicrotask(sync));
root.addEventListener('change',()=>queueMicrotask(sync));
root.addEventListener('dragend',()=>queueMicrotask(sync));
async function refresh(background=false){
 const own=++revision,limit=100;
 const data=await api({op:'read',limit});
 while(data.next){
  // Stop a superseded read before fetching another page. Never publish a partial result.
  if(own!==revision)return;
  if(background&&busy()){waiting=true;return}
  const batch=await api({op:'read',limit,cursor:data.next});
  if(batch.me!==data.me)throw Error('401');
  if(batch.next&&batch.next<=data.next)throw Error('cursor');
  data.tasks.push(...batch.tasks);data.next=batch.next
 }
 if(own!==revision)return;
 if(background&&busy()){waiting=true;return}
 // A task can move between pages during a multi-page read.
 data.tasks=[...new Map(data.tasks.map(t=>[t.id,t])).values()].map(t=>
  t.due_date&&!validTaskDay(t.due_date)?{...t,invalidDue:t.due_date,due_date:null}:t);
 data.tasks.sort((a,b)=>(a.position??Infinity)-(b.position??Infinity)||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
 S=data;if(!S.pipeline&&view==='board')view='list';prefs=S.prefs;light=!!prefs.light;
 if(!bridge)ar=!!prefs.ar;
 project??='';date??=S.today;
 render()
}
function failure(e){
 if(signal.aborted)return;
 const s=e.message==='saved'?tr('Saved. Tasks could not reload. Retry to refresh without saving again.','تم الحفظ وتعذر تحميل المهام. أعد المحاولة للتحديث دون تكرار الحفظ.'):
  e.message==='403'?tr('Permission denied','لا يوجد إذن'):e.message==='409'?tr('Task changed. Review the latest version.','تغيرت المهمة. راجع آخر نسخة'):['400','422'].includes(e.message)?tr('Check the entered fields or file size.','تحقق من الحقول وحجم الملف'):tr('Connection or session unavailable. Sign in again or retry.','الاتصال أو الجلسة غير متاح. أعد المحاولة');
 if(!S||['401','403','412'].includes(e.message)){revision++;waiting=false;reportReturn=null;S=null;ctx=null;dirty=false;dragged=null;focusId=null;surface.append(toast);toast.hidden=true;selected.clear();pending=null;back=null;prefs={};modal.close();modal.replaceChildren();app.innerHTML=`<div class="panel">${s} <a href="/?view=tasks&workspace=1">HR.sys V1</a> ${btn('retry',tr('Retry','إعادة المحاولة'),'refresh-cw')}</div>`}
 else message(s);
 if(!S)resolveRecovery?.(false)
}
async function boot(){try{await call('me');await refresh()}catch(e){failure(e)}}
async function savePrefs(){revision++;await api({op:'prefs',prefs});updates?.postMessage('changed');render()}
const targets=items=>items.map(t=>({id:t.id,version:t.updated_at}));
const accessFailure=e=>['401','403','412'].includes(e.message);
function chooseRecovery(){
 // The save may already have committed. Only the exact request may be retried.
 const text=tr('The connection was interrupted. The change may already be saved. Retry the same save safely, or refresh to check without sending it again.',
   'انقطع الاتصال وقد يكون التغيير محفوظًا. أعد محاولة الحفظ نفسها بأمان أو حدّث المهام للتحقق دون إعادة الإرسال.');
 popup(tr('Save not confirmed','لم يتم تأكيد الحفظ'),`<p role="alert">${text}</p><div class="bar">
   ${btn('checkSave',tr('Refresh tasks','تحديث المهام'),'refresh-cw')}
   ${btn('retrySave',tr('Retry same save','إعادة محاولة الحفظ'),'rotate-ccw','primary')}</div>`);
 surface.removeAttribute('aria-busy');
 modal.querySelector('[data-do=checkSave]').focus();
 return new Promise(resolve=>{
   resolveRecovery=retry=>{
     resolveRecovery=null;
     surface.setAttribute('aria-busy','true');
     resolve(retry);
   };
 });
}
async function reloadAfterWrite(saved){
 if(modal.contains(toast))surface.append(toast);
 pending=null;back=null;dirty=false;selected.clear();modal.close();modal.replaceChildren();
 if(saved)updates?.postMessage('changed');
 try{await refresh();return !!S}
 catch(e){
   // Never turn a failed read into another write. Retry from the read-only boot screen.
   S=null;
   failure(saved&&!accessFailure(e)?Error('saved'):e);
   return false
 }
}
async function mutate(body){
 if(loading||!S)return;
 loading=true;revision++;app.inert=true;surface.setAttribute('aria-busy','true');
 const forms=[...modal.querySelectorAll('form')];
 for(const form of forms)form.inert=true;
 try{
  let request;
  if(body.op==='confirm'){
   const review=body.review;
   review.token??=(await api({op:'prepare',body:review.body})).ticket;
   request={op:'confirm',ticket:review.token,key:review.key}
  }else request={...body,key:crypto.randomUUID()};
  let retried=false;
  while(S&&!signal.aborted){
   let result;
   try{result=await api(request)}
   catch(e){
     if(!S||signal.aborted)return;
     if(accessFailure(e))throw e;
     const interrupted=['408','429'].includes(e.message)||/^5\d\d$/.test(e.message)||e instanceof TypeError;
     if(!interrupted){
       // Keep validation errors on the original form and version. Conflicts need a fresh read.
       if(e.message==='409'||retried){
         if(!await reloadAfterWrite(false))return;
       }else if(!modal.open)render();
       throw e
     }
     const retry=await chooseRecovery();
     if(!S||signal.aborted)return;
     if(!retry){
       if(await reloadAfterWrite(false))message(tr('Tasks refreshed. Check your change before submitting again.','تم تحديث المهام. تحقّق من التغيير قبل إرساله مرة أخرى.'));
       return
     }
     retried=true;
     continue
   }
   if(!S||signal.aborted||!await reloadAfterWrite(true))return;
   if(retried)message(tr('Save confirmed','تم تأكيد الحفظ'));
   return result
  }
 }catch(e){failure(e)}
 finally{
  for(const form of forms)form.inert=false;
  loading=false;app.inert=false;surface.removeAttribute('aria-busy');void sync()
 }
}
function boardSelect(nav=false){
 return `<label class="select ${nav?'current':''}"><select aria-label="${tr('Board','اللوحة')}" data-change="board">${[{id:'',name:L('all')},...S.projects].map(p=>opt(p.id,(nav?tr('Current Board: ','اللوحة الحالية: '):'')+p.name,project)).join('')}</select>${icon('chevron-down')}</label>`
}
const taskToolsButton=()=>sharedButton('tools',tr('Task tools','أدوات المهام'),'folders','','solo');
function standaloneHeader(){
 let unread=S.inbox.filter(n=>!n.read).length;
 return `<header><b class="brand">HR.sys</b><strong class="org">${window.hrRuntimeMode==='staging'?'STAGING':'MUQAM EVENT'}</strong>${boardSelect(true)}
 <nav>${['dashboard','projects','board','day','reports','settings'].map(k=>btn('nav',L(k),'','plain '+((k===view||k==='board'&&['list','calendar'].includes(view))?'active':''),k)).join('')}</nav>
 <div class="profile">${taskToolsButton()}<button data-do="inbox" aria-label="${tr('Notifications','الإشعارات')}">${icon('bell')}${unread?`<sup>${unread}</sup>`:''}</button><button data-do="profile" aria-label="${tr('Profile','الحساب')}">${face(S.me)}${icon('chevron-down')}</button></div></header>`;
}
const taskViews=['board','list','calendar','day','projects','reports'];
function viewPicker(){
 const views=taskViews.filter(k=>k!=='board'||S.pipeline);
 return `<label class="select task-view"><select data-change="view" aria-label="${tr('Task view','عرض المهام')}">
 ${views.map(k=>opt(k,k==='board'?tr('Board','اللوحة'):L(k),view)).join('')}</select>${icon('chevron-down')}</label>`;
}
function toolbar(){
 return `${bridge?'':standaloneHeader()}
 <div class="tools${bridge?' embedded-tools':''}"><label class="search">${icon('search')}<input id="search" aria-label="${tr('Search tasks','بحث في المهام')}" type="search" placeholder="${tr('Search tasks...','بحث في المهام...')}" value="${esc(q)}"></label>
 ${boardSelect()}${bridge?viewPicker():`<div class="layout">${[['list','list'],['board','table-2'],['calendar','calendar-days']].map(([k,i])=>btn('nav',L(k),i,'solo '+(view===k?'on':''),k)).join('')}</div>`}
 ${btn('filters',tr('Filters','تصفية')+(Object.values(filters).some(Boolean)?' •':''),'filter','filter')}
 ${btn('overview',tr('Overview','نظرة عامة'),'chart-no-axes-column','solo collapse')}
 ${bridge&&view==='board'?btn('insights',tr('Board overview','نظرة عامة على اللوحة'),'chart-no-axes-column','solo insights-toggle','',`aria-controls="boardInsights" aria-expanded="${insightsOpen}"`):''}
 ${listId?btn("listScope",bridge.tools().lists.find(l=>l.id===listId)?.name||L("all"),"x","list-filter"):""}${bridge?taskToolsButton():''}<span class="grow"></span>${view==='board'?btn('column',tr('Add Column','إضافة عمود'),'','outline'):''}
 ${btn('new',tr('Add Task','إضافة مهمة'),'plus','primary')}${btn('settings',tr('Board Settings','إعدادات اللوحة'),'settings','solo')}</div>`
}
function card(t,index){
 const people=bridge?.people(t.id);
 let ck=t.checklist||[], progress=percent(t);
 const summary=[t.title,L(t.priority),late(t)?L('late'):'',t.due_date||t.invalidDue?dueText(t):'',
   people?.assigned||t.people.map(name).join(', ')||L('unassigned'),
   t.comments.length?tr('Comments','التعليقات')+' '+t.comments.length:'',
   t.files.length?tr('Attachments','المرفقات')+' '+t.files.length:''].filter(Boolean).join(' · ');
 return `<article tabindex="${view==='board'&&index>0?'-1':'0'}" role="button" aria-label="${esc(summary)}" ${view==='board'?'aria-describedby="boardKeys"':''} data-do="details" data-id="${t.id}" draggable="${!!t.operate}" class="card">
 <h3><bdi>${esc(t.title)}</bdi>${['high','urgent'].includes(t.priority)&&!done(t)?`<span title="${L(t.priority)}" class="${esc(t.priority)}">${icon('flag')}</span>`:''}</h3>
 ${t.description?`<p><bdi>${esc(t.description)}</bdi></p>`:''}
 ${t.cover?`<img draggable="false" class="cover ${t.cover}" alt="${esc(t.title)}" src="/${t.cover==='stage'?'stage':'booth'}.png">`:''}
 ${t.category&&t.category!=='Work'?`<small class="badge">${esc(L(t.category))}</small>`:''}
 ${ck.length?`<p>${icon('square-check')} ${ck.filter(x=>x.done).length}/${ck.length} ${tr('completed','مكتمل')}</p>`:progress!=null&&!done(t)?meter(progress):''}
 ${t.badge?`<span class="badge ${t.badge.startsWith('Ready')?'green':''}">${esc(ar?(t.badge.startsWith('Ready')?'جاهز للموافقة':'بانتظار ملاحظات العميل'):t.badge)}</span>`:''}
 ${people?`<small class="card-people">${tr('Created by','أنشأها')} <bdi>${esc(people.creator)}</bdi><br>${tr('Assigned to','المكلفون')} <bdi>${esc(people.assigned)}</bdi></small>`:''}
 <footer>${avatars(t)}<span class="grow"></span>${t.comments.length?'<span class="task-count">'+icon('message-circle')+' '+t.comments.length+'</span>':''} ${t.files.length?'<span class="task-count">'+icon('paperclip')+' '+t.files.length+'</span>':''} ${t.invalidDue?`<span class="badge red">${dueWarning()}</span>`:t.due_date?`<time class="badge ${late(t)?'red':''}">${fmt(t.due_date)}</time>`:''}</footer></article>`
}
function columns(){
 const known=[...new Set([...statuses,...S.tasks.map(t=>t.status)])];
 let cols=(prefs.columns||[]).filter(c=>known.includes(c.status)&&(/^[a-f0-9-]{36}$/.test(c.id)||c.id===c.status));
 return [...cols,...known.filter(k=>!cols.some(c=>c.id===k)).map(k=>({id:k,status:k}))];
}
const lane=t=>columns().find(c=>c.id===prefs.lanes?.[t.id]&&c.status===t.status)?.id||t.status;
const laneItems=(rows,id)=>rows.filter(t=>lane(t)===id).sort((a,b)=>(prefs.order?.[a.id]??a.position)-(prefs.order?.[b.id]??b.position));
function board(rows){
 const lanes=columns();
 return `<span hidden id="boardKeys">${tr('Use arrow keys to browse tasks and columns. Press Enter or Space to open a task.','استخدم الأسهم للتنقل بين المهام والأعمدة. اضغط مفتاح الإدخال أو المسافة لفتح المهمة.')}</span><div aria-describedby="boardKeys" id="kanban" tabindex="0" role="region" aria-label="${tr('Task columns','أعمدة المهام')}">${lanes.map((c,i)=>{
 const list=laneItems(rows,c.id);
 return `<section class="column" aria-labelledby="lane-${i}" data-lane="${esc(c.id)}"><div class="lane"><h2 id="lane-${i}" tabindex="-1">${esc(columnLabel(c))}</h2><b>${list.length}</b>
 <span class="lane-steps">
 ${btn('previousLane',tr('Previous column','العمود السابق'),ar?'chevron-right':'chevron-left','solo','',i?'':'disabled')}
 ${btn('nextLane',tr('Next column','العمود التالي'),ar?'chevron-left':'chevron-right','solo','',i+1<lanes.length?'':'disabled')}
 </span>${btn('column',tr('Column options','خيارات العمود'),'ellipsis','solo plain',c.id)}</div>
 <div class="stack">${list.map(card).join('')}</div>${statuses.includes(c.status)?btn('new',tr('Add Task','إضافة مهمة'),'plus','dash',c.id):''}</section>`
 }).join('')}</div>`
}
function metrics(rows){
 const finished=rows.filter(done),cycles=finished.map(cycleMs).filter(ms=>ms!==null);
 const minutes=cycles.length?cycles.reduce((n,ms)=>n+ms,0)/cycles.length/60000:null;
 const cycle=minutes===null?'—':minutes>=1440?(minutes/1440).toFixed(1)+tr(' days',' أيام'):
   minutes>=60?(minutes/60).toFixed(1)+tr(' hr',' س'):
   (minutes>0&&minutes<1?'<1':Math.round(minutes))+tr(' min',' د');
 return {count:rows.length,finished:finished.length,rate:rows.length?Math.round(finished.length/rows.length*100):0,late:rows.filter(late).length,
 samples:cycles.length,cycle}
}
function overview(rows){
 let m=metrics(rows);
 return `<div class="panel stats"><h2>${tr('Board Overview','نظرة عامة')}</h2>
 ${[['reset',tr('Total tasks','إجمالي المهام'),m.count],['completed',tr('Completion rate','نسبة الإنجاز'),m.rate+'%'],['cycle',tr('Average cycle time','متوسط مدة الإنجاز'),m.cycle],['late',tr('Overdue tasks','المهام المتأخرة'),m.late]].map(([k,s,n])=>`<button data-do="metric" data-id="${k}">${s}<b>${n}</b></button>${k==='completed'?meter(m.rate):''}`).join('')}</div>`
}
function ago(time){if(!Number.isFinite(Date.parse(time)))return '—';let n=(Date.now()-Date.parse(time))/60000;return new Intl.RelativeTimeFormat(ar?'ar':'en',{style:'short'}).format(-Math.max(0,Math.floor(n<60?n:n<1440?n/60:n/1440)),n<60?'minute':n<1440?'hour':'day')}
const verbs=()=>({
 TASK_CREATED:tr('created','أنشأ'),TASK_ASSIGNED:tr('assigned','أسند'),TASK_STATUS_CHANGED:tr('updated','حدّث'),
 TASK_COMPLETED:tr('completed','أكمل'),STAGE_CHANGED:tr('changed the stage of','غيّر مرحلة'),PRIORITY_CHANGED:tr('changed priority for','غيّر أولوية'),
 COMMENT_EDITED:tr('edited a comment on','عدّل تعليقًا على'),COMMENT_DELETED:tr('deleted a comment on','حذف تعليقًا من'),
 ATTACHMENT_ARCHIVED:tr('archived a file on','أرشف ملفًا من'),comment:tr('commented on','علّق على'),file:tr('added a file to','أضاف ملفًا إلى')
});
function activity(rows,all=false){
 const entries=rows.flatMap(t=>[...t.events.filter(e=>!['COMMENT_ADDED','ATTACHMENT_ADDED'].includes(e.event)),...t.comments.map(c=>({...c,event:'comment'})),...t.files.map(f=>({...f,event:'file'}))].map(e=>({...e,t}))).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
 return `<div class="panel feed"><h2>${tr('Team Activity','نشاط الفريق')}</h2>${entries.slice(0,all?entries.length:3).map(e=>`<button data-do="details" data-id="${e.t.id}">${face(e.by)}<span><b>${esc(name(e.by))}</b> ${esc(e.to==='completed'?tr('completed','أكمل'):verbs()[e.event]||tr(e.event,'حدّث'))} “${esc(e.t.title)}” ${Array.isArray(e.people)?esc(e.people.map(name).join(', ')):''}<time>${ago(e.time)}</time></span></button>`).join('')||'—'}</div>`
}
function quick(all=false){return `<div class="panel quick"><h2>${tr('Quick Filters','تصفية سريعة')}</h2>${(all?['mine','important','week','late','unassigned']:['mine','important','week']).map(k=>`<button type="button" role="switch" aria-checked="${!!filters[k]}" data-do="toggle" data-id="${k}">${L(k)}<i></i></button>`).join('')}</div>`}
// Arrow keys only move focus. Opening a card is always a separate action.
function focusBoard(target){
 if(!target)return;
 target.focus({preventScroll:true});
 const column=target.closest('.column'),board=$('#kanban');
 const bounds=board.getBoundingClientRect(),box=column.getBoundingClientRect();
 const dx=box.left<bounds.left?box.left-bounds.left:box.right>bounds.right?box.right-bounds.right:0;
 if(dx)board.scrollBy({left:dx,behavior:'instant'});
 const scroll=column.scrollHeight>column.clientHeight+1?column:board;
 const rect=target.getBoundingClientRect(),area=scroll.getBoundingClientRect();
 const heading=column.querySelector('.lane');
 const inset=parseFloat(getComputedStyle(scroll).paddingTop)||0;
 const top=area.top+inset+(getComputedStyle(heading).position==='sticky'?heading.offsetHeight:0)+4;
 const bottom=area.top+scroll.clientHeight-4;
 if(target.matches('.lane h2'))scroll.scrollTop=0;
 else if(rect.top<top||rect.height>bottom-top)scroll.scrollTop+=rect.top-top;
 else if(rect.bottom>bottom)scroll.scrollTop+=rect.bottom-bottom;
}
function boardKeys(e){
 const el=e.target;
 if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing)return;
 if(el.matches('.card')&&['Enter',' '].includes(e.key)){
   e.preventDefault();if(!e.repeat)el.click();return
 }
 if(!el.closest('#kanban')||!el.matches('#kanban,.card,.lane h2')||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
 e.preventDefault();
 let column=el.closest('.column')||$('#kanban .column');
 const cards=[...column.querySelectorAll('.card')];
 let index=cards.indexOf(el);
 if(el.id==='kanban')index=0;
 else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   const next=(e.key==='ArrowRight')!==ar;
   column=next?column.nextElementSibling:column.previousElementSibling;
   if(!column)return;
 }else if(e.key==='Home')index=0;
 else if(e.key==='End')index=cards.length-1;
 else index+=e.key==='ArrowDown'?1:-1;
 const dest=column.querySelectorAll('.card');
 focusBoard(dest[Math.max(0,Math.min(index,dest.length-1))]||column.querySelector('.lane h2'))
}
function restoreControl(el){
 if(!el||modal.open||app.inert||!S)return;
 if(el.matches('article.card')&&view==='board'){
   const target=$$('#kanban .card').find(c=>c.dataset.id===el.dataset.id);
   if(target)focusBoard(target);
   else $('#kanban')?.focus({preventScroll:true});
   return
 }
 const key=el.dataset.change?'change':'do';
 if(!el.dataset[key])return;
 const target=$$('[data-'+key+']').find(other=>other.dataset[key]===el.dataset[key]&&other.dataset.id===el.dataset.id&&
   other.tagName===el.tagName&&other.className===el.className&&other.getClientRects().length);
 target?.focus({preventScroll:true})
}
function render(){
 const previous=app.contains(root.activeElement)?root.activeElement:null;
 if(!S.pipeline&&view==='board')view='list';
 let old=$('#kanban'),offset=[old?.scrollLeft||0,old?.scrollTop||0],scroll=$('.scroll')?.scrollTop||0;
 const laneScroll=new Map($$('.column').map(c=>[c.dataset.lane,c.scrollTop]));
 const overviewScroll=$('#boardInsights')?.scrollTop;
 locale.dir=ar?'rtl':'ltr';locale.lang=ar?'ar':'en';surface.classList.toggle('light',light);
 const rows=visible();
 app.innerHTML=toolbar()+filterBar(rows)+`<main>${view==='board'?board(rows)+`<aside id="boardInsights">${overview(rows)}${activity(rows)}${quick()}</aside>`:`<div class="scroll">${({list,calendar,day,projects,reports})[view](rows)}</div>`}</main>`;
 app.querySelector('main').className=view;
 app.querySelector('main').classList.toggle('insights-open',view==='board'&&insightsOpen);
 if(overviewScroll&&view==='board')$('#boardInsights').scrollTop=overviewScroll;
 if($('#kanban'))$('#kanban').scrollTo(...offset);if($('.scroll'))$('.scroll').scrollTop=scroll;
 for(const c of $$('.column'))if(laneScroll.get(c.dataset.lane))c.scrollTop=laneScroll.get(c.dataset.lane);
 if(!S.create)app.querySelectorAll('[data-do="new"]').forEach(e=>e.remove());
 if(!S.pipeline)app.querySelectorAll('[data-id="board"][data-do="nav"]').forEach(e=>e.remove());
 if(!S.complete)app.querySelectorAll('[data-lane="completed"] [data-do="new"]').forEach(e=>e.remove());
 if(previous)restoreControl(previous);
 icons();
}

const field=(label,inside)=>`<label>${esc(label)}${inside}</label>`;
const input=(k,v='',type='text',extra='')=>`<input type="${type}" name="${k}" value="${esc(v)}" ${extra}>`;
const select=(k,opts,v,extra='')=>`<select name="${k}" ${extra}>${opts.map(x=>Array.isArray(x)?opt(...x,v):opt(x,L(x),v)).join('')}</select>`;
const empty=()=>`<div class="panel">${tr('No matching tasks','لا توجد مهام مطابقة')} ${btn('reset',tr('Clear filters','مسح التصفية'))}</div>`;
const fields=['title','category','priority','status','people','related','start_date','due_date','progress'];
function list(rows){
 const shown=fields.filter(k=>!prefs.hidden?.includes(k));
 if(!shown.includes(sort)){sort='title';asc=1}
 const ordered=rows.slice().sort((a,b)=>String(a[sort]??'').localeCompare(String(b[sort]??'')) * asc);
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/12)-1));
 const current=ordered.slice(page*12,page*12+12);
 const cell=(t,k)=>({due_date:t.invalidDue?dueWarning():undefined,title:`<button data-do="details" data-id="${t.id}" class="plain">${esc(t.title)}</button><small>${t.id.slice(0,8)}</small>`,people:avatars(t),related:t.related?esc(name(t.related)):'—',progress:t.native_task&&t.operate&&!done(t)&&!t.checklist?.length?input('progress',t.progress??'','number',`aria-label="${L(k)}" min="0" max="100" data-change="progress" data-id="${t.id}"`):percent(t)!=null?percent(t)+'%':'—',status:t.operate&&statuses.includes(t.status)?select('status',statuses,t.status,`aria-label="${L(k)}" data-change="status" data-id="${t.id}"`):esc(L(t.status))})[k]??esc(L(t[k])||'—');
 return `${reportReturn?btn('backReports',tr('Back to Reports','العودة إلى التقارير'),ar?'arrow-right':'arrow-left','report-back'):''}<div class="bar"><h2>${L('list')} · ${rows.length}</h2>${btn('columns',tr('Columns','الأعمدة'),'columns-3')}${btn('assignMany',tr('Assign selected','إسناد المحدد')+' ('+selected.size+')','users','','',selected.size?'':'disabled')}${btn('moveMany',tr('Move','نقل'),'move-right','','',selected.size?'':'disabled')}<span class="grow"></span><span class="pager">${btn('prev',tr('Previous','السابق'),'chevron-left','solo','',page?'':'disabled')} ${page+1} / ${Math.max(1,Math.ceil(rows.length/12))} ${btn('next',tr('Next','التالي'),'chevron-right','solo','',(page+1)*12>=rows.length?'disabled':'')}</span></div>
 ${rows.length?`<div class="table"><table><thead><tr><th><input aria-label="${tr('Select page','تحديد الصفحة')}" type="checkbox" data-change="all" ${current.every(t=>selected.has(t.id)||!t.manage)?'checked':''}><span class="phone-sort">
 <select data-change="sort" aria-label="${tr('Sort by','ترتيب حسب')}">${shown.map(k=>opt(k,L(k),sort)).join('')}</select>
 ${btn('sort',asc===1?tr('Sort descending','ترتيب تنازلي'):tr('Sort ascending','ترتيب تصاعدي'),asc===1?'arrow-up':'arrow-down','solo',sort)}
 </span></th>${shown.map(k=>`<th>${btn('sort',L(k),sort===k?(asc?'arrow-up':'arrow-down'):'','plain',k)}</th>`).join('')}<th></th></tr></thead><tbody>${current.map(t=>`<tr><td><input aria-label="${esc(t.title)}" type="checkbox" data-change="pick" data-id="${t.id}" ${selected.has(t.id)?'checked':''} ${t.manage?'':'disabled'}></td>${shown.map(k=>`<td data-field="${k}" data-label="${esc(L(k))}">${cell(t,k)}</td>`).join('')}<td>${btn('details',tr('Actions','خيارات'),'ellipsis','solo',t.id)}</td></tr>`).join('')}</tbody></table></div>`:empty()}`
}
function calendar(rows){
 let first=period==='month'?date.slice(0,8)+'01':date,begin=period==='dayCal'?date:add(first,-dayOf(first));
 return `<div class="bar">${btn('prev',tr('Previous','السابق'),'chevron-left','solo')}${btn('today',tr('Today','اليوم'))}${btn('next',tr('Next','التالي'),'chevron-right','solo')}<h2>${fmt(date,{month:'long',year:'numeric'})}</h2><span class="grow"></span>${['month','weekCal','dayCal'].map(k=>btn('period',L(k),'',k===period?'on':'',k)).join('')}</div><div class="cal ${period}">${Array.from({length:period==='month'?42:period==='weekCal'?7:1},(_,i)=>{
 let d=add(begin,i);
 const names=rows.filter(t=>t.due_date===d||t.start_date===d)
   .map(t=>`<button type="button" class="calendar-task" data-do="details" data-id="${esc(t.id)}"><bdi>${esc(t.title)}</bdi></button>`).join('');
 return `<section class="${d===S.today?'today':''}"><strong>${fmt(d,{weekday:'short',day:'numeric',month:'short'})}</strong>${names}</section>`
 }).join('')}</div>`
}
function day(rows){
 let left=rows.filter(t=>t.people.includes(S.me)&&!done(t));
 return `<h2>${L('day')} · ${fmt(S.today)}</h2><div class="grid">${[[L('late'),late],[tr('Today','اليوم'),t=>[t.start_date,t.due_date].includes(S.today)],[L('important'),t=>matches(t,'important')],[tr('Upcoming','القادمة'),t=>t.due_date>S.today||t.start_date>S.today],[tr('Other assignments','مهام أخرى'),()=>true]].map(([title,test])=>{
 const chunk=left.filter(test);left=left.filter(t=>!test(t));
 return `<section class="panel"><h2>${title} · ${chunk.length}</h2>${chunk.map(card).join('')||'—'}</section>`
 }).join('')}</div>`
}
function projects(rows){
 return `<h2>${L('projects')}</h2><div class="grid">${S.projects.map(p=>{
 const m=metrics(rows.filter(t=>t.project_id===p.id));
 return `<section class="panel"><h2>${esc(p.name)}</h2><p>${esc(p.description)}</p><p>${esc(bridge?.projectStatus(p.status)??L(p.status))} · ${m.finished} / ${m.count}</p>${meter(m.rate)}${btn('openProject',tr('Open board','فتح اللوحة'),'table-2','outline',p.id)}</section>`
 }).join('')||empty()}</div>`
}
function reports(rows){
 const m=metrics(rows),people=new Map(),projects=new Map(),months=new Map(),categories=new Map(),levels=new Map();
 const addTo=(map,key,t)=>{
   if(!map.has(key))map.set(key,[]);
   map.get(key).push(t)
 };
 let undated=0;
 for(const t of rows){
   for(const id of new Set(t.people))if(!filters.person||filters.person===id)addTo(people,id,t);
   if(t.project_id)addTo(projects,t.project_id,t);
   addTo(categories,t.category||'',t);
   addTo(levels,t.priority||'',t);
   if(done(t)){
     const month=localDate(t.completed_at).slice(0,7);
     if(month)addTo(months,month,t);else undated++
   }
 }
 const percentOf=(n,total)=>total?Math.round(100*n/total)+'%':'—';
 const action=(kind,id='')=>`type="button" data-do="reportTasks" data-kind="${kind}" data-id="${esc(id)}"`;
 const segment=(tone,n,base)=>`<i class="report-${tone}" style="width:${100*n/base}%"></i>`;
 const kpi=(kind,label,value,detail,tone)=>`<button ${action(kind)} class="report-kpi report-${tone}">
   <span>${label}</span><strong>${esc(value)}</strong><small>${detail}</small></button>`;
 const bar=(kind,id,label,value,graphic)=>`<button ${action(kind,id)} class="report-row">
   <span><bdi>${esc(label)}</bdi><b>${esc(value)}</b></span><span class="report-track" aria-hidden="true">${graphic}</span></button>`;
 const panel=(title,body,note='')=>`<section class="panel"><h3>${title}</h3>${note?`<p>${note}</p>`:''}
   <div class="report-bars">${body||`<p>${tr('No matching data','لا توجد بيانات مطابقة')}</p>`}</div></section>`;
 const workload=[...people].map(([id,tasks])=>{
   const finished=tasks.filter(done).length;
   return {id,finished,open:tasks.length-finished,overdue:tasks.filter(late).length,total:tasks.length}
 }).sort((a,b)=>b.open-a.open||b.overdue-a.overdue||b.total-a.total);
 const maximum=workload.reduce((n,p)=>Math.max(n,p.total),1);
 const monthlyPeak=[...months.values()].reduce((n,tasks)=>Math.max(n,tasks.length),1);
 const openLabel=tr('Open','مفتوحة'),overdueLabel=tr('Overdue','متأخرة');
 const employeeBars=workload.map(({id,finished,open,overdue})=>bar('person',id,name(id),
   `${openLabel} ${open} · ${overdueLabel} ${overdue} · ${L('completed')} ${finished}`,
   segment('red',overdue,maximum)+segment('blue',open-overdue,maximum)+segment('green',finished,maximum))).join('');
 const monthBars=[...months.keys()].sort().reverse().map(month=>{
   const n=months.get(month).length;
   return bar('finished',month,fmt(month+'-01',{month:'short',year:'numeric'}),n,segment('green',n,monthlyPeak))
 }).join('');
 const projectBars=S.projects.filter(p=>projects.has(p.id)).map(p=>{
   const tasks=projects.get(p.id),n=tasks.filter(done).length;
   return bar('project',p.id,p.name,`${n} / ${tasks.length} · ${percentOf(n,tasks.length)}`,segment('aqua',n,tasks.length))
 }).join('');
 const distribution=(map,kind,missing,tone)=>[...map].sort((a,b)=>b[1].length-a[1].length).map(([id,tasks])=>
   bar(id?kind:missing,id,L(id||missing),`${tasks.length} · ${percentOf(tasks.length,m.count)}`,segment(tone,tasks.length,m.count))).join('');
 const unassigned=rows.filter(predicates.unassigned).length;
 return `<div class="bar report-head"><div><h2>${L('reports')}</h2>
 <p>${tr('Select a figure to see its tasks. Date filters use due dates.','اختر أي رقم لعرض مهامه. تعتمد التصفية الزمنية على تاريخ الاستحقاق.')}</p></div>
 ${btn('filters',tr('Filter dates & employees','تصفية التاريخ والموظفين'),'filter')}</div>
 <div class="report-totals">
 ${kpi('total',tr('Total tasks','إجمالي المهام'),m.count,tr('Each task counted once','كل مهمة مرة واحدة'),'aqua')}
 ${kpi('completed',tr('Completion rate','نسبة الإنجاز'),percentOf(m.finished,m.count),m.finished+' / '+m.count,'green')}
 ${kpi('late',overdueLabel,percentOf(m.late,m.count),m.late+' / '+m.count,'red')}
 ${kpi('unassigned',L('unassigned'),unassigned,tr('Without an assignee','بدون موظف مكلّف'),'amber')}
 ${kpi('cycle',tr('Average cycle time','متوسط مدة الإنجاز'),m.cycle,tr('Timed tasks','مهام بمدة مسجلة')+' · '+m.samples,'blue')}
 </div>
 ${!m.count?`<div class="panel">${tr('No tasks match this selection.','لا توجد مهام تطابق هذا الاختيار.')}</div>`:`<div class="report-grid">
 ${panel(tr('Employee workload','عبء العمل حسب الموظف'),employeeBars,
   tr('Shared tasks count once per assignee. Overdue tasks are included in open tasks.','تُحسب المهمة المشتركة مرة لكل موظف مكلّف. تشمل المهام المفتوحة المهام المتأخرة.'))}
 ${panel(tr('Monthly completions','الإنجازات الشهرية'),monthBars,tr('By completion date in Riyadh time','حسب تاريخ الإنجاز بتوقيت الرياض')+(undated?' · '+tr('Missing date','بلا تاريخ')+' '+undated:''))}
 ${panel(tr('Project progress','تقدم المشاريع'),projectBars,tr('Completed tasks out of matching tasks','المهام المكتملة من المهام المطابقة'))}
 ${panel(L('category'),distribution(categories,'category','noCategory','blue'))}
 ${panel(L('priority'),distribution(levels,'priority','noPriority','amber'))}
 </div>`}`
}
function popup(title,body,drawer=false){
 if(modal.contains(toast))surface.append(toast);dirty=false;modal.className=drawer?'drawer':'';modal.innerHTML=`<div class="bar"><h2 id="heading">${esc(title)}</h2><span class="grow"></span>${btn('close',tr('Close','إغلاق'),'x','solo')}</div>${body}`;modal.setAttribute('aria-labelledby','heading');if(!modal.open)modal.showModal();modal.scrollTop=0;icons()
}
const submit=s=>`<button class="primary" type="submit">${s||tr('Save','حفظ')}</button>`;
function matchingCount(rows){
 const count=view==='day'?rows.filter(t=>t.people.includes(S.me)&&!done(t)).length:rows.length;
 return tr('Matching tasks','المهام المطابقة')+' · '+count;
}
function previewFilters(){
 const form=$('#filterForm');
 const criteria={...filters,...Object.fromEntries(new FormData(form))};
 form.querySelector('output').textContent=matchingCount(visible(criteria));
}
function filterBar(rows){
 const entries=Object.entries(filters).filter(([,value])=>value);
 if(q)entries.unshift(['search',q]);
 if(!entries.length)return '';
 const captions={search:tr('Search','بحث'),person:L('people'),from:tr('Due from','الاستحقاق من'),
   to:tr('Due through','الاستحقاق حتى'),finished:tr('Completed in','اكتملت في')};
 const chips=entries.map(([key,value])=>{
   const label=Object.hasOwn(captions,key)?captions[key]:L(key);
   const text=value===true?label:label+' · '+(key==='person'?name(value):['category','priority','status'].includes(key)?L(value):value);
   const remove=tr('Remove filter','إزالة التصفية')+' · '+text;
   return `<button type="button" data-do="removeFilter" data-id="${esc(key)}" aria-label="${esc(remove)}" title="${esc(remove)}"><bdi>${esc(text)}</bdi>${icon('x')}</button>`;
 }).join('');
 return `<div class="filter-bar"><strong>${matchingCount(rows)}</strong>${chips}</div>`;
}
function filtersUI(){
 popup(tr('Filters','تصفية'),quick(true)+`<form id="filterForm"><div class="fields">${[['status',[...new Set(columns().map(c=>c.status))]],['priority',priorities],['category',[...new Set(S.tasks.map(t=>t.category))]],['person',S.people.map(p=>[p.id,name(p.id)])]].map(([k,opts])=>field(k==='person'?L('people'):L(k),select(k,[['','—'],...opts],filters[k]))).join('')}${field(tr('Due from','الاستحقاق من'),input('from',filters.from,'date'))}${field(tr('Due through','الاستحقاق حتى'),input('to',filters.to,'date'))}</div><output class="filter-count"></output><div class="bar">${btn('reset',tr('Reset','إعادة ضبط'))}${btn('remember',tr('Save filter','حفظ التصفية'))}${prefs.saved?btn('restore',tr('Load saved','تحميل المحفوظ')):''}${submit(tr('Apply','تطبيق'))}</div></form>`)
 previewFilters();
}
function picker(){
 return `<fieldset><legend>${L('people')}</legend>${input('find','','search',`aria-label="${tr('Search employees','بحث عن موظف')}" placeholder="${tr('Search employees','بحث عن موظف')}"`)}<div class="picks">${S.people.map(p=>`<label>${input('assignee',p.id,'checkbox')} ${face(p.id)} ${esc(name(p.id))}</label>`).join('')}</div></fieldset>`
}
// Both edit dialogs keep their own unsaved copy until the task is saved.
function checklistEditor(items,changed){
 const box=document.createElement('section');
 box.className='tm-checklist';
 box.setAttribute('aria-label',tr('Checklist','قائمة التحقق'));
 box.innerHTML=`<div class="tm-rows"></div><div class="tm-controls">
 <button type="button" class="btn btn-secondary tm-add">＋ ${tr('Add item','إضافة بند')}</button>
 <span role="status"></span></div>`;
 const rows=box.querySelector('.tm-rows'),add=box.querySelector('.tm-add'),count=box.querySelector('[role=status]');
 const read=()=>Array.from(rows.children,row=>({
  text:row.querySelector('[type=text]').value.trim(),done:row.querySelector('[type=checkbox]').checked
 }));
 function update(){
  const list=read();
  add.disabled=list.length>=30;
  count.textContent=(list.length?list.filter(x=>x.done).length+' / '+list.length+' '+tr('completed','مكتمل'):'')+
   (add.disabled?tr(' · Limit reached',' · تم بلوغ الحد الأقصى'):'');
  for(const [i,row] of Array.from(rows.children).entries()){
   const labels=[tr('Mark complete','تحديد كمنجز'),tr('Checklist item','بند القائمة'),tr('Remove item','إزالة البند')];
   row.querySelectorAll('input,button').forEach((el,j)=>el.setAttribute('aria-label',labels[j]+' '+(i+1)));
  }
 }
 function insert(item,after){
  const row=document.createElement('div');
  row.className='tm-row';
  row.innerHTML=`<label><input type="checkbox"></label>
   <input type="text" dir="auto" class="form-control" maxlength="700" required placeholder="${tr('Checklist item','بند القائمة')}">
   <button type="button" class="btn btn-secondary tm-remove" title="${tr('Remove item','إزالة البند')}">×</button>`;
  const [check,text]=row.querySelectorAll('input');
  check.checked=item?.done===true;
  text.value=item?.text??'';
  const validate=()=>text.setCustomValidity(text.value.trim()?'':tr('Enter an item or remove this row.','أدخل بندًا أو احذف هذا الصف.'));
  text.addEventListener('input',validate);
  validate();
  text.addEventListener('keydown',e=>{
   if(e.key!=='Enter'||e.isComposing)return;
   e.preventDefault();
   if(text.reportValidity()&&!add.disabled)insert(null,row);
  });
  row.querySelector('button').onclick=()=>{
   const next=row.nextElementSibling||row.previousElementSibling;
   row.remove();update();changed();
   (next?.querySelector('[type=text]')||add).focus();
  };
  if(after)after.after(row);else rows.append(row);
  if(!item){update();text.focus()}
 }
 for(const item of items)insert(item);
 update();
 add.onclick=()=>insert();
 box.addEventListener('input',e=>{if(e.target.type==='checkbox')update();changed()});
 return {box,read};
}
// Match the date comparison in tm2_web before the editor is detached for
// assignment review. Both dates are optional and may be the same day.
function checkTaskDates(form){
 const {start,due}=form.elements;
 const message=form.querySelector('#taskDateError');
 due.min=validTaskDay(start.value)?start.value:'';
 const reversed=due.validity.rangeUnderflow;
 const warning=reversed?tr('The due date cannot be earlier than the start date. Change either date.',
   'لا يمكن أن يسبق تاريخ الاستحقاق تاريخ البدء. عدّل أحد التاريخين.'):'';
 if(message.textContent!==warning)message.textContent=warning;
 due.setCustomValidity(warning);
 if(reversed)due.setAttribute('aria-invalid','true');
 else due.removeAttribute('aria-invalid');
 return !reversed;
}
function checklistLines(value){
 return value.split('\n').map(x=>x.trim()).filter(Boolean).map(x=>({text:x.replace(/^\[x\]\s*/i,''),done:/^\[x\]/i.test(x)}));
}
function checkTaskInputs(form){
 const {title,checklist}=form.elements;
 title.setCustomValidity(title.value&&!title.value.trim()?tr('Enter a task title.','أدخل عنوان المهمة.'):'');
 if(checklist){
  const count=checklistLines(checklist.value).length;
  const warning=count>30?tr('Use up to 30 checklist items.','الحد الأقصى 30 بندًا في قائمة التحقق.'):'';
  checklist.setCustomValidity(warning);
  const hint=form.querySelector('#checklistError');
  if(hint.textContent!==warning)hint.textContent=warning;
 }
}
function editor(t={},parent=null,source='create',col='todo'){
 const edit=!!t.id,category=t.category||'Work';
 popup(edit?tr('Edit task','تعديل المهمة'):parent?tr('New subtask','مهمة فرعية'):tr('Add Task','إضافة مهمة'),`<form id="editor" data-id="${t.id||''}" data-parent="${parent?.id||''}" data-op="${edit?'edit':source}" data-col="${col}">
 ${!edit&&!parent&&prefs.template?btn('template',tr('Use saved template','استخدام القالب المحفوظ'),'copy'):''}
 ${field(L('title'),input('title',t.title,'text','required maxlength="180"'))}${field(tr('Description','الوصف'),`<textarea name="description" maxlength="700">${esc(t.description)}</textarea>`)}
 <h3>${tr('Task settings','إعدادات المهمة')}</h3>
 <div class="fields">${field(L('category'),select('category',['Work','Meeting','Personal','Other'],category))}
 ${field(L('priority'),select('priority',priorities,t.priority||'medium'))}
 ${!edit?field(L('status'),select('status',statuses,columns().find(c=>c.id===col)?.status)):''}
 ${field(L('projects'),select('project',[['','—'],...S.projects.map(p=>[p.id,p.name])],parent?.project_id||t.project_id||(edit?'':project),parent||t.parent_task_id?'disabled':''))}
 </div><h3>${tr('Dates & progress','التواريخ والتقدم')}</h3><div class="fields">
 ${field(L('start_date'),input('start',t.start_date,'date','max="9999-12-31"'))}${field(t.invalidDue?dueWarning():L('due_date'),input('due',t.due_date,'date','max="9999-12-31" aria-describedby="taskDateError"'))}
 <div id="taskDateError" class="field-error" role="alert"></div>
 ${field(L('progress')+' %',input('progress',t.progress,'number','min="0" max="100"'))}${field(tr('Estimate (minutes)','الوقت المتوقع بالدقائق'),input('estimate',t.estimated_time,'number','min="0" max="525600"'))}
 ${field(L('related'),select('related',[['','—'],...S.people.map(p=>[p.id,name(p.id)])],t.related))}</div>
 <h3>${tr('Checklist','قائمة التحقق')}</h3>
 ${edit?'<div id="editChecklist"></div>':field(tr('One per line, [x] for done','سطر لكل بند و [x] للمنجز'),`<textarea name="checklist" maxlength="700" aria-describedby="checklistError">${esc((t.checklist||[]).map(c=>(c.done?'[x] ':'')+c.text).join('\n'))}</textarea>`)}
 ${edit?'':'<div id="checklistError" class="field-error" role="alert"></div>'}
 ${edit?'':picker()}<div class="bar">${btn('saveTemplate',tr('Save as template','حفظ كقالب'))}${submit(edit?null:tr('Continue','متابعة'))}</div><div id="templateStatus" role="status"></div></form>`,true)
 const form=$('#editor');
 checkTaskDates(form);
 checkTaskInputs(form);
 form.elements.title.oninput=()=>checkTaskInputs(form);
 if(!edit)form.elements.checklist.oninput=()=>checkTaskInputs(form);
 for(const field of [form.elements.start,form.elements.due]){
  field.oninput=field.onchange=()=>checkTaskDates(form);
 }
 if(edit){
  const list=checklistEditor(t.checklist||[],()=>{dirty=true;form.querySelector('#templateStatus').textContent=''});
  form.querySelector('#editChecklist').append(list.box);
  form.readChecklist=list.read;
 }
}
function scheduleOptions(t){
 const rules=(S.rules||[]).filter(r=>r.source===t.id);
 const repeat=rules.find(r=>r.kind!=='reminder'),reminder=rules.find(r=>r.kind==='reminder');
 const active=t.work_state==='ACTIVE'&&['todo','in_progress','review'].includes(t.status);
 const canRepeat=t.created_by===S.me&&t.manage&&S.create&&(active||!!repeat);
 const canRemind=active&&t.due_date&&t.due_date>=S.today&&(t.created_by===S.me||t.people.includes(S.me));
 return {repeat,reminder,canRepeat,canRemind,paused:rules.some(r=>r.failures>=3)};
}
function scheduleButton(t){
 if(!S.scheduling||!t.native_task)return '';
 const {repeat,reminder,canRepeat,canRemind,paused}=scheduleOptions(t);
 if(!repeat&&!reminder&&!canRepeat&&!canRemind)return '';
 const label=paused?tr('Schedule paused','الجدولة متوقفة'):repeat||reminder?tr('Edit schedule','تعديل الجدولة'):tr('Schedule','جدولة');
 return btn('schedule',label,'calendar-clock','',t.id);
}
function schedule(t){
 const {repeat,reminder,canRepeat,canRemind,paused}=scheduleOptions(t);
 const limit=canRemind?Math.min(30,Math.round((dateObj(t.due_date)-dateObj(S.today))/86400000)):0;
 const days=canRemind&&reminder?Math.round((dateObj(t.due_date)-dateObj(reminder.next_run))/86400000):null;
 const options=[['off',tr('Off','متوقف')],['daily',tr('Daily','يومي')],['weekly',tr('Weekly','أسبوعي')],['monthly',tr('Monthly','شهري')]];
 popup(tr('Repeats and reminders','التكرار والتذكير'),`<p>${esc(t.title)}</p>
 <form id="schedule" data-id="${t.id}" data-version="${esc(t.updated_at)}" data-repeat="${esc(repeat?.revision||'')}" data-reminder="${esc(reminder?.revision||'')}">
 ${paused?'<p role="alert">'+tr('Paused after three failures. Save to retry.','توقفت الجدولة بعد ثلاث محاولات. احفظ لإعادة المحاولة.')+'</p>':''}
 ${canRepeat?field(tr('Create unassigned copies','إنشاء نسخ غير مسندة'),select('kind',options,repeat?.kind||'off'))+
 field(tr('Next copy · Riyadh date','النسخة التالية · تاريخ الرياض'),input('next',repeat?.next_run>=S.today?repeat.next_run:add(S.today,1),'date','required min="'+S.today+'" max="'+add(S.today,3650)+'"'+(repeat?'':' disabled')))+
 '<p>'+tr('Each copy starts in Backlog and is due that day. Completing this task does not stop repeats.','تبدأ كل نسخة في قائمة الانتظار وتستحق في يوم إنشائها. إكمال هذه المهمة لا يوقف التكرار.')+'</p>':''}
 ${canRemind?field(tr('Personal reminder','تذكير شخصي'),select('days',[['',tr('Off','متوقف')],...Array.from({length:limit+1},(_,i)=>[String(i),i?tr(i+' days before','قبل '+i+' يوم'):tr('On the due date','يوم الاستحقاق')])],days===null?'':String(days))):''}
 <p>${tr('Runs at 9 AM Riyadh time. Rules saved for today after 9 AM run on the next check.','تعمل الجدولة الساعة ٩ صباحًا بتوقيت الرياض. تُنفذ قواعد اليوم المحفوظة بعد التاسعة عند الفحص التالي.')}</p>
 <div class="bar">${canRepeat||canRemind?submit(tr('Save schedule','حفظ الجدولة')):''}${repeat||reminder?btn('stopSchedule',tr('Turn off all for this task','إيقاف الكل لهذه المهمة'),'bell-off','',t.id):''}</div></form>`);
 const form=modal.querySelector('#schedule');
 form.elements.kind?.addEventListener('change',()=>{form.elements.next.disabled=form.elements.kind.value==='off'});
}
async function saveSchedule(form,off=false){
 const data=Object.fromEntries(new FormData(form)),id=form.dataset.id;
 const saved=await mutate({op:'schedule',id,version:form.dataset.version,kind:off?'off':data.kind||'off',
  next:off?null:data.next||null,days:off?null:data.days||null,
  repeatRev:form.dataset.repeat||null,reminderRev:form.dataset.reminder||null});
 if(saved)message(off?tr('Schedule turned off','تم إيقاف الجدولة'):tr('Schedule saved','تم حفظ الجدولة'));
}
function sharedButton(action,label,iconName,id='',style=''){
 return btn('shared',label,iconName,style,id,'data-action="'+action+'"');
}
function sharedControls(t){
 if(!bridge)return sharedButton('details',tr('All task actions','جميع إجراءات المهمة'),'panels-top-left',t.id);
 const a=bridge.actions(t.id);
 return [
  !t.native_task&&a.edit?sharedButton('assign',tr('Assign','إسناد'),'users',t.id):'',
  a.edit?sharedButton('edit',t.native_task?tr('List & watchers','القائمة والمتابعون'):tr('Edit','تعديل'),'pencil',t.id):'',
  a.finish?sharedButton('finish',tr('Complete task','إتمام المهمة'),'circle-check',t.id):'',
  a.details?sharedButton('details',tr('Files & workflow','الملفات وسير العمل'),'folder-open',t.id):'',
  a.remove?sharedButton('remove',tr('Delete task','حذف المهمة'),'trash-2',t.id,'danger'):''
 ].join('');
}
function toolsPanel(){
 const a=bridge.tools();
 const link=(action,en,ar,ic)=>sharedButton(action,tr(en,ar),ic);
 popup(tr('Task tools','أدوات المهام'),`<div class="task-tools">
 <div class="bar">${btn('inbox',tr('Task notifications','إشعارات المهام'),'inbox')}${btn('nav',L('dashboard'),'layout-dashboard','','dashboard')}</div>
 <div class="bar">
 ${a.archive?link('archive','Archived tasks','المهام المؤرشفة','archive'):''}
 ${a.reports?link('reports','Tasks Follow-Up','متابعة المهام','clipboard-list'):''}
 ${a.bulk?link('bulk','Delete reassigned tasks ('+a.bulk+')','حذف المهام المنقولة ('+a.bulk+')','list-checks'):''}
 ${a.access?link('access','Employee access','صلاحيات الموظفين','shield'):''}
 </div>
 <div class="bar"><h3>${tr('Task lists','قوائم المهام')}</h3><span class="grow"></span>${a.createList?link('listNew','New list','قائمة جديدة','plus'):''}</div>
 ${btn('listScope',L('all'),'layers')}
 ${a.lists.map(l=>`<div class="bar">${btn('listScope',l.name,'list','',l.id)}${l.own?((a.createList?sharedButton('listEdit',tr('Edit list','تعديل القائمة'),'pencil',l.id,'solo'):'')+sharedButton('listRemove',tr('Delete list','حذف القائمة'),'trash-2',l.id,'solo danger')):''}</div>`).join('')}
 ${a.locked.length?'<h3>'+tr('Department cards · view only','بطاقات القسم · عرض فقط')+'</h3>'+a.locked.map(c=>`<div class="panel">${icon('lock')} <bdi>${esc(c.title)}</bdi><br>${tr('Created by','أنشأها')} ${esc(c.creator)} · ${tr('Assigned to','المكلفون')} ${esc(c.assigned)}</div>`).join(''):''}
 ${a.watched.length?'<h3>'+tr('Watching','أتابعها')+'</h3>'+a.watched.map(item=>sharedButton('watch',item.title||L('title'),'messages-square',item.id)).join(''):''}
 </div>`);
}
async function sharedAction(action,id){
 if(dirty)return closeModal();
 if(!bridge){
  const url=new URL('/',location.origin);
  url.searchParams.set('view','tasks');url.searchParams.set('workspace','2');
  if(id)url.searchParams.set('task',id);
  else if(action==='tools')url.searchParams.set('taskTools','1');
  return location.assign(url);
 }
 modal.close();
 if(action==='tools')return toolsPanel();
 if(action==='finish')return finishTask(task(id));
 await bridge.run(action,id);
}
function updatePosition(t){
 const form=$('#change');
 if(!form||form.dataset.id!==t.id)return;
 const items=laneItems(visible(),lane(t)),i=items.findIndex(x=>x.id===t.id);
 const position=form.querySelector('.task-position');
 position.hidden=i<0;
 position.querySelector('output').textContent=tr('Board position · '+(i+1)+' of '+items.length,
   'الترتيب في اللوحة · '+(i+1)+' من '+items.length);
 position.querySelector('[data-do=up]').disabled=i<=0;
 position.querySelector('[data-do=down]').disabled=i<0||i===items.length-1;
}
async function stepCard(t,delta){
 if(!t?.operate||loading)return;
 const l=lane(t),visibleItems=laneItems(visible(),l);
 const index=visibleItems.findIndex(x=>x.id===t.id),neighbor=visibleItems[index+delta];
 if(index<0||!neighbor)return;
 // Swap only the two visible cards in the personal order. Keep hidden cards in their slots.
 const all=laneItems(S.tasks,l),i=all.indexOf(t),j=all.indexOf(neighbor);
 [all[i],all[j]]=[all[j],all[i]];
 const before=prefs.order;
 loading=true;
 try{
   prefs.order={...before,...Object.fromEntries(all.map((item,n)=>[item.id,n]))};
   await savePrefs();
   updatePosition(t);
   const button=$('#change [data-do='+(delta<0?'up':'down')+']');
   if(button?.disabled)$('#change .task-position button:enabled')?.focus({preventScroll:true})
 }catch(e){prefs.order=before;throw e}
 finally{loading=false;void sync()}
}
const mayCheck=t=>t.manage||(t.work_state==='ACTIVE'&&t.people.includes(S.me));
async function saveCheck(el,t,index){
 const item=t?.checklist?.[index];
 if(!item||!mayCheck(t)){el.checked=!!item?.done;return}
 const checked=el.checked;
 const checks=$$('dialog [data-change=check]');
 const status=$('#checkStatus');
 const focused=root.activeElement===el;
 loading=true;revision++;
 checks.forEach(input=>input.disabled=true);
 status.textContent=tr('Saving…','جارٍ الحفظ…');
 let saved=false;
 try{
  const result=await api({op:'check-item',id:t.id,version:t.updated_at,index,done:checked});
  if(!result?.updated_at||result.done!==checked)throw Error('unconfirmed');
  if(!S||task(t.id)!==t)return;
  saved=true;
  item.done=checked;
  t.updated_at=result.updated_at;
  updates?.postMessage('changed');
  render();
  if(!status.isConnected)return;
  $('#detailProgress').textContent=percent(t)+'%';
  $('#detailUpdated').textContent=new Date(t.updated_at).toLocaleString(ar?'ar':'en',{timeZone:'Asia/Riyadh'});
  status.textContent=t.checklist.filter(x=>x.done).length+' / '+t.checklist.length+' '+tr('completed','مكتمل');
 }catch(e){
  el.checked=item.done;
  if(accessFailure(e))return failure(e);
  status.textContent=e.message==='409'
   ?tr('Task changed. Close and reopen to refresh the checklist.','تغيّرت المهمة. أغلقها وأعد فتحها لتحديث قائمة التحقق.')
   :tr('Save not confirmed. Close and reopen to check the latest list.','لم يتم تأكيد الحفظ. أغلق المهمة وأعد فتحها للتحقق من آخر تحديث.');
  requestSync();
 }finally{
  loading=false;
  if(saved){
   checks.forEach(input=>input.disabled=false);
   if(focused&&el.isConnected&&(!root.activeElement||root.activeElement===document.body))el.focus({preventScroll:true});
  }
  void sync();
 }
}
function details(t){
 if(!t)return message(tr('Task unavailable','المهمة غير متاحة'));
 const info=[[L('status'),L(t.status)],[L('priority'),L(t.priority)],[L('projects'),projectName(t.project_id)],[L('category'),L(t.category)],[L('start_date'),fmt(t.start_date)],[L('due_date'),dueText(t)],[L('progress'),percent(t)!=null?percent(t)+'%':'—'],[tr('Estimate','المدة'),t.estimated_time],[L('related'),t.related?name(t.related):'—']];
 popup(t.title,`<p>${esc(t.description)}</p><div class="bar">${avatars(t)} ${t.people.map(id=>esc(name(id))).join(', ')} ${t.manage?btn('assign',tr('Assign','إسناد'),'users','',t.id)+btn('edit',tr('Edit','تعديل'),'pencil','',t.id):''}${scheduleButton(t)}</div><div class="bar actions">${sharedControls(t)}</div>
 <h3>${tr('Task details','تفاصيل المهمة')}</h3>
 <dl>${info.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd${k===L('progress')?' id="detailProgress"':''}>${esc(v||'—')}</dd></div>`).join('')}</dl>
 ${t.operate?'<h3>'+tr('Update progress','تحديث التقدم')+'</h3>':''}
 ${t.operate?`<form id="change" class="bar" data-id="${t.id}">
 <label>${tr('Move to column','نقل إلى عمود')}${select('lane',columns().filter(c=>statuses.includes(c.status)&&(c.status!=='completed'||S.complete||done(t))).map(c=>[c.id,columnLabel(c)]),lane(t))}</label>
 <button type="submit" disabled>${tr('Move','نقل')}</button>
 <div class="task-position"><output aria-live="polite"></output>
 ${btn('up',tr('Move up','تحريك لأعلى'),'arrow-up','solo',t.id)}${btn('down',tr('Move down','تحريك لأسفل'),'arrow-down','solo',t.id)}</div></form>
 ${t.native_task&&!t.checklist?.length&&!done(t)?`<form id="percent" data-id="${t.id}" class="bar">${input('progress',t.progress??0,'number',`aria-label="${L('progress')}" required min="0" max="100"`)}${submit(L('progress'))}</form>`:''}`:''}
 ${t.checklist?.length?'<h3>'+tr('Checklist','قائمة التحقق')+'</h3>':''}
 ${(t.checklist||[]).map((c,i)=>`<label class="bar"><input data-change="check" data-id="${t.id}" data-n="${i}" type="checkbox" ${c.done?'checked':''} ${mayCheck(t)?'':'disabled'}>${esc(c.text)}</label>`).join('')}
 ${t.checklist?.length?'<div id="checkStatus" role="status"></div>':''}
 <h3>${tr('Subtasks','المهام الفرعية')}</h3>${S.tasks.filter(x=>x.parent_task_id===t.id).map(x=>btn('details',x.title,'','',''+x.id)).join('')}${t.manage&&S.create?btn('subtask',tr('Add subtask','إضافة مهمة فرعية'),'plus','',t.id):''}
 <h3>${tr('Attachments','المرفقات')}</h3>${t.cover?`<img class="cover" src="/${t.cover}.png" alt="${esc(t.title)}">`:''}${t.files.map(f=>(f.local?btn('file',f.name,'download','',f.id):sharedButton('details',f.name,'folder-open',t.id))+(f.local&&['image/png','image/jpeg'].includes(f.type)?btn('preview',tr('Preview image','معاينة الصورة'),'image','solo',f.id):'')).join('')}
 ${t.attach?`<form id="upload" data-id="${t.id}"><input aria-label="${tr('Attach file','إرفاق ملف')}" type="file" name="file" required accept=".txt,.png,.jpg,.jpeg,.pdf">${submit(tr('Attach · 250 KB max','إرفاق · ٢٥٠ كيلوبايت'))}</form>`:''}
 <h3>${tr("What's New","آخر المستجدات")}</h3>
 ${t.comments.map(c=>`<div class="task-comment">
   <div><b><bdi>${esc(name(c.by))}</bdi></b> · <bdi>${ago(c.time)}</bdi></div>
   <p class="comment-body" dir="auto">${esc(c.text)}</p>
 </div>`).join('')}
 ${t.native_task||t.operate?`<form id="comment" data-id="${t.id}"><textarea name="text" dir="auto" rows="3" aria-label="${tr('Add a comment','إضافة تعليق')}" placeholder="${tr('Write a comment…','اكتب تعليقًا…')}" required maxlength="800"></textarea>${submit(tr('Post comment','إضافة تعليق'))}</form>`:''}
 <h3>${tr('Task history','سجل المهمة')}</h3>
 ${['created_at','updated_at','completed_at'].map((k,i)=>`<p>${[tr('Created','الإنشاء'),tr('Updated','التعديل'),tr('Completed','الإنجاز')][i]} · <span${k==='updated_at'?' id="detailUpdated"':''}>${t[k]?new Date(t[k]).toLocaleString(ar?'ar':'en',{timeZone:'Asia/Riyadh'}):'—'}</span></p>`).join('')}
 ${activity([t],true)}`,true);
 if(t.operate)updatePosition(t);
}

let pending,back;
function reviewAssignment(body,col){
 // Keep the exact form nodes (including selection, unsaved edits and scroll position) off-screen.
 const saved=document.createDocumentFragment();
 pending={body,col,saved,offset:modal.scrollTop,style:modal.className,dirty,key:crypto.randomUUID()};
 if(modal.contains(toast))surface.append(toast);
 saved.append(...modal.childNodes);
 const replacing=body.op==='assign'&&back.some(t=>t.people.length);
 const tasks=body.op==='assign'?back:[{title:body.title,people:[]}];
 const people=body.people.map(id=>`<li>${face(id)}<span><strong>${esc(name(id))}</strong></span></li>`).join('');
 const warning=replacing?`<p class="replace-warning">${tr('This replaces the current assignees on each selected task. Only the people below will be assigned.','سيحل الموظفون أدناه محل المكلّفين الحاليين في كل مهمة محددة.')}</p>`:'';
 popup(tr('Review assignment','مراجعة الإسناد'),`<div class="review">
 <h3>${tr('Tasks','المهام')} (${tasks.length})</h3>
 <ul>${tasks.map(t=>`<li><span><bdi>${esc(t.title)}</bdi>${replacing?`<small>${tr('Currently assigned to','المكلّفون حاليًا')} · ${t.people.map(id=>esc(name(id))).join(ar?'، ':', ')||L('unassigned')}</small>`:''}</span></li>`).join('')}</ul>
 ${warning}<h3>${tr('Assign to','إسناد إلى')} (${body.people.length})</h3>
 <ul>${people}</ul>
 <div class="bar">${btn('revise',tr('Back to edit','العودة للتعديل'),'pencil')}<span class="grow"></span>${btn('confirm',replacing?tr('Replace assignees','استبدال المكلّفين'):tr('Confirm assignment','تأكيد الإسناد'),'check','primary')}</div></div>`);
 modal.querySelector('[data-do=revise]').focus({preventScroll:true})
}
function reviseAssignment(){
 const prev=pending;pending=null;
 if(modal.contains(toast))surface.append(toast);
 modal.replaceChildren(prev.saved);modal.className=prev.style;dirty=prev.dirty;
 modal.querySelector('button[type=submit]').focus({preventScroll:true});modal.scrollTop=prev.offset
}
function closeModal(){
 if(loading)return;
 if(pending&&modal.querySelector('[data-do=confirm]'))return reviseAssignment();
 if(!dirty)return modal.close();
 if(!$('#discard'))modal.insertAdjacentHTML('afterbegin',`<div class="bar" id="discard">${tr('Discard unsaved changes?','تجاهل التعديلات؟')} ${btn('discard',tr('Discard','تجاهل'))}${btn('stay',tr('Keep editing','متابعة التحرير'))}</div>`);
 modal.scrollTop=0
}
function reset(){listId='';q='';filters={};page=0;selected.clear()}
function navigate(k,returnTo=null){
 const target=taskViews.find(name=>name===k);
 if(!target)return;
 reportReturn=returnTo;
 view=target==='board'&&!S.pipeline?'list':target;
 selected.clear();page=0;modal.close();render()
}
function group(){return visible().filter(t=>selected.has(t.id)&&t.manage)}
async function order(t,l,idx){
 const ids=visible().filter(x=>lane(x)===l&&x.id!==t.id).sort((a,b)=>(prefs.order?.[a.id]??a.position)-(prefs.order?.[b.id]??b.position)).map(x=>x.id);
 ids.splice(Math.max(0,idx),0,t.id);prefs.order={...prefs.order,...Object.fromEntries(ids.map((id,i)=>[id,i]))};
 prefs.lanes={...prefs.lanes,[t.id]:l};await savePrefs()
}
async function finishTask(t){
 if(loading||!t||!bridge)return;
 if(dirty)return closeModal();
 modal.close();loading=true;
 try{await bridge.finish(t)}
 finally{loading=false;requestSync()}
}
async function move(t,l,index){
 const c=columns().find(c=>c.id===l);if(!c||!t.operate)return;if(c.status==='completed'&&!S.complete){message(tr('Permission denied','لا يوجد إذن'));return}
 if(bridge && !t.native_task && c.status==='completed'&&!done(t))return finishTask(t);
 if(c.status!==t.status&&!await mutate({op:'move',targets:targets([t]),status:c.status}))return;
 const moveForm=modal.open&&modal.querySelector('#change');
 await order(t,l,index??999);
 // A drag can finish saving after an unrelated dialog has opened.
 if(moveForm&&modal.contains(moveForm))modal.close()
}
function settings(){
 popup(L('settings'),`<div class="bar">${btn('lang',ar?'English':'العربية','languages')}${btn('theme',light?tr('Dark','داكن'):tr('Light','فاتح'),'sun')}${btn('column',tr('Add column','إضافة عمود'),'plus')}${btn('resetBoard',tr('Reset layout','استعادة التخطيط'),'rotate-ccw')}</div>${columns().map(c=>btn('column',columnLabel(c),'pencil','',c.id)).join(' ')}
 <p>${tr('Personal layout · workflow statuses stay unchanged.','تخطيط شخصي · لا يغير حالات سير العمل.')}</p>${btn('reload',tr('Refresh','تحديث'),'refresh-cw')}${btn('v1',tr('Open HR.sys V1','فتح الإصدار الأول'),'external-link')}`)
}
async function click(el){
 const act=el.dataset.do,id=el.dataset.id,t=task(id);
 if(act==='previousLane'||act==='nextLane'){
   const lane=el.closest('.column');
   const target=act==='nextLane'?lane.nextElementSibling:lane.previousElementSibling;
   if(target&&el.matches(':focus-visible'))target.querySelector('.lane h2').focus({preventScroll:true});
   if(target)$('#kanban').scrollBy({left:target.getBoundingClientRect().left-lane.getBoundingClientRect().left,
     behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   return;
 }
 if(act==='shared')return sharedAction(el.dataset.action,id);
 if(act==='listScope'){reset();listId=id;project='';return navigate('list')}
 if(act==='retry')return boot();
 if(act==='close')return closeModal();
 if(act==='revise')return reviseAssignment();
 if(act==='discard'){dirty=false;return modal.close()}
 if(act==='stay')return $('#discard').remove();
 if(act==='reload'){modal.close();return requestSync()}
 if(act==='v1')return location.replace('/?view=tasks&workspace=1');
 if(act==='settings'||id==='settings'&&act==='nav')return settings();
 if(act==='lang'&&bridge){modal.close();return bridge.toggleLanguage()}
 if(['theme','lang','resetBoard'].includes(act)){
 if(act==='resetBoard'){delete prefs.columns;delete prefs.lanes;delete prefs.order}
 else {let key=act==='theme'?'light':'ar';prefs[key]=!prefs[key];if(!bridge)ar=!!prefs.ar;light=!!prefs.light}
 await savePrefs();return modal.close()
 }
 if(act==='nav'){if(id==='dashboard')return location.replace('/?view=dashboard');return navigate(id)}
 if(act==='new'&&S.create)return editor({},null,'create',id||'todo');
 if(act==='subtask')return editor({},t);
 if(act==='schedule')return schedule(t);
 if(act==='stopSchedule')return saveSchedule(el.closest('form'),true);
 if(act==='edit')return editor(t);
 if(act==='details')return details(t);
 if(act==='filters')return filtersUI();
 if(act==='insights'){
   insightsOpen=!insightsOpen;
   $('main.board').classList.toggle('insights-open',insightsOpen);
   el.setAttribute('aria-expanded',String(insightsOpen));
   return;
 }
 if(act==='removeFilter'){
   if(id==='search')q='';else delete filters[id];
   page=0;selected.clear();render();
   ($('.filter-bar button')||$('.tools .filter'))?.focus({preventScroll:true});
   return;
 }
 if(act==='overview')return popup(tr('Overview','نظرة عامة'),overview(visible())+activity(visible())+quick(true));
 if(act==='profile')return popup(name(S.me),`<p>${esc(person(S.me).name)} · ${tr('Task Manager V2','مدير المهام ٢')}</p>${btn('settings',L('settings'),'settings')}${btn('v1','HR.sys V1','external-link')}`);
 if(act==='inbox')return popup(tr('Notifications','الإشعارات'),S.inbox.map(n=>{
  const text=['Task assigned','Task deadline reminder'].includes(n.text)?L(n.text):bridge?.notificationText(n.text)??n.text;
  return n.task?btn('details',text,'bell','',n.task):`<p>${esc(text)}</p>`;
 }).join('')||'—');
 if(act==='toggle'){
   filters[id]=!filters[id];page=0;selected.clear();render();
   if(modal.open){
     el.setAttribute('aria-checked',String(filters[id]));
     if($('#filterForm'))previewFilters();
     else{
       const rows=visible();
       modal.querySelector('.stats').outerHTML=overview(rows);
       modal.querySelector('.feed').outerHTML=activity(rows);
     }
   }else $('aside .quick [data-id="'+id+'"]')?.focus();
   return;
 }
 if(act==='reportTasks'&&view==='reports'){
   const scope={filters:{...filters},project,q,listId,scroll:$('.scroll').scrollTop,
     bars:$$('.report-bars').map(el=>el.scrollTop)};
   const kind=el.dataset.kind;
   if(kind==='project')project=id;
   else if(Object.hasOwn(predicates,kind))filters[kind]=id||true;
   else if(kind!=='total')return;
   navigate('list',scope);
   $('.scroll').scrollTop=0;
   return
 }
 if(act==='backReports'&&reportReturn){
   const scope=reportReturn;
   ({filters,project,q,listId}=scope);
   navigate('reports');
   $('.scroll').scrollTop=scope.scroll;
   $$('.report-bars').forEach((el,i)=>el.scrollTop=scope.bars[i]||0);
   return
 }
 if(act==='metric'||act==='reset'){
 if(id==='cycle')return message(tr('Average from first start to completion, for finished tasks with both dates.','متوسط المدة من البداية إلى الإنجاز للمهام ذات التاريخين.'));
 if(act==='reset'||id==='reset')reset();else filters[id]=true;
 return navigate(view)
 }
 if(act==='restore'){filters={...prefs.saved.filters};q=prefs.saved.q;selected.clear();modal.close();return render()}
 if(act==='remember'){prefs.saved={filters:{...filters,...Object.fromEntries(new FormData($('#filterForm')))},q};await savePrefs();return message(tr('Filter saved','تم حفظ التصفية'))}
 if(act==='openProject'){reset();project=id;return navigate('board')}
 if(act==='sort'){asc=sort===id?-asc:1;sort=id;return render()}
 if(act==='today'){date=S.today;return render()}
 if(act==='period'){period=id;return render()}
 if(act==='prev'||act==='next'){
 const step=act==='prev'?-1:1;
 if(view==='list')page+=step;else if(period==='month'){const d=dateObj(date.slice(0,8)+'01');d.setUTCMonth(d.getUTCMonth()+step);date=d.toISOString().slice(0,10)}else date=add(date,period==='weekCal'?7*step:step);
 return render()
 }
 if(['assign','assignMany','moveMany'].includes(act)){
 back=t?[t]:group();if(!back.length)return;
 return popup(act==='moveMany'?tr('Move','نقل'):tr('Manual assignment','إسناد يدوي'),`<p>${back.map(t=>esc(t.title)).join(' · ')}</p><form id="${act==='moveMany'?'bulkMove':'assign'}">${act==='moveMany'?select('status',statuses):picker()}${submit(tr('Continue','متابعة'))}</form>`)
 }
 if(act==='columns')return popup(tr('Columns','الأعمدة'),`<form id="cols">${fields.slice(1).map(k=>`<label>${input('field',k,'checkbox',prefs.hidden?.includes(k)?'':'checked')} ${L(k)}</label>`).join('')}${submit()}</form>`);
 if(act==='column'){
 const c=columns().find(c=>c.id===id);
 return popup(tr('Personal column','عمود شخصي'),`<form id="column" data-id="${id}">${field(tr('Name','الاسم'),input('label',c?columnLabel(c):'','text','required maxlength="25"'))}${field(L('status'),select('status',c?[c.status]:statuses,c?.status,c?'disabled':''))}${field(tr('Position','الترتيب'),input('position',c?columns().indexOf(c)+1:columns().length+1,'number','min="1" required'))}${submit()}</form>`)
 }
 if(act==='up'||act==='down')return stepCard(t,act==='up'?-1:1);
 if(act==='confirm'){
 const review=pending;
 if(!review)return;
 const r=await mutate({op:'confirm',review});
 if(r&&task(r.id)&&review.col&&!statuses.includes(review.col))await order(task(r.id),review.col,999);
 if(r)message(tr('Assignment recorded','تم تسجيل الإسناد'));
 return
 }
 if(act==='saveTemplate'){
  const form=el.form;
  checkTaskInputs(form);
  if(!form.reportValidity())return;
  const {title,description,category,priority,checklist}=payload(form);
  if(!title){form.elements.title.focus();return message(L('title'))}
  const status=form.querySelector('#templateStatus');
  status.textContent='';
  prefs.template={title,description,category,priority,checklist:checklist.map(c=>({...c,done:false}))};
  await savePrefs();
  if(!modal.open||!form.isConnected)return;
  status.textContent=tr('Template saved without assignments','تم حفظ القالب دون إسناد');
  status.scrollIntoView({block:'nearest'});
  return
 }
 if(act==='template'){
 if(dirty)return message(tr('Save or discard your changes before loading a template.','احفظ أو تجاهل تغييراتك قبل تحميل قالب.'));
 return editor(prefs.template,null,'template')
 }
 if(act==='file'||act==='preview'){
 const f=S.tasks.flatMap(t=>t.files).find(f=>f.id===id),r=await api({op:'file',id});
 if(act==='preview'&&['image/png','image/jpeg'].includes(r.type)){
  const image=document.createElement('img');image.src='data:'+r.type+';base64,'+r.data;image.alt=f.name;image.className='attachment-preview';
  const slot=el.parentElement.querySelector('.attachment-preview');
  if(slot)slot.remove();
  el.after(image);return
 }
 const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data),c=>c.charCodeAt(0))]));
 const link=document.createElement('a');link.href=url;link.download=f.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000)
 }
}

function payload(form){
 const data=Object.fromEntries(new FormData(form)),t=task(form.dataset.id),parent=task(form.dataset.parent);
 return {op:form.dataset.op,title:data.title.trim(),priority:data.priority,description:data.description,category:data.category,
 status:data.status,project:data.project||parent?.project_id||(t?.parent_task_id?t.project_id:null),parent:parent?.id||null,related:data.related||null,
 progress:data.progress||null,estimate:data.estimate||null,start:data.start||null,due:data.due||t?.invalidDue||null,
 checklist:form.readChecklist?form.readChecklist():checklistLines(data.checklist),targets:t?targets([t]):undefined}
}
async function submitForm(form){
 if(form.id==='editor'){
  checkTaskDates(form);
  checkTaskInputs(form);
  if(!form.reportValidity())return;
 }
 const fd=new FormData(form),data=Object.fromEntries(fd),id=form.dataset.id,t=task(id);
 if(form.id==='schedule')return saveSchedule(form);
 if(form.id==='filterForm'){filters={...filters,...data};selected.clear();page=0;dirty=false;modal.close();return render()}
 if(form.id==='cols'){prefs.hidden=fields.slice(1).filter(k=>!fd.getAll('field').includes(k));await savePrefs();return modal.close()}
 if(form.id==='column'){
 const cols=columns(),c=cols.find(c=>c.id===id)||{id:crypto.randomUUID(),status:data.status};
 c.label=data.label;prefs.columns=cols.filter(x=>x.id!==id);prefs.columns.splice(+data.position-1,0,c);await savePrefs();return modal.close()
 }
 if(form.id==='editor'||form.id==='assign'){
 let body=form.id==='editor'?payload(form):{op:'assign',targets:targets(back)};
 let people=fd.getAll('assignee');
 if(people.length){
 body.people=people;if(body.op==='template')body.op='create';
 return reviewAssignment(body,form.dataset.col)
 }
 if(form.id==='assign')return message(tr('Choose employees first','اختر الموظفين أولاً'));
 const result=await mutate(body);
 if(result&&task(result.id)&&form.dataset.col&&!statuses.includes(form.dataset.col))await order(task(result.id),form.dataset.col,999);
 return
 }
 if(form.id==='bulkMove')return mutate({op:'move',status:data.status,targets:targets(back)});
 if(form.id==='change')return data.lane&&data.lane!==lane(t)?move(t,data.lane):undefined;
 const body={targets:targets([t])};
 if(form.id==='upload'){
 const f=data.file;if(!f.size||f.size>250000)return message(tr('Maximum 250 KB','الحد ٢٥٠ كيلوبايت'));
 if(form.inert)return;
 form.inert=true;
 let encoded;
 try{encoded=await new Promise((ok,no)=>{let r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=no;r.readAsDataURL(f)})}
 finally{form.inert=false}
 if(!form.isConnected||!modal.open||!S)return;
 Object.assign(body,{op:'file-add',type:f.type,name:f.name,data:encoded})
 }else if(form.id==='percent')Object.assign(body,{op:'progress',progress:+data.progress});
 else Object.assign(body,{op:'comment',text:data.text});
 if(await mutate(body))details(task(t.id))
}
async function change(el){
 const {change:k,id,n}=el.dataset,t=task(id);
 if(el.form?.id==='change'&&el.name==='lane'){el.form.querySelector('[type=submit]').disabled=el.value===lane(task(el.form.dataset.id));return}
 if(el.form?.id==='filterForm')return previewFilters();
 if(k==='view')return navigate(el.value);
 if(k==='sort'){sort=el.value;page=0;return render()}
 if(k==='board'){if(view!=='reports')reset();project=el.value;return navigate(view==='projects'?'board':view)}
 if(k==='pick'||k==='all'){for(const x of k==='pick'?[el]:$$('[data-change="pick"]:not(:disabled)'))el.checked?selected.add(x.dataset.id):selected.delete(x.dataset.id);return render()}
 if(k==='progress')return mutate({op:'progress',targets:targets([t]),progress:+el.value});
 if(bridge&&k==='status'&&!t.native_task&&el.value==='completed')return finishTask(t);
 if(k==='status')return mutate({op:'move',targets:targets([t]),status:el.value});
 if(k==='check')return saveCheck(el,t,+n);
}
root.addEventListener('click',e=>{
 const el=e.target.closest('[data-do]');
 if(!el)return;
 if(resolveRecovery){
   if(['checkSave','retrySave','close'].includes(el.dataset.do))resolveRecovery(el.dataset.do==='retrySave');
   return
 }
 if(loading)return;
 const opener=!modal.open&&app.contains(el);
 click(el).catch(failure);
 if(opener)focusId=modal.open?el:null
});
root.addEventListener('change',e=>{if(!loading)change(e.target).catch(failure)});
root.addEventListener('submit',e=>{e.preventDefault();if(!loading)submitForm(e.target).catch(failure)});
root.addEventListener('input',e=>{
 if(e.target.form?.id==='editor')e.target.form.querySelector('#templateStatus').textContent='';
 if(e.target.id==='search'){q=e.target.value;const idx=e.target.selectionStart;page=0;selected.clear();render();$('#search').focus();$('#search').setSelectionRange(idx,idx)}
 if(e.target.name==='find')$$('.picks label').forEach(x=>x.hidden=!x.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
 else if(e.target.closest('dialog form'))dirty=true
});
modal.addEventListener('cancel',e=>{e.preventDefault();if(resolveRecovery)resolveRecovery(false);else closeModal()});
root.addEventListener('keydown',boardKeys);
root.addEventListener('focusin',e=>{
 if(!e.target.matches('#kanban .card'))return;
 const old=e.target.closest('.column').querySelector('.card[tabindex="0"]');
 if(old&&old!==e.target)old.tabIndex=-1;
 e.target.tabIndex=0;
});
root.addEventListener('dragstart',e=>{if(e.target.tagName==='IMG'&&!e.target.closest('.card'))return e.preventDefault();dragged=task(e.target.closest('.card')?.dataset.id);if(!dragged?.operate)return e.preventDefault();e.dataTransfer.setData('text/plain',dragged.id)});
root.addEventListener('dragover',e=>{if(dragged&&e.target.closest('.column'))e.preventDefault()});
root.addEventListener('drop',e=>{const col=e.target.closest('.column');if(!col||!dragged)return;e.preventDefault();let idx=[...col.querySelectorAll('.card')].filter(x=>x.dataset.id!==dragged.id&&x.getBoundingClientRect().top+x.offsetHeight/2<e.clientY).length;move(dragged,col.dataset.lane,idx).catch(failure);dragged=null});
root.addEventListener('dragend',()=>dragged=null);
listen(window,'offline',()=>message(tr('Offline · edits need a connection','دون اتصال · التعديل يتطلب الاتصال')));
// Do not reuse sensitive data from a cached history entry.
listen(window,'pagehide',()=>{revision++;S=null;resolveRecovery?.(false);modal.replaceChildren();app.replaceChildren()});
listen(window,'pageshow',e=>{if(e.persisted)location.reload()});
listen(document,'visibilitychange',()=>{if(!document.hidden&&S)requestSync()});
const poll=setInterval(async()=>{
 if(!S||document.hidden||(loading&&!resolveRecovery)||syncing)return;
 try{if(busy())await call('me');else requestSync()}catch(e){failure(e)}
},60000);
const ready=boot().then(()=>{
 if(bridge?.live()&&S&&new URL(location.href).searchParams.get('taskTools')==='1'){
  const url=new URL(location.href);url.searchParams.delete('taskTools');history.replaceState(history.state,'',url);
  toolsPanel();
 }
});
return {
 ready,refresh:requestSync,native:id=>!!task(id)?.native_task,
 legacyChecklist(id,changed){
  const t=task(id);
  if(!t||t.native_task||!Array.isArray(t.checklist)||!bridge?.actions(id).edit)return null;
  return {...checklistEditor(t.checklist,changed),version:t.updated_at};
 },
 open(id){
  const t=task(id);
  if(!t||!bridge?.live()||dirty||loading)return false;
  details(t);return true;
 },
 destroy(){
  revision++;S=null;resolveRecovery?.(false);lifecycle.abort();clearInterval(poll);clearTimeout(notice);
  updates?.close();modal.close();root.replaceChildren();
 }
};
}
if(document.currentScript?.src && new URL(document.currentScript.src).pathname.endsWith('/tm2/workspace.js'))mountTaskWorkspace();
