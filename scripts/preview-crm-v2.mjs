// Self-contained offline demonstration. Only synthetic rows and the web view are included.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compileCrmWeb } from './build-crm-web.mjs';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'outputs/crm-v2');
await mkdir(out, {recursive:true});
const assets = await compileCrmWeb();
const read = file => readFile(resolve(root,file),'utf8');
const js = (await read('js/vendor/xlsx.full.min.js')) + '\n;\n' + assets.js.text;
const css = await Promise.all(['css/variables.css','css/crm-tailwind.css'].map(read));
css.push(assets.css.text);
const fixture = await read('tests/fixtures/crm-v2-demo.html');
await writeFile(resolve(out,'CRM-V2.html'),fixture.replace('/* STYLES */',()=>css.join('\n'))
  .replace('/* DASHBOARD */',()=>js.replaceAll('</script', '<\\/script')));
console.log('Offline CRM V2 demo built in outputs/crm-v2/CRM-V2.html');
