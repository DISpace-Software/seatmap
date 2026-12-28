// Synthetic local acceptance only: this suite creates tasks/messages and time entries.
// Start the connected Flutter web build on 5190 and the acceptance API on 5188.
// Run from the repository with node apps/ekipo_mobile/tool/check_connected_web.cjs.
const { chromium } = require('../../../frontend/node_modules/playwright');
const webUrl = process.env.EKIPO_TEST_WEB_URL || 'http://127.0.0.1:5190';
const apiUrl = process.env.EKIPO_TEST_API_URL || 'http://127.0.0.1:5188';
for (const url of [webUrl, apiUrl]) {
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
    throw Error('This mutating suite is restricted to local acceptance hosts.');
  }
}
const password = process.env.EKIPO_TEST_PASSWORD || 'Ekipo-Test-2026!';
const ownerEmail = process.env.EKIPO_TEST_OWNER || 'owner@ekipo.test';
const workerEmail = process.env.EKIPO_TEST_WORKER || 'worker@ekipo.test';
const fs = require('node:fs');
const path = require('node:path');
const shots = process.env.EKIPO_SCREENSHOTS || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ekipo-acceptance-'));
fs.mkdirSync(shots, { recursive: true });
const snap = async (page, name) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shots, name + '.png') });
};
const label = (page, text) => page.getByLabel(text, { exact: false }).or(page.getByText(text, {exact:false})).first();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const tab = (page, name) => page.getByRole('tab', { name, exact: true });
// Flutter keeps hidden autofill inputs outside its semantics tree. Restrict typing
// to the active semantic fields instead of selecting the first DOM textbox.
const fields = page => page.locator('flt-semantics input, flt-semantics textarea');

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  try {
    async function login(email) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
      // Refuse to send even test credentials to a build compiled for production.
      await context.route('**/*', async route => {
        const source = new URL(route.request().url());
        if (source.origin === new URL(webUrl).origin && route.request().method() === 'GET') return route.continue();
        if (source.protocol === 'blob:' || source.protocol === 'data:') return route.continue();
        if (source.origin !== 'http://127.0.0.1:5188' || !source.pathname.startsWith('/api/')) return route.abort();
        const response = await route.fetch({ url: `${apiUrl}${source.pathname}${source.search}`, maxRedirects: 0 });
        await route.fulfill({ response });
      });
      const page = await context.newPage();
      page.on('pageerror', error => console.error('PAGE ERROR', error.message));
      page.on('response', response => {
        if ((response.url().includes('/api/ekipo') || response.url().endsWith('/api/admin/login')) && response.request().method() !== 'GET') {
          console.log('MUTATION', response.status(), new URL(response.url()).pathname);
        }
      });
      await page.goto(webUrl);
      await page.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 60000 });
      await page.locator('flt-semantics-placeholder').evaluate(element => element.click());
      await button(page, 'Вход').waitFor();
      await page.waitForTimeout(1450);
      if (email === ownerEmail) await snap(page, 'login');
      await fields(page).nth(0).click();
      await page.waitForTimeout(300);
      await page.keyboard.insertText(email);
      await fields(page).nth(1).click();
      await page.waitForTimeout(300);
      await page.keyboard.insertText(password);
      await button(page, 'Вход').click();
      await page.getByRole('tab', { name: 'Задачи', exact: true }).waitFor({ timeout: 30000 });
      return page;
    }
    const owner = await login(ownerEmail);
    const worker = await login(workerEmail);
    console.log('PASS two authenticated identities');

    await owner.mouse.move(0,0);
    await snap(owner, 'owner-today');
    await tab(owner, 'Задачи').click();
    await button(owner, 'Нова задача').click();
    const title = `Acceptance task ${Date.now()}`;
    await owner.getByRole('textbox', {name: /Заглавие/}).click();
    await owner.waitForTimeout(300);
    await owner.keyboard.insertText(title);
    await button(owner, 'Създай задача').click();
    await owner.waitForTimeout(500);
    await owner.getByRole('textbox', {name: /Търсене на задачи/}).click();
    await owner.waitForTimeout(300);
    await owner.keyboard.insertText(title);
    await owner.mouse.click(180, 120);
    await label(owner, title).waitFor();
    await tab(worker, 'Задачи').click();
    await worker.getByRole('textbox', {name: /Търсене на задачи/}).click();
    await worker.waitForTimeout(300);
    await worker.keyboard.insertText(title);
    await worker.mouse.click(180, 120);
    await label(worker, title).waitFor({ timeout: 20000 });
    console.log('PASS task sync owner -> worker');

    await tab(owner, 'Чат').click();
    await button(owner, 'Изпрати').waitFor();
    await owner.waitForTimeout(500);
    const message = `Acceptance message ${Date.now()}`;
    await owner.getByRole('textbox', {name:'Съобщение…', exact:true}).click();
    await owner.waitForTimeout(500);
    await owner.keyboard.type(message, {delay: 25});
    await owner.waitForTimeout(100);
    await button(owner, 'Изпрати').click();
    const synced = worker.waitForResponse(async response => response.url().endsWith('/api/ekipo/workspace') && response.status() === 200 && (await response.json()).messages.some(item => item.text === message), {timeout: 20000});
    await tab(worker, 'Чат').click();
    await synced;
    await worker.waitForTimeout(500);
    await snap(worker, 'worker-chat');
    console.log('PASS message sync owner -> worker');
    await snap(owner, 'owner-chat');

    await button(owner, 'Гласово съобщение').last().click();
    await button(owner, 'Запиши').click();
    await button(owner, 'Спри').waitFor();
    await owner.waitForTimeout(1500);
    await button(owner, 'Спри').click();
    const voiceResponse = owner.waitForResponse(response => response.url().endsWith('/api/ekipo/voice') && response.request().method() === 'POST');
    await button(owner, 'Изпрати').last().click();
    const uploaded = await voiceResponse;
    if (uploaded.status() !== 200) throw Error(`Voice upload failed: ${uploaded.status()}`);
    const uploadedBody = await uploaded.json();
    const voice = uploadedBody.messages.filter(item => item.voice).at(-1);
    if (!voice) throw Error('Uploaded voice missing from snapshot');
    await worker.waitForTimeout(9000);
    const playbackResponse = worker.waitForResponse(response => response.url().includes('/api/ekipo/voice/') && response.request().method() === 'GET');
    await button(worker, 'Гласово съобщение').first().click();
    if ((await playbackResponse).status() !== 200) throw Error('Voice retrieval failed');
    await button(worker, 'Пусни').first().click();
    console.log('PASS fake microphone recording, upload and other-user playback');

    await tab(worker, 'Днес').click();
    await button(worker, 'Започни смяна').click();
    await button(worker, 'Приключи смяната').waitFor();
    await button(worker, 'Приключи смяната').click();
    await button(worker, 'Започни смяна').waitFor();
    console.log('PASS server clock in/out');

    await tab(owner, 'Профил').click();
    await owner.getByRole('button', { name: /Заплати на екипа/ }).click();
    await label(owner, 'Test Worker').waitFor();
    await snap(owner, 'payroll');
    console.log('PASS owner payroll UI');

    await tab(worker, 'Профил').click();
    if (await worker.getByRole('button', { name: /Заплати на екипа/ }).count()) throw Error('Payroll leaked');
    const revoked = worker.waitForResponse(r => r.url().endsWith('/api/ekipo/logout') && r.request().method() === 'POST');
    await button(worker, 'Изход').click();
    if ((await revoked).status() !== 204) throw Error('Server did not revoke the worker session');
    await button(worker, 'Вход').waitFor({ timeout: 30000 });
    console.log('PASS worker role and logout');
  } catch (error) {
    for (const [index, context] of browser.contexts().entries()) {
      for (const page of context.pages()) {
        await snap(page, 'failure-' + index);
        if (process.env.EKIPO_SHOW_ROLES) console.log('UI', await page.locator('body').ariaSnapshot());
      }
    }
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
