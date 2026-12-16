// Test the release artifacts, with every non-local connection intercepted.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { CASA_BRANDING } from '../src/config/tenantBranding.js';

const [target, directory] = process.argv.slice(2);
assert.ok(['casa', 'cofein'].includes(target) && directory);
const root = path.resolve(directory);
const cofein = target === 'cofein';
const types = { '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.html':'text/html',
  '.woff2':'font/woff2', '.webp':'image/webp', '.png':'image/png', '.jpg':'image/jpeg' };
const server = createServer(async (req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(root, '.' + (name === '/' ? '/index.html' : name));
  try {
    assert.ok(file.startsWith(root + path.sep));
    const data = await readFile(file);
    res.writeHead(200, {'Content-Type': types[path.extname(file)] || 'application/octet-stream'});
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
try {
  for (const width of [375, 1440]) {
    const page = await browser.newPage({viewport:{width,height:812}, isMobile:width < 600, hasTouch:width < 600});
    const errors = [];
    const resources = new Set();
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => {
      if (r.status() >= 400) errors.push(r.url());
      if (r.url().startsWith(base)) resources.add(new URL(r.url()).pathname);
    });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (!url.pathname.startsWith('/api/') || !['GET','OPTIONS'].includes(route.request().method())) {
        errors.push('Unexpected request: ' + url.pathname);
        return route.abort();
      }
      const brand = cofein ? { name: 'Cofein' } : {...CASA_BRANDING, afternoonOfferEnabled:true};
      const data = url.pathname.endsWith('/branding') ? brand : url.pathname.endsWith('closure') ? {isActive:false} : [];
      return route.fulfill({ json:data, headers:{'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'*'} });
    });
    page.setDefaultTimeout(7500);
    await page.goto(base, {waitUntil:'networkidle'});
    await page.locator('h1').waitFor();
    assert.equal(await page.locator('h1').count(),1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const sizes = await Promise.all([...resources].map(async name => (await stat(path.join(root, name === '/' ? 'index.html' : name))).size));
    const bytes = sizes.reduce((n,x)=>n+x,0);
    console.log(target, width, 'initial uncompressed static bytes with API fixtures',bytes);
    assert.ok(bytes < (cofein ? 850000 : 2000000));
    if (process.env.SEATMAP_SCREENSHOTS)
      await page.screenshot({path:path.join(process.env.SEATMAP_SCREENSHOTS,target + width + '.png')});
    if (cofein) {
      assert.ok(![...resources].some(x => /^\/cofein\/(wooden-room|bar|garden)-/.test(x)),
        'Below-fold photos should wait for scroll');
      await page.locator('.hero-actions .text-link').click();
      await page.locator('#cofein-menu-search').fill('espreso');
      await page.getByText('Потърси в бара').click();
      await page.locator('.menu-dish h4').first().waitFor();
      assert.equal(await page.locator('#cofein-menu-search').inputValue(), 'espreso');
      await page.keyboard.press('Escape');
      await page.locator('.menu-modal').waitFor({state:'hidden'});
      for (const section of ['spaces', 'gallery', 'visit']) {
        await page.locator('#'+section).scrollIntoViewIfNeeded();
        await page.waitForFunction(id => {
          const photos = document.querySelectorAll('#'+id+' img');
          return photos.length > 0 && [...photos].every(i => i.complete && i.naturalWidth);
        }, section);
      }
    } else {
      assert.ok(![...resources].some(x => /AdminPage-|gallery-.*png|award-.*png|restaurant-terrace.jpg/.test(x)));
      const banner = page.locator('aside[aria-label="Бисквитки"]');
      assert.ok((await banner.boundingBox()).height < 205);
      await page.locator('.afternoon-offer summary').click();
      await page.locator('.afternoon-offer details[open]').waitFor();
      await page.locator('.afternoon-offer summary').click();
      await banner.getByText(width < 600 ? 'Отказвам' : 'Приемам',{exact:true}).click();
      assert.equal((await page.context().cookies()).find(c=>c.name==='casa_cookie_consent').value,
        width < 600 ? 'rejected' : 'accepted');
      for (const section of ['gallery','awards']) {
        await page.locator('#'+section).scrollIntoViewIfNeeded();
        await page.waitForFunction(id => [...document.querySelectorAll('#'+id+' img')].every(i => i.complete && i.naturalWidth), section);
      }
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await page.locator('header').getByText(/^Резервирай( маса)?$/).filter({visible:true}).first().click();
      await page.waitForURL('**/reservation');
      await page.waitForFunction(()=>document.querySelector('link[rel=canonical]').href==='https://casadifratelli.bg/reservation');
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally { await browser.close(); server.close(); }
