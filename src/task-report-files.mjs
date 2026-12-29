export { adminPdf } from './admin-report.mjs';
import { pageReport } from './expense-pages.mjs';
import { styledWorkbook, palette } from './expense-reports.mjs';

// The workbook contains the entire filtered list. Printed pages use a narrower
// set of columns so that names and next actions are readable in both languages.
export async function exportReport({X,book,format,active,filter,name,text,details,summary,workload,tones}) {
  const ar=document.documentElement.dir==='rtl';
  function section(index,source,cols) {
    const rows=source.map((row,r)=>(cols||row.map((_,c)=>c)).map(c=>{
      let tone=r%2?'plain':'alternate';
      if(!r && index!==1) tone='header';
      else if(index===0 && c===10) tone=tones[r-1];
      else if(index===2 && c===4 && row[c]>0) tone='danger';
      else if(index===1 && c===0) tone='info';
      const [fill,color]=palette[tone];
      return {ref:X.utils.encode_cell({r,c}),text:String(row[c]??''),isDate:index===0 && !!r &&
        [4,5,6,9,13,14].includes(c) && !!row[c],tone,fill,color,bold:!['alternate','plain'].includes(tone)};
    }));
    return {index,name:book.SheetNames[index],rows};
  }
  const file=format==='xlsx'
    ? styledWorkbook(X,book,[section(0,details),section(1,summary),section(2,workload)],ar)
    : await pageReport({tables:[section(1,[[text('Metric','المؤشر'),text('Value','القيمة')],...summary]),
        ...(workload.length>1?[section(2,workload)]:[]),section(0,details,[0,1,5,10,11,12,13])],
        format,active,ar,t:text,from:filter.from,to:filter.to,
        heading:text('Tasks Follow-Up','متابعة المهام'),subtitle:text('Riyadh time','توقيت الرياض')});
  if(!active()||!file) return;
  const link=document.createElement('a');
  const url=URL.createObjectURL(file);
  link.href=url;
  link.download=name+'.'+format;
  document.body.append(link);
  try { link.click(); } finally { link.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000); }
}
