import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// Only the Vercel copy gets the invoice dashboard. The mobile shell keeps its current routes.
export async function buildExpensesWeb(root) {
  const path = file => resolve(root,file);
  const {outputFiles} = await build({
    entryPoints:[resolve(import.meta.dirname,'../src/expenses.jsx')], bundle:true, minify:true,
    format:'iife', globalName:'ExpensesV2', outfile:'expenses.js', write:false
  });
  const hash = createHash('sha256');
  for (const file of outputFiles) {
    hash.update(file.contents);
    await writeFile(path(file.path.endsWith('.js') ? 'js/expenses.js' : 'css/expenses.css'), file.contents);
  }
  const rev = hash.digest('hex').slice(0,12);
  const html = (await readFile(path('index.html'),'utf8'))
    .replace(/<a [^>]*data-view="expenses"[^>]*>.*?<\/a>/g, '')
    .replace(/(<a [^>]*id="navExpensesBeta".*?<\/span>)<small.*?<\/small>/, '$1')
    .replace('</head>', '<link rel="stylesheet" href="css/expenses.css?v='+rev+'">\n</head>')
    .replace(/<script defer src="js\/app\.js\?/, '<script defer src="js/expenses.js?v='+rev+'"></script>\n    $&');
  const sw = (await readFile(path('sw.js'),'utf8'))
    .replace(/const CACHE_NAME = '([^']+)';/, "const CACHE_NAME = '$1-exp-"+rev+"';")
    .replace("'/js/app.js'", "'/css/expenses.css', '/js/expenses.js', '/js/app.js'");
  if (!html.includes('js/expenses.js?') || !sw.includes('/css/expenses.css')) throw Error('Missing Expenses assets');
  await writeFile(path('index.html'),html);
  await writeFile(path('sw.js'),sw);
}
