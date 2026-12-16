import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CalendarDays, Coffee, Eye, FileSpreadsheet, FileText, Printer, Grid2X2, History, List, LockKeyhole,
  Palette, PartyPopper, Pencil, Plus, ReceiptText, RefreshCw, ScanLine, Search, Trash2, X} from 'lucide-react';
import {watchExpenses} from './expense-sync.mjs';
import {preparePhoto,scanPhoto} from './invoice-scan.mjs';
import {departments, departmentName, today} from './invoice.mjs';
import {Overview,State,Actions,Decision,Timeline} from './expense-review.jsx';
import {ledger, report, employee, between, vocabulary, states, sources, awaiting} from './invoice-ledger.mjs';
import {resetPrint} from './expense-pages.mjs';
import {deliverReport} from './expense-reports.mjs';
import './expenses.css';
import {Custody,CashForm,cashTitle} from './expense-custody.jsx';

const sar = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const money = n => sar.format(n/100);
const empty = {search:'',from:'',to:'',dept:'',person:'',status:'',source:''};
const types = ['image/png','image/jpeg','image/webp'];

function Dialog({title,close,t,busy,children,error}) {
  const ref = useRef(null);
  useEffect(()=>{
    const dialog = ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy) close();}}>
    <header><h2>{title}</h2><button disabled={busy} aria-label={t('Close','إغلاق')} onClick={close}><X/></button></header>
    {error && <p role="alert">{error}</p>}
    {children}
  </dialog>;
}

function Expenses({client,lang,actor}) {
  const ar = lang==='ar', t = (en,arabic)=>ar?arabic:en;
  const [data,setData] = useState(null), [modal,show] = useState(null);
  const [filters,filter] = useState(empty), [list,setList] = useState(false);
  const [error,fail] = useState(''), [busy,setBusy] = useState(false), [notice,say] = useState('');
  const file = useRef(null), active = useRef(false), token = useRef(0);
  const [sync,setSync]=useState('periodic'), [delta,setDelta]=useState(null);
  const last=useRef(null), seq=useRef(0), scanner=useRef(null);
  const manager = data?.manager;
  const custody=data?.custody;
  const control=custody?.role==='management';
  const locked=r=>custody?.frozen.includes(r.id);
  const canReview=r=>manager && !locked(r) && (!custody || actor!==r.owner);
  const words=vocabulary(t);
  const formatDay = value=>new Date(value+'T12:00:00Z').toLocaleDateString(ar?'ar-SA-u-ca-gregory':'en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
  const labels = {
    date:t('Date','التاريخ'),item:t('Item','الصنف'),dept:t('Department','القسم'),
    expense:t('Expense','المصروف'),handed:t('Handed amount','المبلغ المسلّم'),remaining:t('Remaining','المتبقي'),
    export:t('Reports','التقارير'),scan:t('Scan invoice','مسح فاتورة'),manual:t('Enter manually','إدخال يدوي'),
    edit:t('Edit invoice','تعديل الفاتورة'),remove:t('Delete','حذف'),view:t('View invoice','عرض الفاتورة'),
    funds:t('Add funds','تسجيل مبلغ مسلّم'),history:t('Funds history','سجل المبالغ المسلّمة'),from:t('From','من'),to:t('To','إلى'),
    retry:t('Try again','إعادة المحاولة'),all:t('All departments','جميع الأقسام'),currency:t('SAR','ر.س')
  };
  const deptName = d=>departmentName(d,t);
  const options = departments.map(d=><option key={d} value={d}>{deptName(d)}</option>);
  const invalid = t('Choose an end date on or after the start date.','اختر تاريخ نهاية لا يسبق تاريخ البداية.');
  const retry = t('Could not complete this action. Refresh and check your access.','تعذر إكمال الإجراء. حدّث الصفحة وتحقق من صلاحياتك.');
  const close = ()=>{ scanner.current?.abort(); scanner.current=null; token.current++; show(null);fail(''); };
  const open = (type,row={},rest={})=>{ close();say('');show({type,row,key:crypto.randomUUID(),...rest}); };
  const rpc = async (name,args={})=>{
    const {data:result,error:err} = await client.rpc('expense_'+name,{actor,...args});
    if (err || !active.current) throw err || Error();
    return result;
  };
  const load = async (background=false)=>{
    const request=++seq.current;
    try {
      const next=ledger(await rpc('overview'),actor);
      if (!active.current) return null;
      if (request!==seq.current) return background?null:next;
      const prior=last.current;
      if(prior?.manager && !next.manager) {close();filter(empty);setDelta(null);resetPrint();}
      if(next.manager && prior?.manager && prior.available!==next.available) {
        const known=new Set(prior.rows.map(r=>r.id));
        const adds=next.rows.filter(r=>r.source==='cash'&&r.status==='pending'&&!known.has(r.id));
        const label=adds.length===1 && prior.available-next.available===adds[0].amount
          ? t('New cash reservation · ','حجز نقدي جديد · ')+adds[0].item
          : t('Available cash updated','تم تحديث الرصيد المتاح');
        setDelta({label,before:prior.available});
      }
      last.current=next;
      setData(next);
      return next;
    } catch(err) {
      if(request!==seq.current || !active.current) return null;
      if(background && (!err?.code || err.code==='PGRST000')) {
        setSync('offline');
        return null;
      }
      last.current=null;setDelta(null);setData(null);close();fail(retry);
      return null;
    }
  };
  useEffect(()=>{
    active.current=true;
    load();
    return ()=>{active.current=false;token.current++;seq.current++;scanner.current?.abort();};
  },[]);
  useEffect(()=>{
    if(!data) return;
    let mode='periodic';
    return watchExpenses(client,actor,async()=>{
      if(await load(true)) setSync(mode);
    },value=>{mode=value;setSync(value);});
  },[Boolean(data),actor,client]);
  useEffect(()=>{
    if(!delta) return;
    const timer=setTimeout(()=>setDelta(null),14000);
    return ()=>clearTimeout(timer);
  },[delta]);
  async function scan(event) {
    const image=event.target.files[0];
    event.target.value='';
    if(!image) return;
    open('scan');
    const id=token.current;
    const controller=new AbortController();
    scanner.current=controller;
    let photo;
    try {photo=await preparePhoto(image);}
    catch {
      if(id===token.current) open('invalid');
      return;
    }
    if(id!==token.current) return;
    const {src,mime,canvas}=photo;
    let fields={},failed=false;
    try {
      fields=await scanPhoto(canvas,controller.signal,progress=>{
        if(id===token.current) show(m=>({...m,progress}));
      });
    } catch { failed=true; }
    if(id!==token.current) return;
    const partial=Boolean(fields.date||fields.expense||fields.item);
    open(partial?'invoice':failed?'unavailable':'unclear',
      {day:fields.date,item:fields.item,amount:fields.expense,department:fields.department,mime},{src});
  }
  async function view(row) {
    open('view',row);
    if (!row.mime) return;
    const id=token.current;
    try {
      const result=await rpc('image',{entry_id:row.id});
      if (!types.includes(result?.mime)) throw Error();
      if (id===token.current) show(m=>({...m,src:'data:'+result.mime+';base64,'+result.image}));
    } catch {
      if (id===token.current) {close();fail(retry);await load();}
    }
  }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const format=event.nativeEvent.submitter?.value || 'xlsx';
    const values=Object.fromEntries(new FormData(event.currentTarget));
    const {type,row,src} = modal;
    setBusy(true);fail('');
    try {
      if (type==='export') {
        if(values.from>values.to) return fail(invalid);
        const fresh=await load();
        if (!fresh) return;
        const book=report(window.XLSX,fresh,values.from,values.to,t);
        if(!book) return fail(t('No records in this date range.','لا توجد سجلات في هذه الفترة.'));
        await deliverReport({X:window.XLSX,book,format,from:values.from,to:values.to,t,ar,active:()=>active.current});
        close();
        return;
      }
      if (values.item!==undefined && !values.item.trim()) return fail(t('Enter an item.','أدخل الصنف.'));
      const payload={...values};
      if (type==='invoice' || type==='funds') payload.key=modal.key;
      if (row.id) Object.assign(payload,{id:row.id,revision:row.revision});
      if (type==='invoice' && src) Object.assign(payload,{mime:row.mime,image:src.split(',')[1]});
      if(type==='custody') {
        Object.assign(payload,{key:modal.key,week:row.week,version:row.version,expected:row.expected});
        if(row.op==='send') Object.assign(payload,{recipient:row.account,flow:row.flow});
      }
      await rpc('transition',{operation:type==='custody'?row.op:type,payload});
      close();filter(empty);
      say(type==='remove'?t('Entry deleted.','تم حذف السجل.'):t('Saved.','تم الحفظ.'));
      await load();
    } catch(err) {
      const issues={
        INSUFFICIENT_CASH:t('Not enough available cash. Check the sender or invoice owner’s balance.','الرصيد المتاح غير كافٍ. تحقق من رصيد المرسل أو صاحب الفاتورة.'),
        SECOND_REVIEWER:t('Another reviewer must handle your invoice.','يجب أن يراجع فاتورتك شخص آخر.'),
        WEEK_LOCKED:t('This period is locked. Choose an open date.','الفترة مقفلة. اختر تاريخاً متاحاً.'),
        WEEK_OPEN:t('Wait until Saturday ends in Riyadh.','انتظر حتى نهاية يوم السبت بتوقيت الرياض.'),
        COUNT_NOTE:t('Explain the difference before submitting the count.','وضّح فرق الجرد قبل الحفظ.'),
        RESERVE_COUNT:t('The reserve count differs from the ledger. Reconcile before closing.','رصيد الإدارة لا يطابق الجرد. طابق الرصيد قبل الإقفال.'),
        UNRESOLVED:t('Resolve pending items and verify cash counts before closing.','أكمل العمليات المعلقة وتحقق من الجرد قبل الإقفال.')
      };
      if(Object.hasOwn(issues,err?.message)) fail(issues[err.message]);
      else if(type==='export') fail(t('Could not prepare the report. Try again or choose a shorter period.','تعذر إعداد التقرير. حاول مجددًا أو اختر فترة أقصر.'));
      else if (err?.code==='23505') fail(t('This receipt or submission is already recorded. Refresh and check existing invoices.','سُجل هذا الإيصال أو الطلب من قبل. حدّث الصفحة وتحقق من الفواتير.'));
      else if (err?.code==='23514') fail(t('Check the date and required fields, then try again.','تحقق من التاريخ والحقول المطلوبة ثم أعد المحاولة.'));
      else if (err?.code==='42501') {close();setData(null);fail(retry);}
      else if (err?.code==='P0002') {close();await load();fail(t('This entry changed. Review the latest version.','تغيّر هذا السجل. راجع النسخة الحالية.'));}
      else fail(retry);
    } finally {setBusy(false);}
  }
  const title = {...words,void:t('Void entry','إلغاء القيد'),invoice:t('New invoice','فاتورة جديدة'),edit:labels.edit,export:labels.export,
    remove:t('Delete this entry?','حذف هذا السجل؟'),history:labels.history,view:labels.view,funds:labels.funds,
    unavailable:t('Scanner unavailable','الماسح غير متاح'),
    unclear:t('Invoice needs manual entry','تحتاج الفاتورة إلى إدخال يدوي'),
    scan:t('Reading invoice…','جارٍ قراءة الفاتورة…'),invalid:t('Choose another image','اختر صورة أخرى')};
  const currency = n=><bdi dir="ltr">{money(n)} <small>{labels.currency}</small></bdi>;
  const privateValue = <span className="ex-private"><LockKeyhole/>{t('Private','خاص')}</span>;
  const amounts = r=>{
    const wallet=custody?.wallets.find(w=>w.holder===r.owner);
    if(custody && r.source==='cash' && wallet && !locked(r)) return <div className="ex-amounts">
      <div><span>{t('Received to date','إجمالي المستلم')}</span><strong>{currency(Math.round(wallet.received*100))}</strong></div>
      <div><span>{labels.expense}</span><strong className="ex-red">{currency(r.amount)}</strong></div>
      <div><span>{t('Available now','المتاح الآن')}</span><strong className="ex-green">{currency(Math.round(wallet.available*100))}</strong></div>
    </div>;
    return <div className="ex-amounts">
    <div><span>{labels.handed}</span><strong>{manager?currency(r.handed):privateValue}</strong></div>
    <div><span>{labels.expense}</span><strong className="ex-red">{currency(r.amount)}</strong></div>
    <div><span>{labels.remaining}</span><strong className={r.remaining<0?'ex-red':'ex-green'}>{manager?currency(r.remaining):privateValue}</strong></div>
  </div>;
  };
  if (!data) return <section className="ex-page"><h1>{t('Expenses','المصروفات')}</h1>
    {error?<><p role="alert">{error}</p><button onClick={()=>{fail('');load();}}>{labels.retry}</button></>:<p role="status">{t('Loading…','جارٍ التحميل…')}</p>}</section>;
  const invoices = data.rows.filter(r=>r.kind==='invoice').reverse();
  const funds = data.rows.filter(r=>r.kind==='funds').reverse();
  const people = new Map(invoices.map(r=>[r.owner,employee(r)]));
  const rangeError = filters.from && filters.to && filters.from>filters.to;
  const filtered = invoices.filter(r=>between(r,filters.from,filters.to) && (!filters.dept||r.department===filters.dept)
    && (!filters.status || (filters.status==='awaiting'?awaiting(r):r.status===filters.status))
    && (!filters.source || r.source===filters.source)
    && (!filters.person||r.owner===filters.person)
    && (r.item+' '+employee(r)).toLowerCase().includes(filters.search.trim().toLowerCase()));
  const field = key=>({value:filters[key],onChange:e=>filter({...filters,[key]:e.target.value})});
  const {type,row,src} = modal || {};
  const isFunds = type==='funds';
  const choose = ()=>file.current.click();
  const submitButton = label=><button type="submit" className={type==='remove'?'ex-delete':'ex-blue'} disabled={busy}>{busy?'…':label}</button>;
  const removeButton = r=><button title={labels.remove} aria-label={labels.remove} className="ex-red" onClick={()=>open('remove',r)}><Trash2/></button>;
  return <section className="ex-page" dir={ar?'rtl':'ltr'}>
    <header>
      <div><h1>{t('Expenses','المصروفات')}</h1><p>{custody?.role==='custodian'?t('My cash and invoices','عهدتي وفواتيري'):manager?t('Company invoices and running balance','فواتير الشركة والرصيد الجاري'):t('Scan, review and manage your invoices','امسح فواتيرك وراجعها وأدرها')}</p></div>
      <div className="ex-actions">
        <button onClick={()=>open('export')}><FileSpreadsheet className="ex-green"/>{labels.export}</button>
        <button onClick={()=>open('invoice')}><Plus/>{labels.manual}</button>
        <button className="ex-blue" onClick={choose}><ScanLine/>{labels.scan}</button>
        <input hidden type="file" ref={file} accept={types.join(',')} onChange={scan}/>
      </div>
    </header>
    {custody && <Custody {...{data,actor,open,t,currency,busy,formatDay}}/>}
    {manager && <section className="ex-balance">
      <Overview {...{data,t,currency,labels,sync,delta}}/>
      <div className="ex-actions"><button onClick={()=>open('history')}><History/>{labels.history}</button>
      {(!custody||control)&&<button onClick={()=>open('funds')}><Plus/>{labels.funds}</button>}</div>
    </section>}
    <div className="ex-filters">
      <div className="ex-range">
      <label className="ex-search"><Search/><input type="search" placeholder={t('Search invoices','بحث في الفواتير')} aria-label={t('Search invoices','بحث في الفواتير')} {...field('search')}/></label>
      <label>{labels.from}<input type="date" {...field('from')}/></label>
      <label>{labels.to}<input type="date" {...field('to')}/></label>
      </div>
      <div className={manager?'ex-options ex-team':'ex-options'}>
      <select aria-label={labels.dept} {...field('dept')}><option value="">{labels.all}</option>{options}</select>
      <select aria-label={words.status} {...field('status')}><option value="">{t('All statuses','جميع الحالات')}</option>
        {[...states,'awaiting'].map(s=><option key={s} value={s}>{words[s]}</option>)}</select>
      <select aria-label={words.source} {...field('source')}><option value="">{t('All sources','مصادر الدفع')}</option>
        {sources.map(s=><option key={s} value={s}>{words[s]}</option>)}</select>
      {manager && <select aria-label={t('Employee','الموظف')} {...field('person')}><option value="">{t('All employees','جميع الموظفين')}</option>
        {[...people].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>}
      <div className="ex-tools">
      {Object.values(filters).some(Boolean) && <button onClick={()=>filter(empty)}>{t('Clear','مسح')}</button>}
      <button aria-label={t('Refresh','تحديث')} disabled={busy} onClick={async()=>{setBusy(true);fail('');say('');await load();setBusy(false);}}><RefreshCw/></button>
      </div></div>
    </div>
    {rangeError && <p role="alert">{invalid}</p>}
    {!modal && error && <p role="alert">{error}</p>}
    <header><div><h2>{t('Invoices','الفواتير')} <small>{filtered.length}</small></h2>
    {custody && manager?<p>{t('Cash invoices show current personal balances. Earlier records retain their company figures.','تعرض فواتير العهدة الأرصدة الفردية الحالية وتحتفظ السجلات السابقة بأرقام الشركة.')}</p>:manager && <p>{t('The top card includes cash reservations. Invoice cards show posted balances only.','تتضمن البطاقة العلوية الحجوزات النقدية. تعرض بطاقات الفواتير الرصيد المقيّد فقط.')}</p>}</div>
    <div className="ex-actions"><span role="status">{notice}</span>
    <button aria-pressed={!list} aria-label={t('Cards','بطاقات')} onClick={()=>setList(false)}><Grid2X2/></button>
    <button aria-pressed={list} aria-label={t('List','قائمة')} onClick={()=>setList(true)}><List/></button></div></header>
    {!filtered.length && !rangeError && <div className="ex-empty"><ReceiptText/><h3>{invoices.length?t('No matching invoices','لا توجد نتائج'):t('No invoices yet','لا توجد فواتير بعد')}</h3>
      {!invoices.length && <p>{t('Scan a receipt or enter the invoice manually.','امسح الإيصال أو أدخل الفاتورة يدويًا.')}</p>}</div>}
    <div className={list?'ex-grid ex-list':'ex-grid'}>
      {filtered.map(r=>{
        const index=departments.indexOf(r.department), Icon=[Palette,PartyPopper,Coffee][index];
        return <article key={r.id}>
          <header><span className={'ex-icon ex-i'+index}><Icon/></span>
            <div><span>{labels.item}</span><h3>{r.item}</h3>{manager && <p>{employee(r)}</p>}</div>
          </header>
          <State row={r} t={t}/>
          <div className="ex-meta">
            <div><span>{labels.date}</span><b><CalendarDays/>{formatDay(r.day)}</b></div>
            <label>{labels.dept}{r.status==='pending'&&!locked(r)?<select value={r.department} onChange={e=>open('edit',{...r,department:e.target.value})}>{options}</select>:<b>{deptName(r.department)}</b>}</label>
          </div>
          {amounts(r)}
          <footer><button className="ex-link" onClick={()=>view(r)}><Eye/>{canReview(r) && (r.status==='pending'||awaiting(r))?t('Review invoice','مراجعة الفاتورة'):labels.view}</button>
            {locked(r)&&<span>{t('Locked','مقفل')}</span>}
            {r.status==='pending' && !locked(r) && <><button title={labels.edit} aria-label={labels.edit} onClick={()=>open('edit',r)}><Pencil/></button>{removeButton(r)}</>}
          </footer>
        </article>;
      })}
    </div>
    {modal && <Dialog key={type} title={type==='custody'?cashTitle(row,t):title[type]} {...{close,t,busy,error}}>
      {type==='custody'&&<CashForm {...{row,t,currency,busy,submit,formatDay}}/>}
      {type==='scan' && <><progress value={modal.progress} max="1"/><p>{t('Reading on this device. Review the fields before saving.','تتم القراءة على جهازك. راجع الحقول قبل الحفظ.')}</p></>}
      {(['unclear','invalid','unavailable'].includes(type)) && <>
        <p>{type==='invalid'?t('Use a JPG, PNG or WebP photo up to 20 MB.','استخدم صورة JPG أو PNG أو WebP بحجم لا يزيد عن ٢٠ ميغابايت.'):
          type==='unavailable'?t('The scanner could not start or timed out. Retry with a connection or enter the details below.','تعذّر تشغيل الماسح أو انتهت المهلة. أعد المحاولة مع اتصال بالإنترنت أو أدخل البيانات يدويًا.'):
          t('We could not read all invoice details. Enter them manually or try a clearer photo.','تعذرت قراءة كل التفاصيل. أدخلها يدويًا أو اختر صورة أوضح.')}</p>
        <footer><button onClick={choose}>{labels.retry}</button><button className="ex-blue" onClick={()=>open('invoice',row,{src})}>{labels.manual}</button></footer>
      </>}
      {type==='history' && manager && <>
        {!funds.length && <p>{t('No funds recorded.','لم تُسجل مبالغ بعد.')}</p>}
        {funds.map(r=><footer key={r.id}><div>{formatDay(r.day)} · {r.item}</div><strong>{currency(r.amount)}</strong>{r.status==='void'?<span>{words.void} · {r.history?.at(-1)?.note}</span>:(!custody||(control&&canReview(r)&&!custody.linked.includes(r.id)))&&<button onClick={()=>open('void',r)}>{title.void}</button>}</footer>)}
      </>}
      {type==='view' && <>
        <h3>{row.item}</h3><p>{formatDay(row.day)} · {deptName(row.department)} · {employee(row)}</p>
        <State {...{row,t}}/>
        {amounts(row)}
        {row.posted && <p>{t('Cash posting','تاريخ القيد النقدي')} · {formatDay(row.posted)}{row.reversed?' · '+words.void+' '+formatDay(row.reversed):''}</p>}
        {row.mime ? src?<img src={src} alt={labels.view}/>:<progress/>:<p>{t('Manual entry without an image','إدخال يدوي بدون صورة')}</p>}
        <Timeline {...{row,t,ar,currency}}/>
        {manager&&custody&&actor===row.owner&&row.status==='pending'&&<p>{t('Another reviewer must approve your invoice.','يجب أن يعتمد فاتورتك مراجع آخر.')}</p>}
        {canReview(row) && <Actions {...{row,t,open}} reimburse={!custody||control} busy={busy||Boolean(row.mime&&!src)}/>}
      </>}
      {['approve','reject','reimburse','void'].includes(type) && <Decision {...{row,type,t,currency,busy,submit}}/>}
      {type==='remove' && <form onSubmit={submit}>
        <p>{row.item} · {formatDay(row.day)} · {currency(row.amount)}</p>
        <p>{t('This removes the pending invoice and releases any cash reservation.','سيتم حذف الفاتورة المعلقة وتحرير أي مبلغ محجوز.')}</p>
        <footer><button type="button" disabled={busy} onClick={close}>{t('Cancel','إلغاء')}</button>{submitButton(labels.remove)}</footer>
      </form>}
      {type==='export' && <form className="ex-report" onSubmit={submit}>
        <p>{manager?t('Invoices and cash movements use the dates below. Cash now shows the current balance across all dates.','الفواتير وحركات العهدة حسب الفترة. تعرض العهدة الآن الرصيد الحالي لكل التواريخ.'):t('Your invoices across all departments.','فواتيرك من جميع الأقسام.')}</p>
        <div className="ex-form">
          <label>{labels.from}<input type="date" name="from" required defaultValue={row.from||filters.from||data.rows[0]?.day||custody?.week||today()}/></label>
          <label>{labels.to}<input type="date" name="to" required defaultValue={row.to||filters.to||today()}/></label>
        </div>
        <footer>
          <button type="submit" value="xlsx" disabled={busy}><FileSpreadsheet/>{t('Excel','إكسل')}</button>
          <button type="submit" value="pdf" disabled={busy}><FileText/>{t('Download PDF','تنزيل PDF')}</button>
          <button type="submit" value="print" disabled={busy}><Printer/>{t('Print','طباعة')}</button>
        </footer>
        {busy && <p role="status">{t('Preparing report…','جارٍ إعداد التقرير…')}</p>}
      </form>}
      {['invoice','edit','funds'].includes(type) && <form onSubmit={submit}>
        {src && <><img src={src} alt={labels.view}/>
          {(!row.day||!row.amount||!row.item) && <p className="ex-hint">{t('Complete the missing fields','أكمل الحقول الناقصة')} · {[!row.day&&labels.date,!row.item&&labels.item,!row.amount&&labels.expense].filter(Boolean).join(' · ')}</p>}
          <p>{t('Review the scanned fields. Use the final total including VAT and discounts.','راجع الحقول واستخدم الإجمالي النهائي بعد الخصم وشامل الضريبة.')}</p></>}
        {isFunds && <p>{custody?t('Record new cash kept by management. Use Hand Money to send cash to the custodian.','سجّل النقد الجديد لدى الإدارة. استخدم تسليم مبلغ لإرساله إلى مسؤول العهدة.'):t('This adds to the shared balance. Funds count before invoices on the same date.','يضاف المبلغ إلى رصيد الشركة قبل فواتير اليوم نفسه.')}</p>}
        <div className="ex-form">
          <label>{labels.date}<input required type="date" min="2000-01-01" max={today()} name="day" defaultValue={row.day||(src?'':today())}/></label>
          <label>{isFunds?t('Reference','المرجع'):labels.item}<input required maxLength={160} name="item" defaultValue={row.item}/></label>
          {!isFunds && <label>{labels.dept}<select name="department" required defaultValue={row.department||''}><option value="">{t('Choose…','اختر…')}</option>{options}</select></label>}
          {!isFunds && <label>{words.source}<select name="source" required defaultValue={row.source||(custody&&['recipient','custodian'].includes(custody.role)?'cash':'')}>
            <option value="">{t('Choose…','اختر…')}</option>{sources.map(s=><option key={s} value={s}>{words[s]}</option>)}</select></label>}
          <label>{isFunds?labels.handed:labels.expense} ({labels.currency})<input required type="number" inputMode="decimal" min="0.01" step="0.01" max="99999999.99" name="amount" defaultValue={row.id?row.amount/100:row.amount}/></label>
        </div>
        {!isFunds && !src && <p>{t('Expense is the final invoice total, including VAT and discounts.','المصروف هو إجمالي الفاتورة النهائي بعد الخصم وشامل الضريبة.')}</p>}
        {!isFunds && <p>{custody?t('Company funds deducts the invoice total from the owner’s available cash immediately. Personal funds require reimbursement.','تُخصم فاتورة العهدة من رصيد صاحبها المتاح فوراً. تتطلب المصروفات الشخصية تعويضاً.'):t('Company funds reserves the invoice total on submission. Choose Personal funds for reimbursement.','عند اختيار عهدة الشركة يُحجز مبلغ الفاتورة عند الإرسال. اختر مال شخصي إذا كنت تحتاج إلى تعويض.')}</p>}
        <footer>{submitButton(type==='invoice'?t('Submit for review','إرسال للمراجعة'):t('Save','حفظ'))}</footer>
      </form>}
    </Dialog>}
  </section>;
}

let root;
export function reset() {
  resetPrint();
  root?.unmount();
  root=null;
}
export function mount(node,client,lang,actor) {
  reset();
  if (!node) return;
  root=createRoot(node);
  root.render(<Expenses {...{client,lang,actor}}/>);
}
