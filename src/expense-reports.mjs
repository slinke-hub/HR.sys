import {departmentName} from './invoice.mjs';
import {vocabulary} from './invoice-ledger.mjs';
import {pageReport} from './expense-pages.mjs';

// Shared presentation model. Both paged and workbook exports use the same
// authorized, date-scoped snapshot, including the separate current cash sheet.
export const palette={
  header:['183453','FFFFFF'], plain:['FFFFFF','20334B'], alternate:['F1F6FC','20334B'],
  total:['CDECE7','084C49'], info:['E1EDFF','174D93'], muted:['E9EDF2','475467'],
  success:['D7F4E7','096044'], warning:['FFF0CD','864500'], danger:['FFE5E5','A32232'],
  art:['EDE6FF','5535A0'], party:['FFE8D3','8C420F'], coffee:['FBE3F0','932359']
};
const decimal=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function sections(X,book,t) {
  const w=vocabulary(t);
  const statuses=new Map([[w.approved,'success'],[w.reimbursed,'info'],[w.pending,'warning'],
    [w.awaiting,'warning'],[w.rejected,'danger'],[w.void,'muted']]);
  const departments=new Map([[departmentName('Art',t),'art'],[departmentName('Party',t),'party'],
    [departmentName('Coffee Corner',t),'coffee']]);
  return book.SheetNames.map((name,index)=>{
    const sheet=book.Sheets[name];
    const range=X.utils.decode_range(sheet['!ref']);
    const rows=[];
    for(let r=0;r<=range.e.r;r++){
      const row=[];
      for(let c=0;c<=range.e.c;c++){
        const ref=X.utils.encode_cell({r,c}),cell=sheet[ref];
        const isDate=cell?.t==='n' && range.e.c!==1 && c===0;
        const numeric=cell?.t==='n' && !isDate;
        const raw=cell?.v??'';
        const text=isDate?new Date((raw-25569)*86400000).toISOString().slice(0,10)
          :numeric?decimal.format(raw):String(raw);
        let tone=r%2?'plain':'alternate';
        if(!r) tone='header';
        else if(r===range.e.r || (range.e.c===4 && r===1)) tone='total';
        else if(index===0 && c===5) tone=statuses.get(raw)||tone;
        else if(index===0 && c===2) tone=departments.get(raw)||tone;
        else if(range.e.c===4 && numeric && (c===2||c===3)) tone=c===2?'success':'danger';
        else if(range.e.c===1 && r===3) tone='warning';
        if(numeric && raw<0) tone='danger';
        const [fill,color]=palette[tone];
        row.push({ref,text,tone,fill,color,bold:!['plain','alternate'].includes(tone),numeric,isDate});
      }
      rows.push(row);
    }
    return {name,index,rows};
  });
}

// SheetJS CE writes typed values and dates but omits custom fills and borders.
// Edit only our generated OOXML. User text stays in the original escaped cells.
export function styledWorkbook(X,book,tables,ar){
  const enc=new TextEncoder(),dec=new TextDecoder();
  const zip=X.CFB.read(new Uint8Array(X.write(book,{type:'array',bookType:'xlsx'})),{type:'array'});
  const part=path=>X.CFB.find(zip,'/xl/'+path);
  function replace(file,xml) {
    file.content=enc.encode(xml);
    file.size=file.content.length;
  }
  const tones=Object.keys(palette);
  const base='<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
  const xfs=[base], ids=new Map();
  function style(cell) {
    const fmt=cell.isDate?164:cell.numeric?165:0;
    const key=cell.tone+'-'+fmt;
    if(!ids.has(key)){
      const idx=tones.indexOf(cell.tone);
      const align=cell.numeric?'right':cell.isDate?'center':ar?'right':'left';
      ids.set(key,xfs.length);
      xfs.push('<xf numFmtId="'+fmt+'" fontId="'+(idx+1)+'" fillId="'+(idx+2)+'" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="'+align+'" wrapText="1"/></xf>');
    }
    return String(ids.get(key));
  }
  for(const {rows,index} of tables){
    const file=part('worksheets/sheet'+(index+1)+'.xml');
    const xml=new DOMParser().parseFromString(dec.decode(file.content),'application/xml');
    const ns=xml.documentElement.namespaceURI;
    const view=xml.querySelector('sheetView');
    if(ar) view.setAttribute('rightToLeft','1');
    const pane=xml.createElementNS(ns,'pane');
    for(const [key,val] of Object.entries({ySplit:'1',topLeftCell:'A2',activePane:'bottomLeft',state:'frozen'})) pane.setAttribute(key,val);
    view.append(pane);
    const widths=book.Sheets[book.SheetNames[index]]['!cols'];
    for(const tr of xml.querySelectorAll('sheetData row')){
      const r=Number(tr.getAttribute('r'))-1;
      const cells=new Map([...tr.children].map(c=>[c.getAttribute('r'),c]));
      let lines=1;
      rows[r].forEach((cell,c)=>{
        const node=cells.get(cell.ref)||xml.createElementNS(ns,'c');
        node.setAttribute('r',cell.ref);
        node.setAttribute('s',style(cell));
        tr.append(node);
        lines=Math.max(lines,Math.ceil(cell.text.length/(widths[c].wch*0.8)));
      });
      tr.setAttribute('ht',String(Math.min(400,Math.max(!r?36:24,lines*17+8))));
      tr.setAttribute('customHeight','1');
    }
    replace(file,new XMLSerializer().serializeToString(xml));
  }
  const fonts=tones.map(k=>'<font>'+(['plain','alternate'].includes(k)?'':'<b/>')+'<sz val="11"/><color rgb="FF'+palette[k][1]+'"/><name val="Calibri"/></font>').join('');
  const fills=tones.map(k=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+palette[k][0]+'"/><bgColor indexed="64"/></patternFill></fill>').join('');
  const edges=['left','right','top','bottom'].map(k=>'<'+k+' style="thin"><color rgb="FFB3C5D8"/></'+k+'>').join('');
  replace(part('styles.xml'),'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="#,##0.00;[Red]-#,##0.00;0.00"/></numFmts>'+
    '<fonts count="'+(tones.length+1)+'"><font><sz val="11"/><name val="Calibri"/></font>'+fonts+'</fonts>'+
    '<fills count="'+(tones.length+2)+'"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fills+'</fills>'+
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>'+edges+'<diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="'+xfs.length+'">'+xfs.join('')+'</cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  const bytes=X.CFB.write(zip,{fileType:'zip',type:'array',compression:true});
  return new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

export async function deliverReport({X,book,format,from,to,t,ar,active}) {
  const tables=sections(X,book,t);
  const name='Expenses_'+from+'_'+to;
  const file=format==='xlsx'?styledWorkbook(X,book,tables,ar)
    :await pageReport({tables,format,from,to,t,ar,active});
  if(!file || !active()) return;
  const link=document.createElement('a');
  link.download=name+'.'+format;
  const url=URL.createObjectURL(file);
  link.href=url;
  document.body.appendChild(link);
  try {link.click();} finally {link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
}
