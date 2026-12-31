// Plain text in, escaped markup out. Never render embedded HTML or execute user input.
function taskTextLinks(value, escape, arabic) {
 const text=String(value??'');
 const copy=arabic?'نسخ الرابط':'Copy link';
 let pos=0,out='';
 for(const m of text.matchAll(/(?:https?:\/\/|www\.)[^\s<>"'`\\]+/giu)){
   if(m.index && /[\p{L}\p{N}@_./]/u.test(text[m.index-1]))continue;
   let token=m[0].replace(/[.,!?;:،؛؟…»”’]+$/u,'');
   for(const [open,close] of [['(',')'],['[',']'],['{','}']]){
     let extra=token.split(close).length-token.split(open).length;
     while(extra-->0&&token.endsWith(close))token=token.slice(0,-1);
   }
   if(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(token))continue;
   let url;
   try{url=new URL(/^www\./i.test(token)?'https://'+token:token)}catch{continue}
   if(!['https:','http:'].includes(url.protocol)||!url.hostname||url.username||url.password)continue;
   out+=escape(text.slice(pos,m.index));
   out+='<bdi dir="ltr" class="task-web-link"><a target="_blank" rel="noopener noreferrer" href="'+escape(url.href)+'">'+escape(token)+'</a>'+
     '<button type="button" class="task-copy-link" aria-label="'+copy+' · '+escape(url.hostname)+'">'+copy+'</button></bdi>';
   pos=m.index+token.length;
 }
 return out+escape(text.slice(pos));
}

async function copyTaskAddress(button, notify, arabic) {
 const link=button.previousElementSibling;
 if(!link?.matches('a')||!['https:','http:'].includes(link.protocol))return;
 try{
   await navigator.clipboard.writeText(link.href);
   if(button.isConnected)notify(arabic?'تم نسخ الرابط':'Link copied');
 }catch{
   if(!button.isConnected)return;
   // Some in-app browsers block clipboard support. Offer a selectable address instead.
   let field=button.nextElementSibling;
   if(!field){
     field=document.createElement('input');
     field.readOnly=true;field.dir='ltr';field.value=link.href;
     field.setAttribute('aria-label',arabic?'عنوان الرابط':'Link address');
     button.after(field);
   }
   field.focus();field.select();
   notify(arabic?'انسخ الرابط المحدد يدويًا':'Copy the selected address manually');
 }
}

// Keep completion URLs in the same summary and transaction as the status change.
function taskWebAddress(value) {
 if(!/^(?:https?:\/\/|www\.)/i.test(value)||/[\s<>"\\\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(value))return '';
 try{
   const url=new URL(/^www\./i.test(value)?'https://'+value:value);
   if(url.hostname&&!url.username&&!url.password&&url.href.length<=2048)return url.href;
 }catch{}
 return '';
}
function addCompletionLinkControl(note,arabic) {
 const tr=(en,ar)=>arabic?ar:en;
 const row=document.createElement('div');
 row.className='tm-completion-link';
 row.innerHTML='<button class="btn btn-secondary" type="button"></button><input class="form-control" hidden type="text" dir="ltr" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://…"><button class="btn btn-secondary" type="button" hidden></button>';
 const [toggle,input,insert]=row.children;
 const add=tr('Add link','إضافة رابط');
 toggle.textContent=add;
 toggle.setAttribute('aria-expanded','false');
 input.setAttribute('aria-label',tr('Web address','عنوان الرابط'));
 insert.textContent=tr('Insert link','إدراج الرابط');
 note.closest('label').after(row);
 const ping=()=>note.dispatchEvent(new Event('input',{bubbles:true}));
 const switchMode=open=>{
   input.hidden=insert.hidden=!open;
   toggle.textContent=open?tr('Cancel link','إلغاء الرابط'):add;
   toggle.setAttribute('aria-expanded',String(open));
   input.value='';
   input.setCustomValidity('');
   ping();
   (open?input:note).focus();
 };
 toggle.onclick=()=>switchMode(input.hidden);
 input.oninput=()=>{
   input.setCustomValidity(input.value.trim()?tr('Insert or cancel this link first.','أدرج الرابط أو ألغِه أولاً.'):'');
   ping();
 };
 note.pendingLink=()=>!!input.value.trim();
 insert.onclick=()=>{
   const url=taskWebAddress(input.value.trim());
   const text=note.value.trim();
   const next=[text,url].filter(Boolean).join('\n');
   let issue='';
   if(!url)issue=tr('Enter an HTTP or HTTPS link without login details.','أدخل رابط HTTP أو HTTPS دون بيانات تسجيل الدخول.');
   else if(text.split(/\s+/).includes(url))issue=tr('This link is already in the summary.','هذا الرابط موجود في الملخص.');
   else if(next.length>note.maxLength)issue=tr('The summary and links must fit within 800 characters.','يجب ألا يتجاوز الملخص والروابط ٨٠٠ حرف.');
   input.setCustomValidity(issue);
   if(issue)return input.reportValidity();
   note.value=next;
   switchMode(false);
 };
 input.onkeydown=event=>{
   if(event.key==='Enter'){event.preventDefault();insert.click()}
 };
}
