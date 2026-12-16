import {cents} from './invoice.mjs';

// Entries arrive in invoice-date order. Same-day handovers precede spending.
// Always compute before filtering so the opening balance includes earlier activity.
export function ledger({manager,entries}) {
  let handed = 0, spent = 0;
  const rows = entries.map(entry => {
    const amount = cents(entry.amount);
    if (entry.kind === 'funds') handed += amount;
    else spent += amount;
    return {...entry, amount, handed, remaining:handed-spent};
  });
  return {manager, rows, handed, spent, remaining:handed-spent};
}

export const employee = row => [row.code != null ? 'MQ-'+String(row.code).padStart(2,'0') : '',row.employee].filter(Boolean).join(' · ');
export const between = (row,from,to) => (!from || row.day >= from) && (!to || row.day <= to);

export function report(X, data, from, to, t) {
  const book = X.utils.book_new();
  const period = data.rows.filter(r => between(r,from,to));
  const invoices = period.filter(r => r.kind === 'invoice');
  if (!invoices.length) return null;
  const amount = n => n/100;
  const day = r => Date.parse(r.day)/86400000 + 25569;
  const date = t('Date','التاريخ'), item = t('Item','الصنف'), expense = t('Expense (SAR)','المصروف (ر.س)');
  const remaining = t('Remaining (SAR)','المتبقي (ر.س)');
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
  const header = [date,item,t('Department','القسم'),t('Employee','الموظف')];
  if (all) header.push(t('Handed to date (SAR)','المسلّم حتى التاريخ (ر.س)'));
  header.push(expense);
  if (all) header.push(remaining);
  const rows = invoices.map(r => [day(r),r.item,r.department,employee(r),
    ...(all?[amount(r.handed)]:[]),amount(r.amount),...(all?[amount(r.remaining)]:[])]);
  rows.push([null,t('Total invoices','إجمالي الفواتير'),null,null,...(all?[null]:[]),amount(invoices.reduce((s,r)=>s+r.amount,0))]);
  add(t('Invoices','الفواتير'),[header,...rows],all?[15,38,20,34,26,20,22]:[15,38,20,34,20],4);
  if (all) {
    const opening = data.rows.filter(r=>r.day<from).at(-1)?.remaining || 0;
    add(t('Company balance','رصيد الشركة'),[
      [date,item,t('Funds added (SAR)','المبلغ المسلّم (ر.س)'),expense,remaining],
      [null,t('Opening balance','الرصيد الافتتاحي'),null,null,amount(opening)],
      ...period.map(r=>[day(r),r.item,r.kind==='funds'?amount(r.amount):null,r.kind==='invoice'?amount(r.amount):null,amount(r.remaining)]),
      [null,t('Closing balance','الرصيد الختامي'),null,null,amount(period.at(-1).remaining)]
    ],[15,38,24,20,22],2);
  }
  return book;
}
