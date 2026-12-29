// A4 landscape. Draw with the browser's shaping engine so English and Arabic
// labels, mixed employee names and SAR amounts use identical layout in both outputs.
const width=1190,height=842,pad=38,bottom=height-60,scale=2;
const full=width-2*pad;
const font=(size,bold=false)=>(bold?'bold ':'')+size+'px Arial, sans-serif';

function lines(ctx,str,max) {
  const result=[];
  let line='';
  for(const word of str.trim().split(/\s+/)){
    const merged=line?line+' '+word:word;
    if(ctx.measureText(merged).width<=max) {line=merged;continue;}
    if(line) result.push(line);
    line='';
    for(const letter of word) {
      if(line && ctx.measureText(line+letter).width>max) {result.push(line);line='';}
      line+=letter;
    }
  }
  result.push(line);
  return result;
}

function paginate(ctx,tables,ar){
  const pages=[];
  for(const {name,rows,widths,banner} of tables) {
    const cols=rows[0].length;
    const weights=widths || (cols===2?[64,36]:cols===5?[16,36,16,16,16]:
      cols===7?[15,12,12,17,14,15,15]:cols===6?[16,14,20,14,18,18]:
      rows[0].length===10?[96,132,94,126,101,137,95,100,109,112]:[100,176,110,155,120,130,110,115]);
    const total=weights.reduce((s,n)=>s+n,0);
    const layout=rows.map((row,i)=>{
      let x=ar?width-pad:pad;
      const cells=row.map((cell,c)=>{
        const w=full*weights[c]/total;
        let size=!i?13:14;
        if(cell.numeric||cell.isDate) {
          ctx.font=font(size,cell.bold);
          const measured=ctx.measureText(cell.text).width;
          if(measured>w-16) size=Math.max(9,Math.floor(size*(w-16)/measured));
        }
        ctx.font=font(size,cell.bold);
        const text=lines(ctx,cell.text,w-(cell.icon?40:16));
        const left=ar?x-w:x;
        x+=ar?-w:w;
        return {...cell,left,w,text,size};
      });
      return {cells,h:Math.max(!i?46:36,...cells.map(cell=>cell.text.length*19+14))};
    });
    let page,y;
    function start(reuse){
      if(!reuse) {page={items:[],end:109};pages.push(page);}
      y=page.end+(reuse?24:0);
      page.items.push({name,y,banner});
      y+=33+(banner?.height||0);
      page.items.push({row:layout[0],y});
      y+=layout[0].h;
    }
    page=pages.at(-1);
    start(cols===2 && page && page.end+60+layout.reduce((n,r)=>n+r.h,0)<bottom);
    for(let i=1;i<layout.length;i++){
      const row=layout[i];
      const next=i===layout.length-2 ? layout.at(-1).h : 0;
      if(y+row.h+next>bottom && page.items.length>2) start(false);
      // Exceptionally long titles or lists of assignees can exceed a full sheet.
      while(y+row.h>bottom){
        const fit=Math.floor((bottom-y-14)/19);
        if(fit<1) throw Error('Report heading exceeds page');
        const cells=row.cells.map(cell=>({...cell,text:cell.text.splice(0,fit)}));
        page.items.push({row:{cells,h:fit*19+14},y});
        row.h=Math.max(...row.cells.map(c=>c.text.length*19+14));
        start(false);
      }
      page.items.push({row,y});
      y+=row.h;
      page.end=y;
    }
  }
  return pages;
}

function draw(ctx,page,number,count,{ar,t,from,to,heading,subtitle}) {
  const start=ar?width-pad:pad,end=width-start;
  const align=ar?'right':'left',other=ar?'left':'right';
  const fill=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  function label(value,x,y,size,color,bold=false,side=align,rtl=ar){
    ctx.direction=rtl?'rtl':'ltr';
    ctx.textAlign=side;
    ctx.textBaseline='middle';
    ctx.font=font(size,bold);
    ctx.fillStyle=color;
    ctx.fillText(value,x,y);
  }
  fill(0,0,width,height,'#FFFFFF');
  fill(0,0,width,7,'#137F79');
  label(heading||t('Expenses report','تقرير المصروفات'),start,46,29,'#183453',true);
  label(from+'  –  '+to,start,78,16,'#47617A',false,align,false);
  label('SYS.HR',end,44,22,'#10716D',true,other,false);
  label(subtitle||t('Currency · SAR','العملة · ريال سعودي'),end,76,14,'#47617A',false,other);
  fill(pad,99,full,1,'#BCCDDC');
  for(const {name,row,y,banner} of page.items) {
    if(name){
      label(name,start,y+13,18,'#183453',true);
      banner?.draw({ctx,y:y+33,pad,full,label,fill});
      continue;
    }
    for(const cell of row.cells) {
      fill(cell.left,y,cell.w,row.h,'#'+cell.fill);
      ctx.strokeStyle=cell.tone==='header'?'#46637F':'#B3C5D8';
      ctx.lineWidth=0.85;
      ctx.strokeRect(cell.left,y,cell.w,row.h);
      const side=cell.numeric?'right':cell.isDate?'center':align;
      const inset=cell.icon?32:8;
      const x=cell.left+(side==='center'?cell.w/2:side==='right'?cell.w-inset:inset);
      if (cell.text.length) cell.icon?.(ctx,cell.left+(ar?cell.w-16:16),y+row.h/2);
      cell.text.forEach((line,j)=>label(line,x,y+row.h/2+(j-(cell.text.length-1)/2)*19,
        cell.size,'#'+cell.color,cell.bold,side,ar&&!cell.numeric&&!cell.isDate&&!cell.ltr));
    }
  }
  fill(pad,height-45,full,1,'#BCCDDC');
  label(heading||t('SYS.HR   /   Expenses','المصروفات   /   SYS.HR'),start,height-24,13,'#47617A');
  label(number+' / '+count,end,height-24,13,'#47617A',true,other,false);
}

// Minimal PDF image container. Only fixed page geometry and byte counts are
// interpolated into the PDF syntax. Receipt text never becomes executable markup.
function pdfFile(images){
  const parts=[],offsets=[0];
  let size=0;
  function put(value){
    const part=typeof value==='string'?new TextEncoder().encode(value):value;
    parts.push(part);
    size+=part.size??part.byteLength;
  }
  function object(id,content){
    offsets[id]=size;
    put(id+' 0 obj\n'+content+'\n');
  }
  put('%PDF-1.4\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>\nendobj');
  object(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>\nendobj');
  images.forEach((image,i)=>{
    const id=3+i*3;
    object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources << /XObject << /Im '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>\nendobj');
    const command='q 841.89 0 0 595.28 0 0 cm /Im Do Q\n';
    object(id+1,'<< /Length '+command.length+' >>\nstream\n'+command+'endstream\nendobj');
    object(id+2,'<< /Type /XObject /Subtype /Image /Width '+width*scale+' /Height '+height*scale+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.size+' >>\nstream');
    put(image);
    put('\nendstream\nendobj\n');
  });
  const xref=size;
  put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const offset of offsets.slice(1)) put(String(offset).padStart(10,'0')+' 00000 n \n');
  put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  return new Blob(parts,{type:'application/pdf'});
}

let disposePrint;
export function resetPrint() { disposePrint?.(); }
async function printPages(images,active,heading) {
  resetPrint();
  const frame=document.createElement('iframe');
  frame.title=heading||'SYS.HR Expenses';
  frame.style.cssText='position:fixed;left:-200vw;top:0;width:1123px;height:794px;border:0';
  document.body.append(frame);
  const urls=images.map(i=>URL.createObjectURL(i));
  let timer;
  const dispose=()=>{
    clearTimeout(timer);
    frame.remove();
    urls.forEach(url=>URL.revokeObjectURL(url));
    if(disposePrint===dispose) disposePrint=null;
  };
  disposePrint=dispose;
  try {
    const doc=frame.contentDocument;
    doc.title=frame.title;
    const style=doc.createElement('style');
    style.textContent='@page{size:A4 landscape;margin:0} body{margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact} img{display:block;width:100%;height:auto;max-height:99.9vh;object-fit:contain;break-inside:avoid} img+img{break-before:page}';
    doc.head.append(style);
    await Promise.all(urls.map(url=>{
      const image=doc.createElement('img');
      image.src=url;
      doc.body.append(image);
      return image.decode();
    }));
    if(!active() || disposePrint!==dispose) return dispose();
    frame.contentWindow.addEventListener('afterprint',dispose,{once:true});
    timer=setTimeout(dispose,300000);
    frame.contentWindow.print();
  } catch(err) {dispose();throw err;}
}

export async function pageReport(options){
  const {tables,ar,format,active}=options;
  const canvas=document.createElement('canvas');
  canvas.width=width*scale;
  canvas.height=height*scale;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.scale(scale,scale);
  const pages=paginate(ctx,tables,ar);
  const images=[];
  try {
    for(let i=0;i<pages.length;i++){
      if(!active()) return;
      draw(ctx,pages[i],i+1,pages.length,options);
      const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.965));
      if(image?.type!=='image/jpeg') throw Error('Page encoding failed');
      images.push(image);
    }
  } finally {canvas.width=canvas.height=0;}
  if(!active()) return;
  if(format==='print') return printPages(images,active,options.heading);
  return pdfFile(images);
}
