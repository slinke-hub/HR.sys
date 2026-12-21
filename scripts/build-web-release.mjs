import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

// Fingerprint the actual deployment, including generated CSS, JS and runtime
// configuration. Rebuilding identical files must not interrupt active sessions.
export async function buildWebRelease(root) {
  const path = name => resolve(root, name);
  const client = await readFile(resolve(import.meta.dirname, '../src/web-updates.js'));
  await writeFile(path('js/web-updates.js'), client);
  const files = (await readdir(root, { recursive:true, withFileTypes:true }))
    .filter(entry => entry.isFile())
    .map(entry => resolve(entry.parentPath, entry.name).slice(root.length + 1).split(sep).join('/'))
    .sort();
  const digest = createHash('sha256');
  const hashes = new Map();
  for (const file of files) {
    const hash = createHash('sha256').update(await readFile(path(file))).digest('hex');
    digest.update(file).update('\0').update(hash);
    hashes.set(file, hash.slice(0,16));
  }
  const release = digest.digest('hex').slice(0,24);
  const assets = {};
  const html = (await readFile(path('index.html'), 'utf8'))
    .replace('<meta name="referrer" content="strict-origin-when-cross-origin">', '$&\n    <meta name="hr-release" content="' + release +
      '">\n    <script defer src="js/web-updates.js"></script>')
    .replace(/(src|href)="((?:js\/|css\/)[\w./-]+\.(?:css|js)|runtime-config\.js)(\?[^"]*)?"/g,
      (_, attr, file, query='') => {
        if (!hashes.has(file)) throw Error('Missing web dependency: ' + file);
        const url = file + query + (query ? '&amp;' : '?') + 'asset=' + hashes.get(file);
        assets['/'+file] = '/' + url.replaceAll('&amp;', '&');
        return attr + '="' + url + '"';
      });
  const worker = (await readFile(path('sw.js'), 'utf8'))
    .replace(/const CACHE_NAME = '([^']+)';/, "const CACHE_NAME = '$1-web-" + release + "';")
    .replace("const WEB_RELEASE = '';", "const WEB_RELEASE = '" + release + "';")
    .replace('const WEB_ASSETS = {};', () => 'const WEB_ASSETS = ' + JSON.stringify(assets) + ';');
  if (!assets['/js/web-updates.js'] || !assets['/js/app.js'] || !assets['/runtime-config.js'] ||
      !worker.includes('-web-' + release) || !worker.includes("WEB_RELEASE = '" + release) ||
      !worker.includes(assets['/js/web-updates.js'])) throw Error('Incomplete web release');
  await Promise.all([
    writeFile(path('index.html'), html),
    writeFile(path('release.json'), JSON.stringify({release}) + '\n'),
    writeFile(path('sw.js'), worker)
  ]);
  return release;
}
