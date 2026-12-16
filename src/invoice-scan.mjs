import {parseInvoice} from './invoice.mjs';

const asset=path=>new URL('js/vendor/tesseract/'+path,document.baseURI).href;
function scaled(image,limit) {
  const scale=Math.min(2,Math.max(1,1250/image.naturalWidth),
    Math.sqrt(limit/(image.naturalWidth*image.naturalHeight)),3800/Math.max(image.naturalWidth,image.naturalHeight));
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(image.naturalWidth*scale));
  c.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='white';
  ctx.fillRect(0,0,c.width,c.height);
  ctx.drawImage(image,0,0,c.width,c.height);
  return c;
}

// Keep the original receipt separate from the high-contrast OCR working copy.
export async function preparePhoto(file) {
  if(!file.size || file.size>20*1024*1024 || !/^image\/(png|jpeg|webp)$/i.test(file.type)) throw Error('type');
  const image=new Image(),url=URL.createObjectURL(file);
  try {
    image.src=url;
    await image.decode();
    if(!image.naturalWidth || image.naturalWidth*image.naturalHeight>60000000) throw Error('dimensions');
    const canvas=scaled(image,3500000);
    let upload=file;
    if(file.size>5242880) {
      upload=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.90));
      if(!upload || upload.size>5242880) throw Error('size');
    }
    const src=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(upload);
    });
    return {src,mime:upload.type,canvas};
  } finally {URL.revokeObjectURL(url);}
}

function enhance(canvas) {
  const ctx=canvas.getContext('2d');
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  const bytes=pixels.data;
  const hist=new Uint32Array(256);
  for(let i=0;i<bytes.length;i+=4) {
    const gray=(77*bytes[i]+150*bytes[i+1]+29*bytes[i+2])>>8;
    hist[gray]++;
    bytes[i]=gray;
  }
  const percentile=p=>{
    let left=canvas.width*canvas.height*p;
    for(let i=0;i<256;i++) if((left-=hist[i])<=0) return i;
    return 255;
  };
  const black=percentile(0.01),white=percentile(0.95),range=Math.max(white-black,40);
  for(let i=0;i<bytes.length;i+=4) bytes[i]=bytes[i+1]=bytes[i+2]=(bytes[i]-black)*255/range;
  ctx.putImageData(pixels,0,0);
}

export async function scanPhoto(canvas,signal,progress) {
  const engine=window.Tesseract;
  if(!engine?.createWorker) throw Error('engine');
  let worker,stopped=false,timer,cancel,rejectScan;
  const interrupted=new Promise((_,reject)=>{
    rejectScan=reject;
    cancel=()=>reject(Error('cancelled'));
    timer=setTimeout(()=>reject(Error('timeout')),45000);
    signal.addEventListener('abort',cancel,{once:true});
  });
  const run=async()=>{
    let pass=0;
    worker=await engine.createWorker(['eng','ara'],engine.OEM.LSTM_ONLY,{
      workerPath:asset('worker.min.js'),corePath:asset('core'),langPath:asset('lang'),
      errorHandler:()=>rejectScan(Error('engine')),
      logger:m=>{
        if(!stopped && m.status==='recognizing text') progress((pass+Number(m.progress||0))/2);
      }
    });
    if(stopped) {await worker.terminate();return;}
    const recognize=async()=>parseInvoice((await worker.recognize(canvas)).data.text);
    const fields=await recognize();
    if(stopped || (fields.date && fields.item && fields.expense)) return fields;
    pass=1;
    enhance(canvas);
    try {
      await worker.setParameters({tessedit_pageseg_mode:engine.PSM.AUTO});
      const alternate=await recognize();
      for(const key of Object.keys(fields)) if(!fields[key]) fields[key]=alternate[key];
      if(fields.expense && alternate.expense && alternate.expense!==fields.expense) fields.expense='';
    } catch { /* Keep any reliable fields from the first pass. */ }
    return fields;
  };
  try {return await Promise.race([run(),interrupted]);}
  finally {
    stopped=true;
    clearTimeout(timer);
    signal.removeEventListener('abort',cancel);
    if(worker) await worker.terminate().catch(()=>{});
  }
}
