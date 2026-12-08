// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const config = JSON.parse(await readFile('web/site.json', 'utf8'));
const release = JSON.parse(await readFile('web/android/release.json', 'utf8'));
const output = resolve('dist/site');
const preview = join(output, 'mobile-preview');
const landing = join(output, 'android');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function androidTool(name) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) return name;
  const root = join(sdk, 'build-tools');
  const versions = (await readdir(root)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return join(root, versions[0], name);
}

async function verifyRelease() {
  if (!release) return null;
  let temp;
  try {
    const url = new URL(release.url);
    if (url.protocol !== 'https:' || url.username || url.password ||
        !/^[a-f0-9]{64}$/.test(release.sha256) || !/^[a-f0-9]{64}$/.test(release.certificateSha256)) {
      throw new Error('An HTTPS release URL and both SHA-256 fingerprints are required');
    }
    temp = await mkdtemp(join(tmpdir(), 'synapse-release-'));
    const apk = join(temp, 'release.apk');
    execFileSync('curl', ['--fail', '--silent', '--show-error', '--location', '--proto', '=https',
      '--proto-redir', '=https', '--max-time', '90', '--max-filesize', '209715200', '--output', apk, url.href]);
    if (sha256(await readFile(apk)) !== release.sha256) throw new Error('APK checksum mismatch');
    const signer = execFileSync(await androidTool('apksigner'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
    const fingerprints = [...signer.matchAll(/certificate SHA-256 digest: ([a-f0-9]{64})/g)];
    if (/Android Debug/i.test(signer) || !fingerprints.length ||
        !fingerprints.every(([, fingerprint]) => fingerprint === release.certificateSha256)) {
      throw new Error('APK release certificate mismatch');
    }
    const metadata = execFileSync(await androidTool('aapt'), ['dump', 'badging', apk], { encoding: 'utf8' });
    if (!metadata.startsWith(`package: name='${config.applicationId}' `)) throw new Error('APK package mismatch');
    if (/^application-debuggable/m.test(metadata)) throw new Error('Debuggable APK');
    return url.href;
  } catch (error) {
    console.warn(`Android download pending (${error.message})`);
    return null;
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true });
  }
}

const releaseUrl = await verifyRelease();
await mkdir(output, { recursive: true });
const expo = require.resolve('expo/bin/cli');
execFileSync(process.execPath, [expo, 'export', '--platform', 'web', '--max-workers', '2', '--output-dir', preview],
  { stdio: 'inherit', env: { ...process.env, EXPO_NO_TELEMETRY: '1' } });

await mkdir(landing, { recursive: true });
const template = await readFile('web/android/index.html', 'utf8');
const download = releaseUrl
  ? `<a class="action download" href="${releaseUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">Tải APK Android</a>`
  : '<button class="action download" type="button" disabled>Tải APK Android</button><p class="status">Đang chờ bản phát hành Android.</p>';
await writeFile(join(landing, 'index.html'), template.replace('<!-- ANDROID_DOWNLOAD -->', download));
await Promise.all([
  cp('web/android/qr.svg', join(landing, 'qr.svg')),
  cp('../LICENSE', join(landing, 'LICENSE')),
  cp('../NOTICE', join(landing, 'NOTICE')),
]);

const html = join(preview, 'index.html');
await writeFile(html, (await readFile(html, 'utf8')).replace('</body>',
  '<script defer src="/mobile-preview/register-sw.js"></script></body>'));
await writeFile(join(preview, 'register-sw.js'),
  'if ("serviceWorker" in navigator) navigator.serviceWorker.register("/mobile-preview/sw.js").catch(console.warn);\n');
const paths = (await readdir(preview, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
  .map((entry) => join(entry.parentPath, entry.name).slice(preview.length).split('/').map(encodeURIComponent).join('/'))
  .sort();
const contentHash = createHash('sha256');
for (const path of paths) contentHash.update(await readFile(preview + decodeURIComponent(path)));
const prefix = `${config.slug}-mobile-preview-`;
const worker = `const prefix = ${JSON.stringify(prefix)};
const cacheName = prefix + ${JSON.stringify(contentHash.digest('hex').slice(0, 16))};
const assets = new Set(${JSON.stringify(paths.map((path) => '/mobile-preview' + path))});
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...assets])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((name) => name.startsWith(prefix) && name !== cacheName)
    .map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && url.pathname === '/mobile-preview/') {
    event.respondWith(fetch(event.request).catch(() => caches.open(cacheName)
      .then((cache) => cache.match('/mobile-preview/index.html'))));
  } else {
    // URL.pathname can leave characters like @ unescaped, while the generated
    // precache manifest encodes each path segment.
    const path = url.pathname.split('/').map((part) => encodeURIComponent(decodeURIComponent(part))).join('/');
    if (assets.has(path)) event.respondWith(caches.open(cacheName).then(async (cache) =>
      await cache.match(path) || fetch(event.request)));
  }
});\n`;
await writeFile(join(preview, 'sw.js'), worker);
console.log(`${config.origin}/android/ and ${config.origin}/mobile-preview/ are built in dist/site`);
