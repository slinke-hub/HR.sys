import {readFile,writeFile,appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';

// Enable the monthly register only for the web build.
export async function buildPayrollWeb(root) {
  const path=file=>resolve(root,file);
  const read=file=>readFile(path(file),'utf8');
  const asset=file=>readFile(resolve(import.meta.dirname,'../src/'+file),'utf8');
  const js=await asset('payroll-sheet.js')+'\n'+await asset('payroll-editor.js')+'\n'+await read('js/payroll.js');
  const css=await asset('payroll-sheet.css')+await asset('payroll-editor.css');
  const rev=createHash('sha256').update(js).update(css).digest('hex').slice(0,12);
  const html=(await read('index.html')).replace(/(js\/db\.js\?v=)\w+/,'$1'+rev).replace(/(payroll\.(?:css|js)\?v=)\w+/g,'$1'+rev);
  const sw=(await read('sw.js')).replace(/const CACHE_NAME = '([^']+)';/,"const CACHE_NAME = '$1-pay-"+rev+"';");
  if (!html.includes('payroll.js?v='+rev)||!html.includes('payroll.css?v='+rev)||!sw.includes('-pay-'+rev)) throw Error('Missing payroll assets');
  await writeFile(path('js/payroll.js'),js);
  await appendFile(path('css/payroll.css'),css);
  await writeFile(path('index.html'),html);
  await writeFile(path('sw.js'),sw);
}
