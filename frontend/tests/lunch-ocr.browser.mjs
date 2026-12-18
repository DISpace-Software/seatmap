// Exercise the packaged worker, WASM and Bulgarian model with synthetic input.
// No backend, restaurant files, installed fonts beyond the browser or external CDN.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';

const assets = path.resolve(process.argv[2] || 'dist-admin', 'assets');
const entry = readdirSync(assets).find(name => /^scan-[\w-]+\.js$/.test(name));
assert.ok(entry, 'Recognition must be a separate lazy chunk');
const base = 'http://127.0.0.1:39147';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  const page = await browser.newPage();
  const blocked = [];
  const paths = [];
  page.on('pageerror', error => blocked.push(error.message));
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.href === base + '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    const file = path.resolve(assets, url.pathname.slice('/assets/'.length));
    if (url.origin !== base || !url.pathname.startsWith('/assets/') || !file.startsWith(assets + path.sep) ||
        req.method() !== 'GET' || url.search) {
      blocked.push(req.method() + ' ' + url.origin);
      return route.abort();
    }
    paths.push(url.pathname);
    return route.fulfill({ path: file });
  });
  await page.goto(base);
  const output = await page.evaluate(async url => {
    const { scanLunch } = await import(url);
    const canvas = document.createElement('canvas');
    canvas.width = 1240;
    canvas.height = 390;
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#000';
    c.font = '44px Arial, sans-serif';
    c.fillText('Пилешка супа 4,95', 50, 90);
    c.fillText('Ризото с гъби 9,50', 50, 190);
    c.fillText('Домашна торта 4,20', 50, 290);
    const photo = canvas.toDataURL();
    const controller = new AbortController();
    controller.abort();
    const cancelled = await scanLunch(photo, () => {}, controller.signal).catch(e => e.name);
    const progress = [];
    const result = await scanLunch(photo, value => progress.push(value));
    return { cancelled, progress, dishes: result.dishes };
  }, base + '/assets/' + entry);
  assert.deepEqual(blocked, []);
  assert.equal(output.cancelled, 'AbortError');
  assert.equal(output.progress.at(-1), 100);
  assert.ok(paths.some(p => p.endsWith('/bul.traineddata.gz')));
  assert.ok(paths.some(p => p.endsWith('-lstm.wasm.js')));
  assert.ok(output.dishes.some(d => /супа/iu.test(d.name) && d.priceMinor === 495), JSON.stringify(output.dishes));
  console.log('Packaged staff OCR recognized a Bulgarian dish and price using only local assets.');
} finally {
  await browser.close();
}
