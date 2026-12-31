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
