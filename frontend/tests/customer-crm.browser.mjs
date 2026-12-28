// SEATMAP_SCREENSHOTS=/tmp/customer-crm node tests/customer-crm.browser.mjs dist-admin
// Serve the packaged app from disk. Every API read and write stays in this fixture.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { getAdminSessionPlan } from '../src/domain/adminMap/adminSessionPlan.js';
import { defaultGardenTables, defaultIndoorTables, defaultOpenTerraceTables } from '../src/domain/reservations/tableConfig.js';

const root = path.resolve(process.argv[2] || 'dist-admin');
const screenshots = process.env.SEATMAP_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });
const origin = 'http://127.0.0.1:39147';
const tenant = 'casa-di-fratelli';
const admin = '/r/' + tenant + '/admin';
const token = 'mock-test-session';
const savedTables = Object.entries({ indoor: defaultIndoorTables, garden: defaultGardenTables, openTerrace: defaultOpenTerraceTables })
  .flatMap(([area, tables]) => tables.map(t => ({ ...t, area, isActive: true })));
const plan = { ...getAdminSessionPlan({ loaded: true, savedTables }, { isCasa: true }), revision: 'local' };
const today = '2026-12-18';

function fixture() {
  const guest = { id: 1, guestName: 'Мария Иванова', phone: '+359 888 000 111', email: 'maria@example.test',
    birthDate: '1997-12-24', firstReservationAtUtc: '2025-06-02T18:20:00Z', lastReservationAtUtc: today,
    visits: 5, noShows: 3, recentNoShows: 3, isRegularCustomer: true, isVip: false, frequentNoShow: true,
    guestCancellations: 1, adminCancellations: 1, deletedCount: 1, attendanceRate: 63,
    staffNote: '', crmRevision: 0, marketingConsent: true,
    reservations: ['upcoming', 'visit', 'guestCancelled', 'adminCancelled', 'deleted', 'unknown',
      'noShow', 'noShow', 'noShow', 'visit', 'visit', 'visit', 'visit'].map((outcome, i) => ({
      id: 30 + i, outcome, status: outcome === 'visit' ? 'Released' : 'Approved', reservedTime: '19:30', tableIds: ['8'],
      reservedDate: i === 0 ? '2026-12-24' : i === 1 ? today : '2026-11-' + (29 - i), guestCount: 3, createdByAdmin: false,
    })) };
  return [guest, { id: 2, guestName: 'Петър Илиев', crmRevision: 0, isVip: true, phone: '0888000222', reservations: [] },
    { id: 3, guestName: 'Анна Александрова Димитрова', crmRevision: 0, phone: '0888000333', reservations: [] }];
}

async function check(browser, width, height, language, role = 'Owner') {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width <= 820, isMobile: width <= 820,
    serviceWorkers: 'block', locale: 'bg-BG', timezoneId: 'Europe/Sofia', reducedMotion: 'reduce' });
  page.setDefaultTimeout(30000);
  await page.clock.setFixedTime(new Date('2026-12-18T16:05:00Z'));
  const errors = [], writes = [], profiles = fixture();
  const flags = { frequentNoShow: true, recentNoShows: 3, isRegularCustomer: true, isVip: true };
  const booking = { id: 100, guestName: 'Анна', reservedDate: today, reservedTime: '17:00', guestCount: 2,
    tableIds: ['3'], area: 'indoor', status: 'Approved', createdByAdmin: false, ...flags };
  const rows = [booking, { ...booking, id: 101, reservedTime: '21:00', tableIds: ['5'] }];
  let reads = 0, conflict = false, archived = false;
  page.on('pageerror', err => errors.push(err.stack));
  await page.context().route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, method = req.method();
    const respond = (json, status = 200) => route.fulfill({ json, status, headers: {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS',
    } });
    if (p.startsWith('/api/')) {
      if (method === 'OPTIONS') return respond({});
      if (p.startsWith('/api/customers')) {
        if (role === 'Waiter' || req.headers()['x-tenant-id'] !== tenant || req.headers()['x-admin-token'] !== token) errors.push('Unauthorized ' + p);
        if (url.search && !/^\?revision=\d+$/.test(url.search)) errors.push('Contact in URL');
        if (method === 'GET') reads++;
      }
      if (method === 'GET') return respond({
        '/api/customers': archived ? profiles.slice(1) : profiles,
        '/api/customers/archive': archived ? [{ ...profiles[0], archivedAtUtc: today }] : [],
        '/api/branding': { name: 'Casa di Fratelli', timeZoneId: 'Europe/Sofia' },
        '/api/admin/context': { tenantId: tenant }, '/api/admin/me': { user: { role, id: 1, name: 'Team' } },
        '/api/product-tier': { tier: 'Pro', isPro: true }, '/api/floor-plan': plan,
        '/api/waitlist': { settings: { enabled: false, offerMinutes: 5 }, metrics: { waiting: 0, offered: 0 }, entries: [], zones: plan.zones },
        '/api/dining-orders': { role, items: [] }, '/api/pickup/orders': { pending: 0 },
        '/api/reservations': { role, items: rows, revision: 'local-' + rows.length },
        '/api/seasonal-zones': { closedAreas: [] }, '/api/restaurant-closure': { isActive: false },
      }[p] ?? []);
      if (method === 'POST' && p === '/api/customers/lookup') {
        return respond(req.postDataJSON().phone === '0888000111' ? { matched: true, ...flags } : { matched: false });
      }
      writes.push(p);
      if (method === 'POST' && ['/api/customers/1/archive', '/api/customers/1/restore'].includes(p)) {
        if (url.search !== '?revision=' + profiles[0].crmRevision) return respond({}, 409);
        archived = p.endsWith('/archive');
        profiles[0].crmRevision++;
        return respond({});
      }
      if (method === 'PATCH' && p === '/api/customers/1/crm') {
        const { isVip, staffNote, crmRevision } = req.postDataJSON();
        if (conflict) { profiles[0].staffNote = 'Колега'; profiles[0].crmRevision++; conflict = false; }
        if (crmRevision !== profiles[0].crmRevision) return respond({ code: 'CUSTOMER_CHANGED' }, 409);
        const saved = { id: 1, isVip, staffNote, crmRevision: crmRevision + 1 };
        Object.assign(profiles[0], saved);
        return respond(saved);
      }
      if (method === 'PATCH' && p === '/api/reservations/100/no-show') {
        rows[0] = { ...booking, isNoShow: true, status: 'Cancelled' };
        return respond({ id: 100 });
      }
    } else {
      const file = path.resolve(root, p === admin ? (existsSync(path.join(root, 'admin.html')) ? 'admin.html' : 'index.html') : '.' + p);
      if (method === 'GET' && url.origin === origin && file.startsWith(root + path.sep) && existsSync(file)) return route.fulfill({ path: file });
    }
    errors.push('Unexpected request ' + method + ' ' + p);
    return route.abort();
  });
  const button = name => page.getByRole('button', { name, exact: true }).first();
  const metric = key => page.locator('[data-crm-metric="' + key + '"] dd').innerText();
  const guest = page.locator('[data-crm-customer="1"]');
  const dialog = page.locator('dialog.crm-dialog[open]');
  const note = dialog.locator('textarea[name="staffNote"]');
  async function inspect(name) {
    await page.evaluate(() => document.fonts.ready);
    if (screenshots) await page.screenshot({ animations: 'disabled', fullPage: name === 'list',
      path: path.join(screenshots, 'crm-' + width + '-' + name + '.png') });
    const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open],.customer-tools,.crm-directory')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.tagName, el.className, el.scrollWidth, el.clientWidth]));
    assert.deepEqual(overflow, [], name);
  }
  try {
    await page.addInitScript(({ tenant, token }) => sessionStorage.setItem('seatmap:' + tenant + ':admin-token', token), { tenant, token });
    await page.goto(origin + admin + '?tab=customers');
    if (role === 'Waiter') {
      await page.locator('.admin-page').waitFor();
      assert.equal(reads, 0);
      assert.equal(await guest.count(), 0);
      return;
    }
    await guest.waitFor();
    if (language !== 'BG') await page.getByRole('button', { name: new RegExp(': ' + language + '$') }).click();
    if (width === 390) await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await inspect('list');
    if (await page.locator('.customer-stats-toggle').isVisible()) await page.locator('.customer-stats-toggle').click();
    assert.equal(await metric('visits'), '5');
    assert.equal(await metric('attendance'), '63%');
    for (const key of ['guestCancelled', 'adminCancelled', 'deleted']) assert.equal(await metric(key), '1');
    assert.equal(await metric('noShow'), '3');
    const period = page.locator('[name=customerPeriod]');
    await period.selectOption('today');
    assert.equal(await metric('visits'), '1');
    assert.equal(await metric('attendance'), '100%');
    await period.selectOption('all');
    for (const segment of ['vip', 'regular', 'upcomingGuests', 'frequentNoShow', 'noShows', 'cancellations', 'deleted', 'all']) {
      if (await page.locator('[name=guestSegment]').isVisible()) await page.locator('[name=guestSegment]').selectOption(segment);
      else await page.locator('[data-crm-segment="' + segment + '"]').click();
      assert.equal(await page.locator('[data-crm-customer]').count(), segment === 'all' ? 3 : 1);
    }
    await page.locator('input[name=customerSearch]').fill('0888000111');
    assert.equal(await page.locator('[data-crm-customer]').count(), 1);
    await guest.click();
    await dialog.waitFor();
    await inspect('detail');
    assert.ok(await dialog.locator('[data-crm-outcome="visit"]').count());
    await dialog.locator('[data-crm-vip]').click();
    await note.fill('До прозореца <script>test</script>');
    await dialog.locator('[data-crm-save]').click();
    await dialog.locator('[data-crm-save]').waitFor({ state: 'hidden' });
    assert.equal(profiles[0].isVip, true);
    assert.equal(profiles[0].staffNote, 'До прозореца <script>test</script>');
    conflict = true;
    await note.fill('На терасата');
    await dialog.locator('[data-crm-save]').click();
    await dialog.locator('[data-crm-current]').getByText('Колега', { exact: false }).first().waitFor();
    assert.equal(await note.inputValue(), 'На терасата');
    await inspect('conflict');
    await dialog.locator('[data-crm-rebase]').click();
    assert.equal(profiles[0].staffNote, 'Колега');
    await dialog.locator('[data-crm-save]').click();
    await dialog.locator('[data-crm-save]').waitFor({ state: 'hidden' });
    assert.equal(profiles[0].staffNote, 'На терасата');
    await dialog.locator('[data-crm-close]').click();
    assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes('На терасата')), false);
    if (width === 820) {
      await guest.click();
      await dialog.locator('.crm-more summary').click();
      page.once('dialog', d => d.accept());
      await dialog.locator('[data-crm-archive]').click();
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('.customer-modes button').last().click();
      await page.locator('.crm-archived button').click();
      await page.locator('.crm-archived').waitFor({ state: 'hidden' });
      assert.equal(archived, false);
      await page.locator('.customer-modes button').first().click();
      await guest.waitFor();
    }
    const before = reads;
    await page.goto(origin + admin + '?tab=reservations');
    await button('Нова резервация').click();
    const phone = page.locator('[name="reservationCreate.phone"]');
    await phone.fill('0888000111');
    const flag = page.locator('[data-guest-lookup] [data-guest-flag=noShow]');
    await flag.waitFor();
    assert.match(await flag.innerText(), /90.*3/);
    await phone.fill('0888000222');
    await flag.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-guest-notice]').count(), 0);
    assert.equal(reads, before);
    if (width === 820) {
      await button('Скрий').click();
      await page.locator('article.admin-rsv-row').first().locator('button').first().click();
      assert.equal(await page.locator('[data-mark-no-show="101"]').count(), 0);
      page.once('dialog', d => d.accept());
      await page.locator('[data-mark-no-show="100"]:visible').click();
      await page.locator('[data-mark-no-show="100"]:visible').waitFor({ state: 'hidden' });
      assert.equal(writes.at(-1), '/api/reservations/100/no-show');
      assert.ok(!writes.includes('/api/blacklist'));
    }
    assert.deepEqual(errors, []);
    console.log('PASS', width, language, role, 'customer interactions');
  } catch (e) {
    console.error(width, errors, (await page.locator('body').innerText()).slice(0, 360));
    if (screenshots) await page.screenshot({ path: path.join(screenshots, 'failure.png') });
    throw e;
  } finally { await page.close(); }
}

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  for (const config of [[820, 1024, 'BG'], [390, 844, 'RU'], [320, 700, 'RU'], [1024, 768, 'BG'], [1440, 960, 'EN'], [820, 1024, 'BG', 'Waiter']]) await check(browser, ...config);
} finally { await browser.close(); }
