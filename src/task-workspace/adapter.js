'use strict';
// Reuse the validated, environment-specific HR.sys client and its existing login.
function webAdapter(root,signal,bridge) {
 const deny=(status=403)=>{throw Error(String(status))};
 const cfg=root.HR_RUNTIME_CONFIG;
 if(root.location.protocol!=='https:'||!cfg?.valid||
    cfg.mode!==root.hrRuntimeMode||!['staging','production'].includes(cfg.mode)||
    cfg.supabaseUrl!=='https://'+cfg.projectRef+'.supabase.co'||root.hrRuntimeConfigError)deny();
 const client=root.supabaseClient;
 if(!client||String(client.supabaseUrl).replace(/\/$/,'')!==cfg.supabaseUrl)deny();
 let actor;
 // Only an acknowledged upload may skip the storage step on the same in-memory retry.
 const uploaded=new WeakMap();
 const listener=client.auth.onAuthStateChange((event,session)=>{
   if(actor&&(!session||session.user.id!==actor||event==='SIGNED_OUT')){
     actor=null;root.document.body.replaceChildren();root.location.replace('/index.html')
   }
 });
 signal?.addEventListener('abort',()=>listener?.data?.subscription?.unsubscribe(),{once:true});
 async function rpc(b){
    const {data,error,status}=b.op==='check-item'
      ? await client.rpc('tm2_set_checklist_item',{
          p_task_id:b.id,p_version:b.version,p_index:b.index,p_done:b.done
        })
      : await client.rpc('tm2_web',{b});
    if(error)deny(error.code==='PT409'?409:error.code==='42501'?403:status||503);
    if(signal?.aborted || (actor && (bridge ? !bridge.live() : !root.document.getElementById('app'))))deny(401);return data;
 }
 function bytesOK(bytes,type){
   if(!bytes.length||bytes.length>250000)deny(400);
   const magic={'image/jpeg':[255,216,255],'image/png':[137,80,78,71,13,10,26,10],'application/pdf':[37,80,68,70,45]};
   if(type==='text/plain'){if(bytes.includes(0))deny(400);new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
   else if(!Object.hasOwn(magic,type)||!magic[type].every((x,i)=>bytes[i]===x))deny(400)
 }
 return async function call(op,body={}){
   if(op==='me'){
     const me=await rpc({op:'me'});
     if(!me?.id||(bridge&&bridge.actor!==me.id)||me.staging!==(cfg.mode==='staging'))deny(401);
     actor=me.id;return me;
   }
   if(!actor||op!=='v2')deny(401);
   if(body.op==='file-add'||body.op==='file-check'){
     const {data,...metadata}=body;
     const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));
     bytesOK(bytes,metadata.type);
     if(body.op==='file-check')return true;
     const plan={...metadata,size:bytes.length,op:'file-plan'};
     const {object,saved}=await rpc(plan);
     if(saved)return saved;
     if(!object?.startsWith(plan.targets[0].id+'/'+actor+'/v2-'+plan.key+'.'))deny();
     if(uploaded.get(body)!==object){
       const {error}=await client.storage.from('task-attachments').upload(object,bytes,{contentType:metadata.type,upsert:false});
       if(error)deny(400);
       uploaded.set(body,object);
     }
     return rpc({...plan,op:'file-link'});
   }
   const row=await rpc(body);
   if(body.op==='read'&&row?.me!==actor)deny(401);
   if(body.op==='file'){
     if(!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/v2-[0-9a-f-]{36}\.(txt|png|jpg|pdf)$/.test(row.object))deny();
     const {data,error}=await client.storage.from('task-attachments').download(row.object);
     if(error||!data||data.size!==row.size)deny();
     const bytes=new Uint8Array(await data.arrayBuffer());
     bytesOK(bytes,row.type);
     let binary='';
     for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
     return {data:btoa(binary),type:row.type};
   }
   return row;
 }
}
