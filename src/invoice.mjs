export const departments = ['Art', 'Party', 'Coffee Corner'];
export const cents = value => Math.round(Number(value) * 100);
export const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Riyadh'}).format(new Date());

function invoiceDate(line) {
  const match = line.match(/\b(\d{4}|\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{1,2})\b/);
  if (!match) return '';
  const [,a,m,b] = match;
  const [y,d] = a.length === 4 ? [a,b] : [b,a];
  const iso = [y,m.padStart(2,'0'),d.padStart(2,'0')].join('-');
  const time = Date.parse(iso);
  return /^20\d\d-/.test(iso) && Number.isFinite(time) && new Date(time).toISOString().startsWith(iso) ? iso : '';
}

// Never substitute the largest number on a receipt for an unreadable total.
export function parseInvoice(raw = '') {
  const lines = raw.normalize('NFKC').replace(/[٠-٩۰-۹]/g, n => String(n.charCodeAt(0) & 15))
    .replace(/٫/g,'.').replace(/٬/g,',').replace(/[\u064B-\u065F\u0640\u200e\u200f]/g,'')
    .split(/\r?\n/).map(l => l.trim().replace(/\s+/g,' ')).filter(Boolean);
  const dates = lines.filter(l => !/due date|expiry|delivery date|استحقاق|انتهاء/i.test(l));
  const date = [...dates.filter(l => /invoice date|تاريخ الفاتورة/i.test(l)), ...dates].map(invoiceDate).find(Boolean) || '';
  const totals = [new Set(),new Set()];
  let item = '', candidate = '', department = '';
  for (const [i,line] of lines.entries()) {
    const label = line.match(/^(?:item|description|product|الصنف|المنتج|البيان|الوصف)\s*[:\-]\s*(.+)$/i);
    if (label) item ||= label[1];
    if (/^(?:department|القسم)\s*[:\-]/i.test(line)) {
      department = departments.find((d,j) => line.toLowerCase().endsWith(d.toLowerCase()) ||
        line.endsWith(['الفن','الحفلات','ركن القهوة'][j])) || '';
    }
    const negative = /sub[\s-]*total|before (?:tax|vat|discount)|excl|total (?:tax|vat|items|qty|discount|savings|quantity|units|paid|change|cash|tendered)|(?:vat|tax) total|غير شامل|قبل|فرعي|(?:مجموع|[إا]جمالي) (?:الضريبة|ضريبة|الخصم|الأصناف|الكمية|المدفوع)/i;
    if (negative.test(line)) continue;
    const strong = /grand total|total (?:incl|after|payable|with)|(?:total )?amount (?:due|payable)|net payable|invoice total|المبلغ المستحق|شامل الضريبة|[إا]جمالي الفاتورة|الصافي للدفع/i.test(line);
    if (strong || /\btotal\b|[إا]جمالي|المجموع/i.test(line)) {
      const amounts = s => s.replace(/\d+(?:\.\d+)?\s*%/g,'').match(/-?\d[\d,.]*/g) || [];
      const numbers = amounts(line);
      if (!numbers.length && /^(?:SAR|ر\.?س\.?)?\s*\d[\d,.]*\s*(?:SAR|ر\.?س\.?)?$/i.test(lines[i+1] || '')) numbers.push(...amounts(lines[i+1]));
      if (numbers.length !== 1) continue;
      const n = numbers[0].replace(/^(\d+),(\d\d)$/,'$1.$2');
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(n)) continue;
      const amount = Number(n.replaceAll(',',''));
      if (amount > 0 && amount < 100000000) totals[Number(strong)].add(amount.toFixed(2));
    } else if (!/tax|vat|cash|change|discount|paid|balance|ضريب|نقد|خصم|باقي|مدفوع/i.test(line)) {
      candidate ||= line.match(/^([\p{L}][\p{L} .'-]{2,}?)\s+(?:\d+\s+)?\d+[.,]\d{2}\b/u)?.[1] || '';
    }
  }
  const best = totals[1].size ? totals[1] : totals[0];
  const expense = best.size === 1 ? [...best][0] : '';
  return {date, item:(item || candidate).slice(0,160), department, expense};
}
