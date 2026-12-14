import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function compileCrmWeb() {
  const result = await build({
    entryPoints: [resolve(import.meta.dirname, '../src/crm-v2/index.jsx')],
    bundle: true, minify: true, format: 'iife', globalName: 'MogamCrmDashboard',
    outfile: 'crm-dashboard.bundle.js', write: false, legalComments: 'inline'
  });
  const js = result.outputFiles.find(file => file.path.endsWith('.js'));
  const css = result.outputFiles.find(file => file.path.endsWith('.css'));
  return { js, css };
}

// Runs only on the copy selected for Vercel. Do not modify the shared mobile assets.
export async function buildCrmWeb(outputRoot) {
  const output = name => resolve(outputRoot, name);
  const target = output('js/crm-dashboard.bundle.js');
  const { js, css } = await compileCrmWeb();
  const app = await readFile(output('js/app.js'));
  const revision = createHash('sha256').update(js.contents).update(css.contents).update(app).digest('hex').slice(0,12);
  const original = await readFile(output('index.html'), 'utf8');
  const html = original
    .replace(/js\/crm-dashboard\.bundle\.js\?v=[\w-]+/, 'js/crm-dashboard.bundle.js?v=' + revision)
    .replace(/js\/app\.js\?v=[\w-]+/, 'js/app.js?v=' + revision)
    .replace('</head>', '<link rel="stylesheet" href="css/crm-v2.css?v=' + revision + '">\n</head>');
  if (html.split('?v=' + revision).length !== 4) throw new Error('Missing CRM web asset reference');
  const worker = await readFile(output('sw.js'), 'utf8');
  const updated = worker.replace(/const CACHE_NAME = '([^']+)';/, "const CACHE_NAME = '$1-crm-" + revision + "';")
    .replace("'/css/crm-tailwind.css'", "'/css/crm-tailwind.css', '/css/crm-v2.css'");
  if (!updated.includes(revision) || !updated.includes('/css/crm-v2.css')) throw new Error('Missing CRM cache configuration');
  await Promise.all([
    writeFile(target, js.contents), writeFile(output('css/crm-v2.css'), css.contents),
    writeFile(output('index.html'), html), writeFile(output('sw.js'), updated)
  ]);
}
