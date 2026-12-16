import React,{useState} from 'react';
import {ArrowUpRight,ArrowDownLeft,Wallet,Undo2,CalendarDays,Check,History,LockKeyhole,Send} from 'lucide-react';
import {cents} from './invoice.mjs';
import {transferLabels,mq} from './invoice-ledger.mjs';
import './expense-custody.css';

const titles=t=>({
  send:t('Hand Money','تسليم مبلغ'),back:t('Return Money','إرجاع مبلغ'),
  accept:t('Approve receipt','تأكيد الاستلام'),decline:t('Reject handover','رفض التسليم'),
  cancel:t('Cancel handover','إلغاء التسليم'),count:t('Confirm cash','تأكيد النقد'),
  close:t('Close week','إقفال الأسبوع'),reopen:t('Reopen week','إعادة فتح الأسبوع')
});
export const cashTitle=(row,t)=>titles(t)[row.op==='send' && ['return','deposit'].includes(row.flow)?'back':row.op];

export function Custody({data,actor,open,t,currency,busy,formatDay}) {
  const c=data.custody, cash=n=>currency(cents(n)), names=transferLabels(t);
  const control=c.role==='management', manager=data.manager;
  const mine=c.wallets.find(w=>w.holder===actor);
  const reserve=c.wallets.find(w=>!w.holder);
  const wallet=control?reserve:mine;
  const incoming=c.records.filter(h=>h.recipient===actor&&h.status==='pending');
  const personal=c.role==='custodian';
  const sender=h=>[h.fromName||c.targets.find(x=>x.account===h.sender)?.person,mq(h.fromCode)].filter(Boolean).join(' · ');
  const issuers=new Map();
  if(personal) for(const h of c.records) {
    if(h.recipient===actor && h.flow==='issue' && h.status==='accepted') issuers.set(h.sender,sender(h));
  }
  const outgoing=c.records.filter(h=>h.sender===actor&&h.status==='pending');
  const counts=c.counts.filter(b=>b.holder), own=counts.find(b=>b.holder===actor);
  const reserveCount=c.counts.find(b=>!b.holder)?.balance||0;
  const pending=counts.filter(b=>!b.confirmed).length;
  const action=(op,row={})=>open('custody',{...row,op,week:c.week,end:c.end,version:c.version});
  const history=h=><div className="ec-line" key={h.id}>
    <div><bdi dir="ltr">{personal&&h.recipient===actor?sender(h):mq(h.fromCode)} → {mq(h.toCode)}</bdi>
      <p>{formatDay(h.day)} · {h.fresh?t('New management cash','نقد جديد من الإدارة'):names[h.flow]} · {names[h.status]}{h.resolved?' · '+formatDay(h.resolved):''}</p>
      {h.note && <p>{h.note}</p>}{h.reason&&<p>{h.reason}</p>}</div>
    <strong>{cash(h.amount)}</strong>
    {h.sender===actor&&h.status==='pending'&&<button disabled={busy} onClick={()=>action('cancel',h)}>{t('Cancel','إلغاء')}</button>}
  </div>;
  const direction=f=>['return','deposit'].includes(f);
  const totals=wallet?[
    [t('Received','المستلم'),wallet.received],[t('Handed out','المسلّم'),wallet.distributed],
    ...(personal?[]:[[t('Spent','المصروف'),wallet.spent],[t('Reserved','المحجوز'),wallet.reserved]]),
    [personal?t('Remaining','المتبقي'):t('Available','المتاح'),wallet.available]
  ]:[];
  const balanceRows=rows=>rows.map(b=><div key={b.holder||'reserve'} className="ec-line">
    <b>{b.holder?mq(b.code):t('Management','الإدارة')}</b>
    <span>{cash(b.balance)}</span>
    {b.holder&&<span className={b.confirmed?'ex-green':''}>{b.confirmed?t('Confirmed','مؤكد'):b.counted==null?t('Awaiting count','بانتظار الجرد'):t('Counted','الجرد')} {!b.confirmed&&b.counted!=null&&cash(b.counted)}</span>}
    {b.note&&<p>{b.note}</p>}
  </div>);
  return <div className="ec-panel">
    {incoming.map(h=><section className="ec-request" key={h.id}>
      <div><h3><ArrowDownLeft/> {t('Confirm cash from','تأكيد استلام النقد من')} <bdi>{personal?sender(h):mq(h.fromCode)}</bdi></h3>
      <p>{formatDay(h.day)} · {t('Approve only after you receive the cash.','أكد فقط بعد استلام المبلغ فعلياً.')}</p>
      {h.note&&<p>{h.note}</p>}</div>
      <strong>{cash(h.amount)}</strong>
      <div className="ex-actions">
        <button className="ex-red" disabled={busy} onClick={()=>action('decline',h)}>{t('Reject','رفض')}</button>
        <button className="ex-blue" disabled={busy} onClick={()=>action('accept',h)}><Check/>{t('Approve','موافقة')}</button>
      </div>
    </section>)}
    {wallet && (control||['custodian','recipient'].includes(c.role)||Number(wallet.received)>0) &&
      <section className="ec-wallet">
        <header><h2><Wallet/>{control?t('Management reserve','رصيد الإدارة'):t('My cash','عهدتي')}</h2>
          <span>{t('Current balance · All weeks','الرصيد الحالي · جميع الأسابيع')}</span></header>
        <div className={personal?'ec-stats ec-personal':'ec-stats'}>{totals.map(([label,value])=><div key={label}><span>{label}</span><strong>{cash(value)}</strong></div>)}</div>
        {personal?<div className="ec-issuers">
          <span>{t('Received from','استلمت من')}</span>
          {issuers.size?[...issuers].map(([id,name])=><bdi key={id}>{name}</bdi>):<span>{t('No confirmed receipts yet','لا توجد مبالغ مستلمة بعد')}</span>}
          {Number(wallet.reserved)>0&&<p>{t('Remaining excludes pending handovers and cash invoices.','المتبقي لا يشمل مبالغ التسليمات وفواتير العهدة المعلّقة.')}</p>}
        </div>:<p>{t('Balances carry forward. Reserved cash includes pending handovers and cash invoices.','تُرحّل الأرصدة. يشمل المحجوز التسليمات وفواتير العهدة المعلقة.')}</p>}
        {c.targets.length>0&&<div className="ec-targets">{c.targets.map(x=>{
          const back=direction(x.flow);
          return <div key={x.account}>
            <div><bdi>{mq(x.code)}</bdi><p>{x.person}</p></div>
            <button className={back?'':'ex-blue'} disabled={busy} onClick={()=>action('send',{...x,limit:wallet.available})}>
              {back?<Undo2/>:<ArrowUpRight/>}{titles(t)[back?'back':'send']}</button>
          </div>;
        })}</div>}
        {outgoing.map(history)}
      </section>}
    <div className="ec-tools">
      <details><summary><History/>{t('Handovers','التسليمات')} · {c.records.length}</summary>
        {!c.records.length&&<p>{t('No handovers yet.','لا توجد تسليمات بعد.')}</p>}
        {c.records.filter(h=>h.sender!==actor||h.status!=='pending').map(history)}
        {outgoing.length>0&&<p>{t('Pending requests you sent appear above.','تظهر طلباتك المرسلة المعلّقة أعلاه.')}</p>}
      </details>
      {manager&&<details><summary><Wallet/>{t('Cash by employee','عهد الموظفين')}</summary>
        {c.wallets.filter(w=>w.holder).map(w=><div className="ec-line" key={w.holder}>
          <div><bdi>{mq(w.code)}</bdi> {w.person}
            <p>{t('Received','المستلم')} {cash(w.received)} · {t('Handed out','المسلّم')} {cash(w.distributed)}</p>
            <p>{t('Spent','المصروف')} {cash(w.spent)} · {t('Reserved','المحجوز')} {cash(w.reserved)}</p></div>
          <div>{t('Available','المتاح')} <strong>{cash(w.available)}</strong></div>
        </div>)}
        <div className="ec-line"><b>{t('Management reserve','رصيد الإدارة')}</b>{cash(reserve.available)}</div>
      </details>}
      {(manager||own)&&<details className="ec-week" open={c.due}>
        <summary><CalendarDays/>{t('Weekly closing','الإقفال الأسبوعي')} · {formatDay(c.end)}</summary>
        <p>{formatDay(c.week)} – {formatDay(c.end)} · {t('Sunday to Saturday, Riyadh time','الأحد إلى السبت بتوقيت الرياض')}</p>
        {!c.due&&<p>{t('Confirm closing cash after Saturday ends.','أكّد رصيد الإقفال بعد نهاية السبت.')}</p>}
        {manager&&<p>{t('Unresolved items','عمليات معلقة')} · {c.blocked} &nbsp; {t('Unconfirmed counts','أرصدة غير مؤكدة')} · {pending}</p>}
        {balanceRows(c.counts)}
        <div className="ex-actions">
          {c.due&&own&&<button onClick={()=>action('count',{expected:own.balance})}>{titles(t).count}</button>}
          {control&&c.due&&<button className="ex-blue" disabled={busy||Boolean(pending||c.blocked)} onClick={()=>action('close',{expected:reserveCount})}><LockKeyhole/>{titles(t).close}</button>}
          {manager&&<button onClick={()=>open('export',{from:c.week,to:c.end})}>{t('Week report','تقرير الأسبوع')}</button>}
        </div>
        {c.closed?.map(h=><details key={h.id}>
          <summary>{formatDay(h.week)} · {mq(h.byCode)} · {h.reopened_at?t('Reopened','أعيد فتحه'):t('Closed','مقفل')}</summary>
          {h.reason&&<p>{h.reason}</p>}{balanceRows(h.balances)}
          <div className="ex-actions">
            <button onClick={()=>open('export',{from:h.week,to:new Date(Date.parse(h.week)+6*86400000).toISOString().slice(0,10)})}>{t('Week report','تقرير الأسبوع')}</button>
            {control&& !h.reopened_at && Date.parse(h.week)+7*86400000===Date.parse(c.week)&&
              <button onClick={()=>action('reopen',{id:h.id,previous:h.week})}>{titles(t).reopen}</button>}
          </div>
        </details>)}
      </details>}
    </div>
  </div>;
}
export function CashForm({row,t,currency,busy,submit,formatDay}) {
  const {op,flow}=row;
  const [fresh,setFresh]=useState(flow==='issue' && cents(row.limit)===0);
  const send=op==='send', counting=op==='count'||op==='close';
  const reason=op==='decline'||op==='reopen';
  const cash=n=>currency(cents(n));
  return <form onSubmit={submit} className="ec-form">
    {send&&<>
      <h3>{t('To','إلى')} <bdi>{mq(row.code)}</bdi> · {row.person}</h3>
      <p>{t('This records a physical handover. The recipient must confirm receipt.','هذا تسجيل لتسليم نقدي ويتطلب تأكيد المستلم.')}</p>
      {flow==='issue'&&<label>{t('Cash source','مصدر النقد')}
        <select name="fresh" value={String(fresh)} onChange={e=>setFresh(e.target.value==='true')}>
          <option value="false">{t('Existing management reserve','الرصيد الحالي للإدارة')}</option>
          <option value="true">{t('New cash from management','مبلغ جديد من الإدارة')}</option>
        </select></label>}
      {fresh?<p>{t('Only use this for new money. Approval increases company cash.','للنقد الجديد فقط. تزيد الموافقة رصيد الشركة.')}</p>:
        <p>{t('Available to send','المتاح للتسليم')} · {cash(row.limit)}</p>}
    </>}
    {row.sender&&<><h3><bdi dir="ltr">{row.fromName?row.fromName+' · ':''}{mq(row.fromCode)} → {mq(row.toCode)}</bdi> · {cash(row.amount)}</h3>
      <p>{row.fresh?t('New cash from management','مبلغ جديد من الإدارة'):transferLabels(t)[row.flow]} · {formatDay(row.day)}</p>
      {row.note&&<p>{row.note}</p>}
      {op==='accept'&&<label className="ex-confirm"><input type="checkbox" required/>{t('I physically received the full amount.','استلمت المبلغ بالكامل فعلياً.')}</label>}
      {op==='cancel'&&<p>{t('Cancel only if the cash has not changed hands.','ألغِ الطلب فقط إذا لم يتم تسليم النقد.')}</p>}
    </>}
    {counting&&<><h3>{formatDay(row.week)} – {formatDay(row.end)}</h3>
      <p>{op==='close'?t('Management reserve at close','رصيد الإدارة عند الإقفال'):t('Your cash at close','عهدتك عند الإقفال')} · {cash(row.expected)}</p>
      {op==='close'&&<p>{t('Verify all balances. Closing locks the week and carries cash forward.','تحقق من جميع الأرصدة. يقفل الأسبوع وتُرحّل العهدة.')}</p>}
    </>}
    {op==='reopen'&&<p>{t('Reopen the week starting','إعادة فتح الأسبوع الذي يبدأ في')} {formatDay(row.previous)}. {t('The previous closing is kept in history.','سيُحفظ الإقفال السابق في السجل.')}</p>}
    {(send||counting)&&<label>{send?t('Amount (SAR)','المبلغ (ر.س)'):t('Physical cash at week end (SAR)','النقد الفعلي في نهاية الأسبوع (ر.س)')}
      <input name="amount" type="number" inputMode="decimal" required min={send?'0.01':'0'} max={send&&!fresh?row.limit:send?'99999999.99':'9999999999.99'} step="0.01"/>
    </label>}
    {(send||reason||op==='count')&&<label>{reason?t('Reason','السبب'):op==='count'?t('Explain any difference','وضّح أي فرق'):t('Notes (optional)','ملاحظات (اختياري)')}
      <input name="note" maxLength={240} required={reason}/></label>}
    <footer><button disabled={busy} className={reason?'ex-delete':'ex-blue'} type="submit">
      {send?<><Send/>{t('Send','إرسال')}</>:titles(t)[op]}</button></footer>
  </form>;
}
