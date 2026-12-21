import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { associations, writeAppLinks } from '../scripts/app-links.mjs';
import { config } from '../vercel.mjs';

const android = 'assetlinks.json';
const apple = 'apple-app-site-association';
const uuid = '01234567-89ab-4cde-8123-0123456789ab';
const matches = path => config.routes.filter(route => new RegExp(route.src).test(path));

test('both public files are served directly as JSON with the global security headers', async t => {
  for (const env of ['production', 'preview']) {
    const site = await mkdtemp(join(tmpdir(), 'hr-links-'));
    t.after(() => rm(site, { recursive: true, force: true }));
    await writeAppLinks(site, env);
    for (const name of [android, apple]) {
      const path = '/.well-known/' + name;
      const rules = matches(path);
      assert.ok(rules.every(r => r.continue && !r.status && !r.dest));
      const headers = Object.assign({}, ...rules.map(r => r.headers));
      assert.equal(headers['Content-Type'], 'application/json');
      assert.equal(headers['Cache-Control'], 'no-store');
      assert.ok(headers['Content-Security-Policy']);
      // No signed applications have been authorized yet.
      assert.deepEqual(JSON.parse(await readFile(join(site, path), 'utf8')),
        name === android ? [] : { applinks: { details: [] } });
    }
  }
});

test('platforms can be enabled independently using only public release identities', () => {
  const androidSha256 = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join(':').toUpperCase();
  const appleAppIdPrefix = 'TEST012345';
  const a = associations({ androidSha256, appleAppIdPrefix: null });
  assert.deepEqual(a[apple].applinks.details, []);
  assert.deepEqual(a[android][0].target, {
    namespace: 'android_app', package_name: 'net.muqam.hr.mobile', sha256_cert_fingerprints: [androidSha256],
  });
  const b = associations({ androidSha256: null, appleAppIdPrefix });
  assert.deepEqual(b[android], []);
  assert.deepEqual(b[apple].applinks.details, [{
    appIDs: ['TEST012345.net.muqam.hr.mobile'],
    components: [{ '/': '/tasks/????????-????-????-????-????????????' }],
  }]);
  assert.throws(() => associations({ androidSha256: 'invalid', appleAppIdPrefix }));
  assert.throws(() => associations({ androidSha256, appleAppIdPrefix: '*' }));
});

test('only canonical task paths map to the existing web task handler', () => {
  const path = '/tasks/' + uuid;
  const route = matches(path)[0];
  assert.equal(route.status, 307);
  assert.equal(path.replace(new RegExp(route.src), route.headers.Location), '/?view=tasks&task=' + uuid);
  assert.ok(route.headers['Content-Security-Policy']);
  for (const other of ['/', '/index.html', '/sw.js', '/auth/recovery', '/login', '/tasks/123',
    '/tasks/', path + '/more', '/tasks/https://example.org', '/nested' + path, '/xwell-known/assetlinks.json']) {
    assert.ok(matches(other).every(r => r.continue && !r.headers.Location && !r.headers['Content-Type']));
  }
});

test('mobile metadata and redirect requests cannot overwrite the offline web shell', async () => {
  const origin = 'https://sys.muqam.net';
  const handlers = {};
  const self = { location: { origin }, addEventListener: (type, fn) => { handlers[type] = fn; } };
  runInNewContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), { self, URL });
  for (const path of ['/.well-known/' + android, '/.well-known/' + apple, '/tasks/' + uuid]) {
    for (const mode of ['navigate', 'cors']) {
      handlers.fetch({ request: { url: origin + path, method: 'GET', mode }, respondWith: () => assert.fail(path) });
    }
  }
});
