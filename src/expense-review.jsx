import React from 'react';
import {AlertTriangle, Check, Undo2, X} from 'lucide-react';
import {awaiting,vocabulary} from './invoice-ledger.mjs';

export function Overview({data,t,currency,labels}) {
  return <div className="ex-overview">
    {[[labels.handed,data.handed],[t('Approved expenses','المصروفات المعتمدة'),data.approved],
      [t('Pending review','قيد المراجعة'),data.pending],
      [t('Awaiting reimbursement','بانتظار التعويض'),data.reimbursements],
      [labels.remaining,data.remaining]].map(([name,value],index)=>
      <div key={name}><span>{name}</span><strong className={index===4?(value<0?'ex-red':'ex-green'):''}>{currency(value)}</strong></div>)}
    <p>{t('Cash spent','المصروف النقدي')} {currency(data.spent)} · {t('Company card','بطاقة الشركة')} {currency(data.cards)}</p>
  </div>;
}

export function State({row,t}) {
  const words=vocabulary(t);
  return <div className="ex-state">
    <span data-state={row.status}>{awaiting(row)?words.awaiting:words[row.status]}</span>
    <span>{words[row.source]}</span>
    {row.similar && <span data-state="pending"><AlertTriangle/>{t('Similar invoice','فاتورة مشابهة')}</span>}
  </div>;
}

export function Timeline({row,t,ar,currency}) {
  const words=vocabulary(t);
  if(!row.history?.length) return null;
  return <details className="ex-timeline" open>
    <summary>{t('Activity','سجل العمليات')}</summary>
    {row.history.map((event,i)=><div key={i}>
      <b>{words[event.action]} · {event.by}</b>
      <small>{new Date(event.at).toLocaleString(ar?'ar-SA-u-ca-gregory':'en-GB',{timeZone:'Asia/Riyadh',dateStyle:'medium',timeStyle:'short'})}</small>
      {event.note && <p>{event.note}</p>}
      {event.details && <p>{event.details.day} · {event.details.item} · {event.details.department} {words[event.details.source]} · {currency(Math.round(event.details.amount*100))}</p>}
    </div>)}
  </details>;
}

export function Actions({row,t,open,busy}) {
  const words=vocabulary(t);
  return <footer>
    {row.status==='pending' && <>
      <button disabled={busy} className="ex-red" onClick={()=>open('reject',row)}><X/>{words.reject}</button>
      <button disabled={busy} className="ex-blue" onClick={()=>open('approve',row)}><Check/>{words.approve}</button>
    </>}
    {['approved','reimbursed'].includes(row.status) &&
      <button disabled={busy} onClick={()=>open('void',row)}><Undo2/>{t('Void entry','إلغاء القيد')}</button>}
    {awaiting(row) && <button className="ex-blue" disabled={busy} onClick={()=>open('reimburse',row)}>{words.reimburse}</button>}
  </footer>;
}

export function Decision({type,row,t,currency,submit,busy}) {
  const words=vocabulary(t);
  const approve={
    cash:t('Approval deducts this amount from company cash today.','سيخصم هذا المبلغ من عهدة الشركة اليوم عند الاعتماد.'),
    personal:t('Approval leaves reimbursement pending. Record the payment separately after the employee receives it.','سيبقى التعويض معلقاً. سجّل الدفع بعد استلام الموظف المبلغ.'),
    card:t('This purchase will be recorded against the company card. Cash stays unchanged.','تسجل هذه العملية على بطاقة الشركة دون تغيير العهدة.')
  };
  const message={
    approve:approve[row.source],
    reject:t('The employee will see your reason. No cash will be deducted.','سيرى الموظف سبب الرفض ولن يتم خصم المبلغ.'),
    reimburse:t('Confirm only after the employee has received cash. This records the payment and deducts it from the balance. It does not transfer money.','أكد بعد استلام الموظف المبلغ نقدًا. يتم تسجيل الدفع وخصم المبلغ من العهدة دون تحويل أموال.'),
    void:row.posted ? (row.kind==='funds'?
      t('This reverses the funds added and reduces the balance today.','سيتم عكس مبلغ العهدة وتخفيض الرصيد اليوم.'):
      t('Confirm the cash was returned or never spent. This restores the amount today and preserves the original entry.','تأكد من إعادة النقد أو عدم صرفه. سيعود المبلغ إلى الرصيد اليوم مع حفظ القيد الأصلي.')):
      t('This cancels the approval and preserves the record.','سيتم إلغاء الاعتماد مع حفظ السجل.')
  };
  const action=type==='void'?t('Void entry','إلغاء القيد'):words[type];
  return <form onSubmit={submit}>
    <h3>{row.item} · {currency(row.amount)}</h3>
    <p>{row.employee} · {row.day} · {words[row.source]}</p>
    <p>{message[type]}</p>
    {type!=='approve' && <label>{type==='reimburse'?t('Payment reference (visible to employee)','مرجع الدفع (يظهر للموظف)'):t('Reason','السبب')}
      <input name="note" required maxLength={240} pattern=".*\S.*"/></label>}
    {type==='approve' && row.similar && <label className="ex-confirm"><input type="checkbox" required/>
      {t('I checked the similar invoice and confirmed this is a separate purchase.','راجعت الفاتورة المشابهة وتأكدت من أن هذا شراء منفصل.')}</label>}
    <footer><button type="submit" disabled={busy} className={['reject','void'].includes(type)?'ex-delete':'ex-blue'}>{action}</button></footer>
  </form>;
}
