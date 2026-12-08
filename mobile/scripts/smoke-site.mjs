// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const config = JSON.parse(await readFile('web/site.json', 'utf8'));
const release = JSON.parse(await readFile('web/android/release.json', 'utf8'));
const resolveBrowserPackage = createRequire(join(resolve(process.env.PLAYWRIGHT_CORE_PATH || 'node_modules/playwright-core'), 'package.json'));
const decodeQR = resolveBrowserPackage('jsqr');
const root = resolve('dist/site');
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf',
};
const server = createServer(async (request, response) => {
  try {
    let pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = resolve(root, '.' + pathname);
    if (!file.startsWith(root + sep)) throw new Error('outside the site');
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const local = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const publicRequests = [];
  const failures = [];
  const assetErrors = [];
  let offline = false;
  page.on('pageerror', (error) => failures.push(error.stack ?? error.message));
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === local && url.pathname.startsWith('/mobile-preview/') && response.status() >= 400) {
      assetErrors.push(`${url.pathname} returned ${response.status()}`);
    }
  });
  const api = new URL(config.apiCheck);
  await page.route((url) => url.origin === api.origin && (url.pathname.startsWith('/v1/') || url.pathname === '/ready'),
    async (route) => {
      const request = route.request();
      if (request.method() !== 'GET' || request.headers().authorization) {
        failures.push(`Unexpected preview request: ${request.method()} ${request.url()}`);
        return route.abort();
      }
      if (offline) return route.abort('internetdisconnected');
      try {
        // Exercise the real public endpoint. Use the deployment origin for
        // CORS, then permit the localhost static server in this test browser.
        const response = await route.fetch({ headers: { ...request.headers(), origin: config.origin }, timeout: 18_000 });
        publicRequests.push({ url: request.url(), status: response.status() });
        return route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': local } });
      } catch {
        return route.abort();
      }
    });

  await page.goto(local + '/android/');
  const qr = page.getByRole('img', { name: /Mã QR/ });
  await qr.waitFor();
  await qr.evaluate((img) => img.decode());
  const bitmap = await qr.evaluate((img) => {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return { data: Array.from(pixels.data), width: canvas.width, height: canvas.height };
  });
  const decoded = decodeQR(Uint8ClampedArray.from(bitmap.data), bitmap.width, bitmap.height);
  assert.equal(decoded?.data, config.origin + '/android/');
  const download = page.getByRole('link', { name: 'Tải APK Android' });
  if (await download.count()) assert.equal(await download.getAttribute('href'), release?.url);
  else assert(await page.getByRole('button', { name: 'Tải APK Android' }).isDisabled());
  await page.getByRole('link', { name: 'Xem trên web' }).click();
  await page.waitForURL(local + '/mobile-preview/');

  await page.goto(local + '/mobile-preview/#/' + config.previewRoute);
  await page.getByText(config.previewHeading, { exact: true }).first().waitFor({ timeout: 30_000 });
  await page.getByText(/Cập nhật lần cuối/).first().waitFor({ timeout: 30_000 });
  assert(publicRequests.some(({ url, status }) => new URL(url).pathname === api.pathname && status === 200),
    'Expected a successful public API read');
  await page.reload();
  await page.getByText(config.previewHeading, { exact: true }).first().waitFor();
  assert.equal(new URL(page.url()).hash, '#/' + config.previewRoute);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 30_000 });
  offline = true;
  await context.setOffline(true);
  await page.reload();
  await page.getByText(config.previewHeading, { exact: true }).first().waitFor();
  await page.getByText(/Cập nhật lần cuối/).first().waitFor();
  assert.deepEqual(failures, []);
  assert.deepEqual(assetErrors, []);
  console.log(`Verified /android/ and /mobile-preview/#/${config.previewRoute}, public GETs, refresh and offline reload`);
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
