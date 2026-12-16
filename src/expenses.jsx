import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CalendarDays, Coffee, Eye, FileSpreadsheet, Grid2X2, History, List, LockKeyhole,
  Palette, PartyPopper, Pencil, Plus, ReceiptText, RefreshCw, ScanLine, Search, Trash2, X} from 'lucide-react';
import {departments, parseInvoice, today} from './invoice.mjs';
import {Overview,State,Actions,Decision,Timeline} from './expense-review.jsx';
import {ledger, report, employee, between, vocabulary, states, sources, awaiting} from './invoice-ledger.mjs';
import './expenses.css';

const sar = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const money = n => sar.format(n/100);
const empty = {search:'',from:'',to:'',dept:'',person:'',status:'',source:''};
const types = ['image/png','image/jpeg','image/webp'];
const read = file => new Promise((resolve,reject)=>{
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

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
  const manager = data?.manager;
  const words=vocabulary(t);
  const formatDay = value=>new Date(value+'T12:00:00Z').toLocaleDateString(ar?'ar-SA-u-ca-gregory':'en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
  const labels = {
    date:t('Date','التاريخ'),item:t('Item','الصنف'),dept:t('Department','القسم'),
    expense:t('Expense','المصروف'),handed:t('Handed amount','المبلغ المسلّم'),remaining:t('Remaining','المتبقي'),
    export:t('Export Excel','تصدير إكسل'),scan:t('Scan invoice','مسح فاتورة'),manual:t('Enter manually','إدخال يدوي'),
    edit:t('Edit invoice','تعديل الفاتورة'),remove:t('Delete','حذف'),view:t('View invoice','عرض الفاتورة'),
    funds:t('Add funds','تسجيل مبلغ مسلّم'),history:t('Funds history','سجل المبالغ المسلّمة'),from:t('From','من'),to:t('To','إلى'),
    retry:t('Try again','إعادة المحاولة'),all:t('All departments','جميع الأقسام'),currency:t('SAR','ر.س')
  };
  const deptName = d=>ar?['الفن','الحفلات','ركن القهوة'][departments.indexOf(d)]:d;
  const options = departments.map(d=><option key={d} value={d}>{deptName(d)}</option>);
  const invalid = t('Choose an end date on or after the start date.','اختر تاريخ نهاية لا يسبق تاريخ البداية.');
  const retry = t('Could not complete this action. Refresh and check your access.','تعذر إكمال الإجراء. حدّث الصفحة وتحقق من صلاحياتك.');
  const close = ()=>{ token.current++; show(null);fail(''); };
  const open = (type,row={},rest={})=>{ close();say('');show({type,row,key:crypto.randomUUID(),...rest}); };
  const rpc = async (name,args={})=>{
    const {data:result,error:err} = await client.rpc('expense_'+name,{actor,...args});
    if (err || !active.current) throw err || Error();
    return result;
  };
  const load = async ()=>{
    try {
      const next = ledger(await rpc('overview'));
      setData(next);
      return next;
    } catch(err) {
      setData(null);close();fail(retry);
      return null;
    }
  };
  useEffect(()=>{
    active.current=true;
    load();
    return ()=>{active.current=false;token.current++;};
  },[]);
  async function scan(event) {
    const image = event.target.files[0];
    event.target.value='';
    if (!image) return;
    if (!types.includes(image.type) || image.size>5242880 || !image.size) {
      open('invalid'); return;
    }
    open('scan');
    const id = token.current;
    let src;
    try {
      src=await read(image);
      if (id!==token.current) return;
      const check = new Image();
      check.src=src;
      await check.decode();
    } catch {
      if (id===token.current) open('invalid');
      return;
    }
    if (id!==token.current) return;
    let fields={};
    try {
      const result = await window.EmployeeDocumentRecognition.extract(image,{onProgress:({progress})=>{
        if (id===token.current) show(m=>({...m,progress}));
      }});
      fields=parseInvoice(result.text);
    } catch { /* Keep the original image available for manual entry. */ }
    if (id!==token.current) return;
    open(fields.date && fields.expense && fields.item ? 'invoice':'unclear',
      {day:fields.date,item:fields.item,amount:fields.expense,department:fields.department,mime:image.type},{src});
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
    const values=Object.fromEntries(new FormData(event.currentTarget));
    const {type,row,src} = modal;
    setBusy(true);fail('');
    try {
      if (type==='export') {
        if(values.from>values.to) return fail(invalid);
        const fresh=await load();
        if (!fresh) return;
        const book=report(window.XLSX,fresh,values.from,values.to,t);
        if(!book) return fail(t('No invoices in this date range.','لا توجد فواتير في هذه الفترة.'));
        window.XLSX.writeFile(book,'Expenses_'+values.from+'_'+values.to+'.xlsx');
        close();
        return;
      }
      if (values.item!==undefined && !values.item.trim()) return fail(t('Enter an item.','أدخل الصنف.'));
      const payload={...values};
      if (type==='invoice' || type==='funds') payload.key=modal.key;
      if (row.id) Object.assign(payload,{id:row.id,revision:row.revision});
      if (type==='invoice' && src) Object.assign(payload,{mime:row.mime,image:src.split(',')[1]});
      await rpc('transition',{operation:type,payload});
      close();filter(empty);
      say(type==='remove'?t('Entry deleted.','تم حذف السجل.'):t('Saved.','تم الحفظ.'));
      await load();
    } catch(err) {
      if (err?.code==='23505') fail(t('This receipt or submission is already recorded. Refresh and check existing invoices.','سُجل هذا الإيصال أو الطلب من قبل. حدّث الصفحة وتحقق من الفواتير.'));
      else if (err?.code==='23514') fail(t('Check the date and required fields, then try again.','تحقق من التاريخ والحقول المطلوبة ثم أعد المحاولة.'));
      else if (err?.code==='42501') {close();setData(null);fail(retry);}
      else if (err?.code==='P0002') {close();await load();fail(t('This entry changed. Review the latest version.','تغيّر هذا السجل. راجع النسخة الحالية.'));}
      else fail(retry);
    } finally {setBusy(false);}
  }
  const title = {...words,void:t('Void entry','إلغاء القيد'),invoice:t('New invoice','فاتورة جديدة'),edit:labels.edit,export:labels.export,
    remove:t('Delete this entry?','حذف هذا السجل؟'),history:labels.history,view:labels.view,funds:labels.funds,
    unclear:t('Invoice needs manual entry','تحتاج الفاتورة إلى إدخال يدوي'),
    scan:t('Reading invoice…','جارٍ قراءة الفاتورة…'),invalid:t('Choose another image','اختر صورة أخرى')};
  const currency = n=><bdi dir="ltr">{money(n)} <small>{labels.currency}</small></bdi>;
  const privateValue = <span className="ex-private"><LockKeyhole/>{t('Private','خاص')}</span>;
  const amounts = r=><div className="ex-amounts">
    <div><span>{labels.handed}</span><strong>{manager?currency(r.handed):privateValue}</strong></div>
    <div><span>{labels.expense}</span><strong className="ex-red">{currency(r.amount)}</strong></div>
    <div><span>{labels.remaining}</span><strong className={r.remaining<0?'ex-red':'ex-green'}>{manager?currency(r.remaining):privateValue}</strong></div>
  </div>;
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
      <div><h1>{t('Expenses','المصروفات')}</h1><p>{manager?t('Company invoices and running balance','فواتير الشركة والرصيد الجاري'):t('Scan, review and manage your invoices','امسح فواتيرك وراجعها وأدرها')}</p></div>
      <div className="ex-actions">
        <button onClick={()=>open('export')}><FileSpreadsheet className="ex-green"/>{labels.export}</button>
        <button onClick={()=>open('invoice')}><Plus/>{labels.manual}</button>
        <button className="ex-blue" onClick={choose}><ScanLine/>{labels.scan}</button>
        <input hidden type="file" ref={file} accept={types.join(',')} onChange={scan}/>
      </div>
    </header>
    {manager && <section className="ex-balance">
      <Overview {...{data,t,currency,labels}}/>
      <div className="ex-actions"><button onClick={()=>open('history')}><History/>{labels.history}</button>
      <button onClick={()=>open('funds')}><Plus/>{labels.funds}</button></div>
    </section>}
    <div className="ex-filters">
      <label className="ex-search"><Search/><input type="search" placeholder={t('Search invoices','بحث في الفواتير')} aria-label={t('Search invoices','بحث في الفواتير')} {...field('search')}/></label>
      <label>{labels.from}<input type="date" {...field('from')}/></label>
      <label>{labels.to}<input type="date" {...field('to')}/></label>
      <select aria-label={labels.dept} {...field('dept')}><option value="">{labels.all}</option>{options}</select>
      <select aria-label={words.status} {...field('status')}><option value="">{t('All statuses','جميع الحالات')}</option>
        {[...states,'awaiting'].map(s=><option key={s} value={s}>{words[s]}</option>)}</select>
      <select aria-label={words.source} {...field('source')}><option value="">{t('All sources','مصادر الدفع')}</option>
        {sources.map(s=><option key={s} value={s}>{words[s]}</option>)}</select>
      {manager && <select aria-label={t('Employee','الموظف')} {...field('person')}><option value="">{t('All employees','جميع الموظفين')}</option>
        {[...people].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>}
      {Object.values(filters).some(Boolean) && <button onClick={()=>filter(empty)}>{t('Clear','مسح')}</button>}
      <button aria-label={t('Refresh','تحديث')} disabled={busy} onClick={async()=>{setBusy(true);fail('');say('');await load();setBusy(false);}}><RefreshCw/></button>
    </div>
    {rangeError && <p role="alert">{invalid}</p>}
    {!modal && error && <p role="alert">{error}</p>}
    <header><div><h2>{t('Invoices','الفواتير')} <small>{filtered.length}</small></h2>
    {manager && <p>{t('Cash balances follow posting dates. Unposted invoices show the balance on the invoice date.','الأرصدة حسب تاريخ القيد، وللفواتير غير المقيّدة حسب تاريخ الفاتورة.')}</p>}</div>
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
            <label>{labels.dept}{r.status==='pending'?<select value={r.department} onChange={e=>open('edit',{...r,department:e.target.value})}>{options}</select>:<b>{deptName(r.department)}</b>}</label>
          </div>
          {amounts(r)}
          <footer><button className="ex-link" onClick={()=>view(r)}><Eye/>{manager && (r.status==='pending'||awaiting(r))?t('Review invoice','مراجعة الفاتورة'):labels.view}</button>
            {r.status==='pending' && <><button title={labels.edit} aria-label={labels.edit} onClick={()=>open('edit',r)}><Pencil/></button>{removeButton(r)}</>}
          </footer>
        </article>;
      })}
    </div>
    {modal && <Dialog key={type} title={title[type]} {...{close,t,busy,error}}>
      {type==='scan' && <><progress value={modal.progress} max="1"/><p>{t('Reading on this device. Review the fields before saving.','تتم القراءة على جهازك. راجع الحقول قبل الحفظ.')}</p></>}
      {(type==='unclear'||type==='invalid') && <>
        <p>{type==='invalid'?t('Use a JPG, PNG or WebP image up to 5 MB.','استخدم صورة JPG أو PNG أو WebP بحجم لا يزيد عن ٥ ميغابايت.'):
          t('We could not read all invoice details. Enter them manually or try a clearer photo.','تعذرت قراءة كل التفاصيل. أدخلها يدويًا أو اختر صورة أوضح.')}</p>
        <footer><button onClick={choose}>{labels.retry}</button><button className="ex-blue" onClick={()=>open('invoice',row,{src})}>{labels.manual}</button></footer>
      </>}
      {type==='history' && manager && <>
        {!funds.length && <p>{t('No funds recorded.','لم تُسجل مبالغ بعد.')}</p>}
        {funds.map(r=><footer key={r.id}><div>{formatDay(r.day)} · {r.item}</div><strong>{currency(r.amount)}</strong>{r.status==='void'?<span>{words.void} · {r.history?.at(-1)?.note}</span>:<button onClick={()=>open('void',r)}>{title.void}</button>}</footer>)}
      </>}
      {type==='view' && <>
        <h3>{row.item}</h3><p>{formatDay(row.day)} · {deptName(row.department)} · {employee(row)}</p>
        <State {...{row,t}}/>
        {amounts(row)}
        {row.posted && <p>{t('Cash posting','تاريخ القيد النقدي')} · {formatDay(row.posted)}{row.reversed?' · '+words.void+' '+formatDay(row.reversed):''}</p>}
        {row.mime ? src?<img src={src} alt={labels.view}/>:<progress/>:<p>{t('Manual entry without an image','إدخال يدوي بدون صورة')}</p>}
        <Timeline {...{row,t,ar,currency}}/>
        {manager && <Actions {...{row,t,open}} busy={busy||Boolean(row.mime&&!src)}/>}
      </>}
      {['approve','reject','reimburse','void'].includes(type) && <Decision {...{row,type,t,currency,busy,submit}}/>}
      {type==='remove' && <form onSubmit={submit}>
        <p>{row.item} · {formatDay(row.day)} · {currency(row.amount)}</p>
        <p>{t('This removes the pending invoice. No cash has been deducted.','سيتم حذف الفاتورة المعلقة دون تغيير الرصيد.')}</p>
        <footer><button type="button" disabled={busy} onClick={close}>{t('Cancel','إلغاء')}</button>{submitButton(labels.remove)}</footer>
      </form>}
      {type==='export' && <form onSubmit={submit}>
        <p>{manager?t('All employees and departments. Invoices use invoice dates and the cash sheet uses posting dates.','جميع الموظفين والأقسام. الفواتير حسب تاريخ الفاتورة والعهدة حسب تاريخ القيد.'):t('Your invoices across all departments.','فواتيرك من جميع الأقسام.')}</p>
        <div className="ex-form">
          <label>{labels.from}<input type="date" name="from" required defaultValue={filters.from||data.rows[0]?.day||today()}/></label>
          <label>{labels.to}<input type="date" name="to" required defaultValue={filters.to||today()}/></label>
        </div><footer>{submitButton(labels.export)}</footer>
      </form>}
      {['invoice','edit','funds'].includes(type) && <form onSubmit={submit}>
        {src && <><img src={src} alt={labels.view}/><p>{t('Review the scanned fields. Use the final total including VAT and discounts.','راجع الحقول واستخدم الإجمالي النهائي بعد الخصم وشامل الضريبة.')}</p></>}
        {isFunds && <p>{t('This adds to the shared balance. Funds count before invoices on the same date.','يضاف المبلغ إلى رصيد الشركة قبل فواتير اليوم نفسه.')}</p>}
        <div className="ex-form">
          <label>{labels.date}<input required type="date" min="2000-01-01" max={today()} name="day" defaultValue={row.day||(src?'':today())}/></label>
          <label>{isFunds?t('Reference','المرجع'):labels.item}<input required maxLength={160} name="item" defaultValue={row.item}/></label>
          {!isFunds && <label>{labels.dept}<select name="department" required defaultValue={row.department||''}><option value="">{t('Choose…','اختر…')}</option>{options}</select></label>}
          {!isFunds && <label>{words.source}<select name="source" required defaultValue={row.source||''}>
            <option value="">{t('Choose…','اختر…')}</option>{sources.map(s=><option key={s} value={s}>{words[s]}</option>)}</select></label>}
          <label>{isFunds?labels.handed:labels.expense} ({labels.currency})<input required type="number" inputMode="decimal" min="0.01" step="0.01" max="99999999.99" name="amount" defaultValue={row.id?row.amount/100:row.amount}/></label>
        </div>
        {!isFunds && !src && <p>{t('Expense is the final invoice total, including VAT and discounts.','المصروف هو إجمالي الفاتورة النهائي بعد الخصم وشامل الضريبة.')}</p>}
        {!isFunds && <p>{t('Select Personal funds if you paid out of pocket and need reimbursement.','اختر مال شخصي إذا دفعت من حسابك وتحتاج إلى تعويض.')}</p>}
        <footer>{submitButton(type==='invoice'?t('Submit for review','إرسال للمراجعة'):t('Save','حفظ'))}</footer>
      </form>}
    </Dialog>}
  </section>;
}

let root;
export function reset() {
  root?.unmount();
  root=null;
}
export function mount(node,client,lang,actor) {
  reset();
  if (!node) return;
  root=createRoot(node);
  root.render(<Expenses {...{client,lang,actor}}/>);
}
