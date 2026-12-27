import { cp,readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

// This route is web-only. The database remains the authority for every call.
export async function buildTaskWorkspace(root) {
 const target=resolve(root,'tm2');
 await cp(resolve(import.meta.dirname,'../src/task-workspace'),target,{recursive:true});
 const app=resolve(root,'js/app.js');
 const v1=await readFile(app,'utf8');
 const anchor='<div class="task-v2-toolbar-right">';
 if(v1.split(anchor).length!==2)throw Error('Task toolbar changed');
 const link='<a class="btn btn-secondary" href="/tm2/index.html"><i data-lucide="panels-top-left"></i> ${taskDetailText("Task Manager V2","مدير المهام ٢")}</a>';
 await writeFile(app,v1.replace(anchor,()=>anchor+'\n                        '+link));
 const page=resolve(target,'index.html');
 let html=await readFile(page,'utf8');
 for(const [,url] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
   const file=url.startsWith('/')?resolve(root,url.slice(1)):resolve(target,url);
   const id=createHash('sha256').update(await readFile(file)).digest('hex').slice(0,16);
   html=html.replace('"'+url+'"','"'+url+'?asset='+id+'"');
 }
 await writeFile(page,html);
}
