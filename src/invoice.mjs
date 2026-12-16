const arabicDepartments = new Map([['Art','آرت'],['Party','بارتي'],['Coffee Corner','ركن القهوة']]);
export const departments = [...arabicDepartments.keys()];
export const departmentName = (code,t) => t(code,arabicDepartments.get(code) ?? code);
export const cents = value => Math.round(Number(value) * 100);
export const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Riyadh'}).format(new Date());

const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const arabicMonths=['يناير','فبراير','مارس','ابريل','مايو','يونيو','يوليو','اغسطس','سبتمبر','اكتوبر','نوفمبر','ديسمبر'];
function invoiceDate(line) {
  const normalized=line.toLowerCase().replace(/[أإآ]/g,'ا')
    .replace(/[\p{L}]+/gu,word=>{
      const index=/^[a-z]+$/.test(word)?months.indexOf(word.slice(0,3)):arabicMonths.indexOf(word);
      return index<0?word:String(index+1).padStart(2,'0');
    }).replace(/\s*([./-])\s*/g,'$1');
  const match=normalized.match(/(?:^|[^\d])(\d{4}|\d{1,2})[. /-](\d{1,2}),?[. /-](\d{4}|\d{2})(?!\d)/);
  if (!match) return '';
  const [,a,m,b]=match;
  let [y,d,month]=a.length===4?[a,b,m]:[b,a,m];
  if (Number(month)>12 && Number(d)<=12) [month,d]=[d,month];
  if (y.length===2 && /date|تاريخ|[./-]\d{2}[./-]/i.test(line)) y='20'+y;
  const iso=[y,month.padStart(2,'0'),d.padStart(2,'0')].join('-');
  const time=Date.parse(iso);
  return /^20\d\d-/.test(iso) && Number.isFinite(time) && new Date(time).toISOString().startsWith(iso) ? iso : '';
}

const excluded = /sub[\s-]*total|before (?:tax|vat|discount)|excl|total (?:tax|vat|items|qty|discount|savings|quantity|units|paid|change|cash|tendered)|(?:vat|tax) total|غير شامل|قبل|فرعي|(?:مجموع|[إا]جمالي) (?:الضريبة|ضريبة|الخصم|الأصناف|الكمية|المدفوع)/i;
const finalTotal = /grand\s*t[o0]tal|t[o0]tal\s*(?:amount|incl|after|payable|with|due)|amount\s*(?:due|payable|including)|net\s*(?:payable|amount|total)|invoice\s*total|المبلغ المستحق|شامل (?:ال)?ضريب|[إا]جمالي (?:الفاتور[ةه]|النهائي)|الصافي للدفع|المطلوب دفع/i;
const summary = /\bt[o0]tal\b|[إا]جمال[يى]|المجموع|الصافي/i;
const nonItem = /tax|vat|cash|change|discount|paid|balance|credit|visa|mastercard|invoice|receipt|payment|quantity|\bqty\b|price|date|تاريخ|فاتور|ضريب|نقد|خصم|باقي|مدفوع|الشبكة|السعر|الكمية|الدفع/i;
const onlyPrice = /^(?:SAR|ر\.?\s?س\.?|﷼|ريال)?\s*\d[\d., ]*\s*(?:SAR|ر\.?\s?س\.?|﷼|ريال)?$/i;

function price(line) {
  const numbers=line.replace(/\d+(?:\.\d+)?\s*%/g,' ').replace(/(\d)\s*([.,])\s*(?=\d)/g,'$1$2')
    .replace(/(\d) (?=\d{3}[.,]\d\d\b)/g,'$1').match(/-?\d+(?:[.,]\d+)*/g)||[];
  if(numbers.length!==1) return '';
  const n=numbers[0].replace(/^(\d+),(\d\d)$/,'$1.$2');
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(n)) return '';
  const amount=Number(n.replaceAll(',',''));
  return amount>0 && amount<100000000 ? amount.toFixed(2) : '';
}

function itemName(line) {
  if (nonItem.test(line) || summary.test(line) || excluded.test(line)) return '';
  const name=line.replace(/^(?:(?:\d{1,14}[.)]?\s+){1,2}|(?:\d+\s*[x×]\s*))/i,'')
    .replace(/\s+(?:\d+\s*[x×]?\s+)?(?:SAR\s*)?\d[\d,]*[.,]\d{1,2}\b.*$/i,'')
    .replace(/^[\s|:*-]+|[\s|:*-]+$/g,'');
  return /\p{L}{2}/u.test(name) && !/[@:/]/.test(name)?name:'';
}

// Select an explicitly labelled invoice total. Never substitute VAT, a subtotal,
// tendered cash, or the biggest number for a missing or ambiguous final amount.
export function parseInvoice(raw = '') {
  const lines = raw.normalize('NFKC').replace(/[٠-٩۰-۹]/g, n => String(n.charCodeAt(0) & 15))
    .replace(/٫/g,'.').replace(/٬/g,',').replace(/[\u064B-\u065F\u0640\u200e\u200f\u202a-\u202e]/g,'')
    .split(/\r?\n/).map(l => l.trim().replace(/\s+/g,' ')).filter(Boolean);
  const dates = lines.filter(l => !/due date|expiry|delivery date|استحقاق|انتهاء/i.test(l));
  const date = [...dates.filter(l => /invoice date|تاريخ الفاتورة/i.test(l)), ...dates].map(invoiceDate).find(Boolean) || '';
  const totals = [new Set(),new Set()];
  let item = '', candidate = '', department = '';
  for (const [i,line] of lines.entries()) {
    const label = line.match(/^(?:item|description|product|الصنف|المنتج|البيان|الوصف)\s*[:\-]\s*(.+)$/i);
    if (label) item ||= label[1];
    if (/^(?:department|القسم)\s*[:\-]/i.test(line)) {
      // Continue to recognize older receipts without displaying the old labels.
      department = departments.find(d => line.toLowerCase().endsWith(d.toLowerCase()) ||
        line.endsWith(arabicDepartments.get(d))) ||
        (line.endsWith('الفن') ? 'Art' : line.endsWith('الحفلات') ? 'Party' : '');
    }
    if (excluded.test(line)) continue;
    const strong=finalTotal.test(line);
    if (strong || summary.test(line)) {
      let amount=price(line);
      if(!amount && !/\d/.test(line) && onlyPrice.test(lines[i+1]||'')) amount=price(lines[i+1]);
      if(amount) totals[Number(strong)].add(amount);
    } else if (/\d[.,]\d\d\b/.test(line)) {
      candidate ||= itemName(line);
    }
  }
  const best = totals[1].size ? totals[1] : totals[0];
  const expense = best.size === 1 ? [...best][0] : '';
  return {date, item:(item || candidate).slice(0,160), department, expense};
}
