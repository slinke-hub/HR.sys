import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Only reviewed public release identifiers belong here. Leave either null
// until that signed app can handle authorized task links on sys.muqam.net.
const release = { androidSha256: null, appleAppIdPrefix: null };
const application = 'net.muqam.hr.mobile';

export function associations({ androidSha256, appleAppIdPrefix }) {
  const android = [];
  const apple = { applinks: { details: [] } };
  if (androidSha256 !== null) {
    if (typeof androidSha256 !== 'string' || !/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(androidSha256) ||
        /^(..)(?::\1){31}$/.test(androidSha256)) throw new Error('Invalid Android signing certificate fingerprint');
    android.push({
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: application, sha256_cert_fingerprints: [androidSha256] },
    });
  }
  if (appleAppIdPrefix !== null) {
    if (typeof appleAppIdPrefix !== 'string' || !/^[A-Z0-9]{10}$/.test(appleAppIdPrefix) ||
        /^(.)\1{9}$/.test(appleAppIdPrefix)) throw new Error('Invalid Apple App ID prefix');
    apple.applinks.details.push({
      appIDs: [appleAppIdPrefix + '.' + application],
      components: [{ '/': '/tasks/????????-????-????-????-????????????' }],
    });
  }
  return { 'assetlinks.json': android, 'apple-app-site-association': apple };
}

export async function writeAppLinks(site, environment) {
  const directory = join(site, '.well-known');
  const files = associations(environment === 'production' ? release : { androidSha256: null, appleAppIdPrefix: null });
  await mkdir(directory, { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    await writeFile(join(directory, name), JSON.stringify(body) + '\n', { flag: 'wx' });
  }
}
