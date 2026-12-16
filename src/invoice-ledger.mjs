import {cents,departmentName} from './invoice.mjs';

export const sources = ['cash','personal','card'];
export const states = ['pending','approved','reimbursed','rejected','void'];
export function vocabulary(t) {
  return {
    cash:t('Company funds','عهدة الشركة'),personal:t('Personal funds','مال شخصي'),card:t('Company card','بطاقة الشركة'),
    pending:t('Pending','قيد المراجعة'),approved:t('Approved','معتمد'),reimbursed:t('Reimbursed','تم التعويض'),
    rejected:t('Rejected','مرفوض'),void:t('Voided','ملغى'),awaiting:t('Awaiting reimbursement','بانتظار التعويض'),
    status:t('Status','الحالة'),source:t('Payment source','مصدر الدفع'),
    approve:t('Approve','اعتماد'),reject:t('Reject','رفض'),reimburse:t('Confirm reimbursement','تأكيد التعويض'),
    invoice:t('Submitted','تم التقديم'),edit:t('Edited','تم التعديل'),funds:t('Funds added','تمت إضافة العهدة')
  };
}
export const awaiting = r => r.status==='approved' && r.source==='personal';

// Keep the invoice register on invoice dates and the cash book on actual posting dates.
// Reversals never erase the original posting, including across report periods.
export function ledger({manager,entries,custody},actor) {
  // Bound older responses during rollout before creating any UI or export data.
  if(custody?.role==='custodian') {
    manager=false;
    entries=entries.filter(r=>r.kind==='invoice' && r.owner===actor);
    custody={...custody,closed:[],linked:[],blocked:null,version:null,
      wallets:custody.wallets.filter(w=>w.holder===actor),
      counts:custody.counts.filter(w=>w.holder===actor),
      records:custody.records.filter(h=>h.sender===actor||h.recipient===actor)};
  }
  const rows = entries.map(r=>({...r,amount:cents(r.amount)}));
  const events = [];
  let reserved=0, pending=0, reimbursements=0, approved=0, cards=0, handed=0, spent=0;
  const counts=new Map();
  const key=r=>[r.day,r.amount,r.item.trim().toLowerCase()].join('|');
  for (const r of rows) {
    if (r.kind==='invoice') {
      if (r.status==='pending') {
        pending+=r.amount;
        if (manager && r.source==='cash') reserved+=r.amount;
      }
      if (awaiting(r)) reimbursements+=r.amount;
      if (['approved','reimbursed'].includes(r.status)) {
        approved+=r.amount;
        if (r.source==='card') cards+=r.amount;
      }
      if (!['rejected','void'].includes(r.status)) counts.set(key(r),(counts.get(key(r))||0)+1);
    }
    if (!manager) continue;
    const credit=r.kind==='funds';
    if (r.posted) events.push({row:r,day:r.posted,delta:credit?r.amount:-r.amount,order:credit?0:1});
    if (r.reversed) events.push({row:r,day:r.reversed,delta:credit?-r.amount:r.amount,order:2});
    if (!r.posted) events.push({row:r,day:r.day,delta:0,order:3});
  }
  events.sort((a,b)=>a.day.localeCompare(b.day)||a.order-b.order);
  for (const event of events) {
    if (event.row.kind==='funds') handed+=event.delta;
    else spent-=event.delta;
    event.remaining=handed-spent;
    event.row.handed=handed;
    event.row.remaining=event.remaining;
  }
  for (const r of rows) r.similar=counts.get(key(r))>1 && r.status==='pending';
  const available=handed-spent-reserved;
  const level=!handed && !spent && !reserved ? 'empty' : available*10<handed?'critical':available*10<handed*3?'low':'healthy';
  return {manager,custody,rows,reserved,available,level,movements:events.filter(e=>e.delta),handed,spent,remaining:handed-spent,
    pending,reimbursements,approved,cards};
}

export const mq=code=>'MQ-'+String(code).padStart(2,'0');
export const transferLabels=t=>({
  issue:t('Management issue','تسليم الإدارة'),allocate:t('Handover','تسليم'),return:t('Return','إرجاع'),deposit:t('To management','إرجاع للإدارة'),
  accepted:t('Received','مستلم'),declined:t('Rejected','مرفوض'),pending:t('Pending','معلّق'),cancelled:t('Cancelled','ملغى')
});
export const employee = row => [row.code != null ? 'MQ-'+String(row.code).padStart(2,'0') : '',row.employee].filter(Boolean).join(' · ');
export const between = (row,from,to) => (!from || row.day >= from) && (!to || row.day <= to);

export function report(X, data, from, to, t) {
  const book = X.utils.book_new();
  const words=vocabulary(t);
  const cash=data.movements.filter(r=>between(r,from,to));
  const period = data.rows.filter(r => between(r,from,to));
  const invoices = period.filter(r => r.kind === 'invoice');
  const c=data.custody;
  const transfers=c?.records.filter(h=>between(h,from,to)||(h.resolved&&between({day:h.resolved},from,to)))||[];
  const closed=c?.closed?.filter(h=>!h.reopened_at&&between({day:new Date(Date.parse(h.week)+6*86400000).toISOString().slice(0,10)},from,to))||[];
  if (!invoices.length && !cash.length && !transfers.length && !closed.length && !(data.manager&&c&&from===c.week&&to===c.end)) return null;
  const amount = n => n/100;
  const day = r => Date.parse(r.day)/86400000 + 25569;
  const date = t('Date','التاريخ'), item = t('Item','الصنف'), expense = t('Expense (SAR)','المصروف (ر.س)');
  const remaining = t('Posted balance (SAR)','الرصيد المقيّد (ر.س)');
  const add = (name, rows, widths, moneyStart) => {
    const sheet = X.utils.aoa_to_sheet(rows);
    sheet['!cols'] = widths.map(wch => ({wch}));
    for (let r=1;r<rows.length;r++) {
      const cell = c => sheet[X.utils.encode_cell({r,c})];
      if (cell(0)?.t==='n') cell(0).z='yyyy-mm-dd';
      for(let c=moneyStart;c<widths.length;c++) if(cell(c)?.t==='n') cell(c).z='#,##0.00;[Red]-#,##0.00;0.00';
    }
    X.utils.book_append_sheet(book,sheet,name);
  };
  const all = data.manager;
  const header = [date,item,t('Department','القسم'),t('Employee','الموظف'),words.source,words.status,
    expense,t('Approved (SAR)','المعتمد (ر.س)')];
  if (all) header.push(t('Handed to date (SAR)','المسلّم حتى التاريخ'),remaining);
  const rows = invoices.map(r=>[day(r),r.item,departmentName(r.department,t),employee(r),words[r.source],awaiting(r)?words.awaiting:words[r.status],
    amount(r.amount),['approved','reimbursed'].includes(r.status)?amount(r.amount):0,...(all?[amount(r.handed),amount(r.remaining)]:[])]);
  const sum=invoices.filter(r=>['approved','reimbursed'].includes(r.status)).reduce((s,r)=>s+r.amount,0);
  rows.push([null,t('Approved total','إجمالي المعتمد'),null,null,null,null,null,amount(sum)]);
  add(t('Invoices','الفواتير'),[header,...rows],[15,38,20,34,23,30,19,20,...(all?[26,22]:[])],6);
  if (all) {
    const opening = data.movements.filter(r=>r.day<from).at(-1)?.remaining || 0;
    add(t('Company balance','رصيد الشركة'),[
      [t('Posting date','تاريخ القيد'),item,t('Cash in (SAR)','إيداع'),t('Cash out (SAR)','صرف'),remaining],
      [null,t('Opening balance','الرصيد الافتتاحي'),null,null,amount(opening)],
      ...cash.map(e=>[day(e),(e.order===2?t('Reversal · ','عكس قيد · '):'')+e.row.item,
        e.delta>0?amount(e.delta):null,e.delta<0?amount(-e.delta):null,amount(e.remaining)]),
      [null,t('Closing balance','الرصيد الختامي'),null,null,amount(cash.at(-1)?.remaining??opening)]
    ],[17,38,24,20,22],2);
    add(t('Cash now','العهدة الآن'),[
      [t('Current company cash · all dates','رصيد الشركة الحالي · كل التواريخ'),t('Amount (SAR)','المبلغ (ر.س)')],
      [t('Handed amount','المبلغ المسلّم'),amount(data.handed)],
      [t('Cash spent','المصروف النقدي'),amount(data.spent)],
      [t('Pending cash invoices','فواتير نقدية معلقة'),amount(data.reserved)],
      [t('Available now','المتاح الآن'),amount(data.available)]
    ],[42,22],1);
  }
  if(transfers.length) {
    const names=transferLabels(t);
    add(t('Cash handovers','تسليم العهدة'),[
      [t('Sent','الإرسال'),t('From','من'),t('To','إلى'),t('Type','النوع'),words.status,t('Decision date','تاريخ القرار'),t('Amount (SAR)','المبلغ (ر.س)')],
      ...transfers.map(h=>[day(h),mq(h.fromCode),mq(h.toCode),names[h.flow],names[h.status],h.resolved||'',Number(h.amount)]),
      [null,t('Requests','الطلبات'),String(transfers.length)]
    ],[16,18,16,24,20,19,21],6);
  }
  const snapshots=closed.map(h=>({week:h.week,balances:h.balances,state:t('Closed','مقفل')}));
  if(data.manager&&c&&from<=c.week&&to>=c.end) snapshots.unshift({week:c.week,balances:c.counts,state:t('Open','مفتوح')});
  if(snapshots.length) add(t('Weekly closing','الإقفال الأسبوعي'),[
    [t('Week of','بداية الأسبوع'),words.status,t('Holder','المستلم'),t('Confirmed','تم التأكيد'),t('Counted (SAR)','الجرد (ر.س)'),remaining],
    ...snapshots.flatMap(h=>h.balances.map(b=>[day({day:h.week}),h.state,b.holder?mq(b.code):t('Management','الإدارة'),
      b.holder?(b.confirmed?t('Yes','نعم'):t('No','لا')):'—',b.counted??null,Number(b.balance)])),
    [null,t('Weeks','الأسابيع'),String(snapshots.length)]
  ],[16,18,22,18,24,24],4);
  return book;
}
