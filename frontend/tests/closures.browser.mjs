// SEATMAP_SCREENSHOTS=/tmp/closures node tests/closures.browser.mjs dist-admin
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
const ids = area => plan.tables.filter(t => t.area === area).map(t => t.id);
const holidays = [
  { startDate: '2026-12-24', endDate: '2026-12-25', message: 'Уважаеми гости,\nНа 24 и 25 декември 2026 г. ресторантът ще бъде затворен.\nОчакваме ви отново на 26 декември.\nВесела Коледа!' },
  { startDate: '2026-12-31', endDate: '2027-01-01', message: 'Уважаеми гости,\nНа 31 декември 2026 г. и 1 януари 2027 г. ресторантът ще бъде затворен.\nОчакваме ви отново на 2 януари.\nВесели празници!' },
];
function periods(body) {
  return [body, ...body.additionalPeriods].map(({ startDate, endDate, message }) => ({ startDate, endDate, message }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}
function calendar(list, revision, enabled = true) {
  const [first, ...additionalPeriods] = list.map(p => ({
    ...p, reopenDate: new Date(Date.parse(p.endDate) + 86400000).toISOString().slice(0, 10),
  }));
  return { enabled, isActive: false, ...first, additionalPeriods, revision };
}
function visit(id, guestName, reservedDate, reservedTime, area, table) {
  return { id, guestName, reservedDate, reservedTime, area, tableIds: [table], guestCount: 3,
    status: 'Approved', createdByAdmin: false, bookingOrigin: 'guest' };
}
function block(id, reservedDate, reservedTime, area, tableIds, notes) {
  return { id, reservedDate, reservedTime, area, tableIds, notes, status: 'Approved', guestName: 'Admin block',
    phone: 'admin', guestCount: 0, createdByAdmin: true, bookingOrigin: 'staff' };
}

async function check(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width <= 820, isMobile: width <= 820,
    serviceWorkers: 'block', locale: 'bg-BG', timezoneId: 'Europe/Sofia', reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date('2026-12-18T10:05:00Z'));
  const errors = [], writes = [];
  const rows = [
    visit(1, 'Ива Колева', '2026-12-18', '18:30', 'indoor', '3'),
    visit(2, 'Петър Илиев', '2026-12-24', '13:00', 'garden', '35'),
    visit(3, 'Мария Стоянова', '2026-12-24', '19:30', 'indoor', '23'),
    visit(4, 'Ани Петрова', '2026-12-28', '12:00', 'garden', '42'),
    block(5, '2026-12-20', '13:00 - 15:00', 'garden', ids('garden'), 'Частно събитие'),
  ];
  let closedAreas = ['openTerrace'];
  let closure = calendar(holidays, 'v1');
  page.on('pageerror', err => errors.push(err.stack));
  await page.context().routeWebSocket('**/*', socket => {
    errors.push('Unexpected WebSocket');
    return socket.close();
  });
  await page.context().route('**/*', route => {
    const request = route.request(), url = new URL(request.url()), p = url.pathname, method = request.method();
    const respond = (json, status = 200) => route.fulfill({ json, status, headers: {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    } });
    if (p.startsWith('/api/')) {
      if (method === 'OPTIONS') return respond({});
      const role = 'Owner';
      if (method === 'GET') return respond({
        '/api/branding': { name: 'Casa di Fratelli', timeZoneId: 'Europe/Sofia' },
        '/api/admin/context': { tenantId: tenant }, '/api/admin/me': { user: { role, id: 1, name: 'Team' } },
        '/api/product-tier': { tier: 'Pro', isPro: true }, '/api/floor-plan': plan,
        '/api/waitlist': { settings: { enabled: false, offerMinutes: 5 }, metrics: { waiting: 0, offered: 0 }, entries: [], zones: plan.zones },
        '/api/dining-orders': { role, items: [] }, '/api/pickup/orders': { pending: 0 },
        '/api/reservations': { role, items: rows, revision: 'test-' + rows.length },
        '/api/seasonal-zones': { closedAreas }, '/api/restaurant-closure': closure,
      }[p] ?? []);
      if (request.headers()['x-tenant-id'] !== tenant || request.headers()['x-admin-token'] !== token) errors.push('Wrong session ' + p);
      const body = request.postDataJSON();
      writes.push({ p, body });
      if (method === 'PUT' && p === '/api/seasonal-zones/openTerrace') {
        closedAreas = body.closed ? ['openTerrace'] : [];
        return respond({ closedAreas });
      }
      if (method === 'POST' && p === '/api/reservations/block') {
        const { reservedDate, area, times, tableIds, note } = body;
        rows.push(block(6, reservedDate, times[0] + ' - ' + times.at(-1), area, tableIds, note));
        return respond({ created: 1, reservedDate, times, tableIds });
      }
      if (method === 'PUT' && p === '/api/restaurant-closure') {
        if (body.revision !== closure.revision) return respond({ code: 'CLOSURE_CHANGED' }, 409);
        closure = calendar(periods(body), 'v' + (Number(closure.revision.slice(1)) + 1), body.enabled);
        return respond(closure);
      }
    } else {
      const file = path.resolve(root, p === admin ? (existsSync(path.join(root, 'admin.html')) ? 'admin.html' : 'index.html') : '.' + p);
      if (method === 'GET' && url.origin === origin && file.startsWith(root + path.sep) && existsSync(file)) return route.fulfill({ path: file });
    }
    errors.push('Unexpected request ' + method + ' ' + p);
    return route.abort();
  });

  const workspace = page.locator('[data-availability]');
  const modal = page.locator('dialog[open]');
  const field = name => modal.locator('[name="' + name + '"]');
  const commit = modal.locator('[data-commit]');
  const dismiss = modal.locator('[data-dismiss]').first();
  const season = workspace.locator('[data-season="openTerrace"]');
  const add = workspace.locator('[data-new-closure]');
  const closedDays = () => workspace.locator('[data-day][data-kind="closed"]').evaluateAll(days => days.map(el => el.dataset.day));
  const holidayDays = ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'];
  const closeWith = async button => {
    await button.click();
    await modal.waitFor({ state: 'hidden' });
  };
  async function inspect(name, scope = modal) {
    await page.evaluate(() => document.fonts.ready);
    if (screenshots) await page.screenshot({ animations: 'disabled', fullPage: scope === workspace,
      path: path.join(screenshots, 'closures-' + width + '-' + name + '.png') });
    const problems = await scope.evaluate((root, width) => {
      const problems = [], doc = document.documentElement, rect = root.getBoundingClientRect();
      if (innerWidth > width + 1 || doc.scrollWidth > doc.clientWidth + 1 || root.scrollWidth > root.clientWidth + 1 ||
          rect.left < -1 || rect.right > doc.clientWidth + 1) problems.push('Horizontal overflow');
      if (root.matches('dialog') && (rect.top < -1 || rect.bottom > innerHeight + 1)) problems.push('Clipped dialog');
      const controls = [...root.querySelectorAll('button, input, select, textarea, summary')].filter(el => el.checkVisibility());
      const label = el => el.name || el.dataset.day || el.innerText.trim().slice(0, 32) || el.outerHTML.slice(0, 60);
      // Scrolled-out controls behind the dialog header/footer do not overlap a visible button.
      const bounds = controls.map(el => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        const visible = { left, right, top, bottom };
        for (let parent = el.parentElement; parent && parent !== root; parent = parent.parentElement) {
          if (getComputedStyle(parent).overflowY === 'visible') continue;
          const box = parent.getBoundingClientRect();
          visible.top = Math.max(visible.top, box.top);
          visible.bottom = Math.min(visible.bottom, box.bottom);
        }
        return visible;
      });
      controls.forEach((el, i) => {
        const a = bounds[i];
        if (a.left < rect.left - 1 || a.right > rect.right + 1) problems.push('Clipped ' + label(el));
        for (let j = i + 1; j < controls.length; j++) {
          const b = bounds[j];
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
            problems.push('Overlap ' + label(el) + ' / ' + label(controls[j]));
        }
      });
      return problems;
    }, width);
    assert.deepEqual(problems, [], width + ' ' + name + ': ' + problems.join(', '));
  }
  async function draft(start, end, text) {
    await field('startDate').fill(start);
    await field('endDate').fill(end);
    await field('message').fill(text);
  }
  async function checkTabletHeaderAndVisits() {
    const clipped = await page.locator('.admin-hero-panel').evaluate(panel => {
      const bounds = panel.getBoundingClientRect();
      return [...panel.querySelectorAll('button, .tenant-brand-logo, .admin-header-controls')].filter(el => {
        const box = el.getBoundingClientRect();
        return !el.checkVisibility() || box.top < Math.max(0, bounds.top) - 1 || box.bottom > bounds.bottom + 1 ||
          box.left < bounds.left - 1 || box.right > bounds.right + 1;
      }).map(el => el.getAttribute('aria-label') || el.className);
    });
    assert.deepEqual(clipped, [], 'Header controls must stay inside the tablet header');
    await workspace.locator('[data-show-visits]').click();
    await modal.getByText('Петър Илиев', { exact: true }).waitFor();
    await modal.getByText('Мария Стоянова', { exact: true }).waitFor();
    assert.doesNotMatch(await modal.innerText(), /Ива Колева|Ани Петрова|Admin block/);
    assert.equal(await commit.count(), 0, 'Viewing bookings is read-only');
    await inspect('visits');
    await closeWith(dismiss);
    assert.equal(writes.length, 0);
  }
  async function checkTabletActions() {
    const updated = periods(closure);
    const copy = { ...updated.at(-1), startDate: '2026-12-22', endDate: '2026-12-22' };
    const remove = workspace.locator('[data-remove-period]');
    const toggle = workspace.locator('[data-toggle-periods]');
    async function confirmAction(name, expected, enabled, previousCount) {
      await commit.waitFor();
      await inspect(name);
      assert.equal(writes.length, previousCount, name + ' requires explicit confirmation');
      const before = closure.revision;
      await closeWith(commit);
      assert.equal(writes.length, previousCount + 1);
      assert.equal(writes.at(-1).p, '/api/restaurant-closure');
      assert.equal(writes.at(-1).body.revision, before);
      assert.equal(writes.at(-1).body.enabled, enabled);
      assert.deepEqual(periods(closure), expected, name + ' changed unrelated dates');
    }

    // Copy the undated notice, then delete just its copy. Keep both holidays and the other terminal's edits.
    await workspace.locator('article').filter({ has: page.locator('[data-remove-period]') }).last()
      .getByRole('button', { name: /^Копирай/ }).click();
    assert.equal(await field('message').inputValue(), copy.message);
    await field('startDate').fill(copy.startDate);
    await field('endDate').fill(copy.endDate);
    await confirmAction('copy', [copy, ...updated], true, 4);
    assert.deepEqual(await closedDays(), [copy.startDate, ...holidayDays]);
    await remove.first().click();
    await confirmAction('remove', updated, true, 5);
    assert.deepEqual(await closedDays(), holidayDays);
    await toggle.click();
    await confirmAction('pause', updated, false, 6);
    assert.deepEqual(await closedDays(), []);
    assert.equal(await workspace.locator('[data-day][data-kind="hours"]').count(), 2);
    await toggle.click();
    await confirmAction('resume', updated, true, 7);
    assert.deepEqual(await closedDays(), holidayDays);
  }
  try {
    await page.addInitScript(({ tenant, token }) => sessionStorage.setItem('seatmap:' + tenant + ':admin-token', token), { tenant, token });
    await page.goto(origin + admin + '?tab=block');
    await workspace.locator('[data-day="2026-12-24"][data-kind="closed"][aria-label*="Резервации 2"]').click();
    assert.equal(await workspace.locator('[aria-current="date"]').getAttribute('data-day'), '2026-12-18');
    assert.equal(await workspace.locator('[data-day="2026-12-24"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await workspace.locator('[data-day="2026-12-20"]').getAttribute('data-kind'), 'hours');
    assert.deepEqual(await closedDays(), holidayDays);
    await season.getByText('Скрита', { exact: true }).waitFor();
    assert.equal(await workspace.locator('[data-season]').count(), 3);
    assert.deepEqual(await workspace.locator('.av-totals strong').allTextContents(), ['2', '6', '2/3']);
    await inspect('calendar', workspace);
    if (width === 820) await checkTabletHeaderAndVisits();
    await add.click();
    assert.equal(await field('startDate').inputValue(), '2026-12-24');
    await field('endDate').fill('2026-12-25');
    await field('message').fill('Промяна в работното време');
    assert.ok(await commit.isDisabled(), 'Overlapping dates must not save');
    await modal.locator('summary').click();
    assert.deepEqual(await modal.locator('details li b').allTextContents(), ['Петър Илиев', 'Мария Стоянова']);
    await inspect('overlap');
    await draft('2026-12-26', '2026-12-26', 'Продължение');
    assert.ok(await commit.isDisabled(), 'Adjacent periods must be merged');
    await closeWith(dismiss);

    await season.click();
    await commit.waitFor();
    await inspect('season');
    await closeWith(dismiss);
    assert.deepEqual(writes, [], 'Selection, overlap and cancellation must not mutate the calendar');
    await season.click();
    await closeWith(commit);
    assert.deepEqual(writes, [{ p: '/api/seasonal-zones/openTerrace', body: { closed: false } }]);
    await season.getByText('Видима', { exact: true }).waitFor();

    await workspace.locator('[data-day="2026-12-28"]').click();
    await add.click();
    await modal.locator('[data-mode="hours"]').click();
    assert.equal(await field('reservedDate').inputValue(), '2026-12-28');
    await modal.locator('button[data-area="indoor"]').click();
    await field('startTime').selectOption('18:00');
    await field('endTime').selectOption('20:00');
    await inspect('hours');
    await closeWith(commit);
    const { p, body } = writes[1];
    assert.equal(p, '/api/reservations/block');
    assert.equal(body.reservedDate, '2026-12-28');
    assert.equal(body.area, 'indoor');
    assert.deepEqual(body.times, ['18:00', '19:00', '20:00']);
    assert.deepEqual([...body.tableIds].sort(), ids('indoor').sort());
    await workspace.locator('[data-day="2026-12-28"][data-kind="hours"]').waitFor();

    const extra = { startDate: '2027-01-04', endDate: '2027-01-05', message: 'Затворено за профилактика.' };
    await add.click();
    await modal.locator('[data-mode="period"]').click();
    await draft(extra.startDate, extra.endDate, extra.message);
    await inspect('period');
    await closeWith(commit);
    assert.equal(writes[2].p, '/api/restaurant-closure');
    assert.equal(writes[2].body.enabled, true);
    assert.equal(writes[2].body.revision, 'v1');
    assert.deepEqual(periods(writes[2].body), [...holidays, extra]);

    // Another terminal changes the calendar while this editor has an unsaved draft.
    await add.click();
    const note = 'Нова промяна на графика';
    await draft('2027-01-09', '2027-01-10', note);
    closure = calendar([...holidays, { ...extra, endDate: '2027-01-06' }], 'v3');
    const [reloaded] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/restaurant-closure') && r.request().method() === 'GET'),
      commit.click(),
    ]);
    assert.equal((await reloaded.json()).revision, 'v3');
    await modal.getByRole('alert').first().waitFor();
    assert.equal(await field('message').inputValue(), note);
    assert.equal(await field('startDate').inputValue(), '2027-01-09');
    assert.ok(await commit.isDisabled(), 'Stale calendar must not be resubmitted');
    await inspect('conflict');
    await closeWith(dismiss);
    await workspace.locator('[data-day="2027-01-06"][data-kind="closed"]').waitFor();
    assert.equal(writes.length, 4);
    assert.equal(writes[3].p, '/api/restaurant-closure');
    assert.equal(writes[3].body.revision, 'v2');
    assert.equal(closure.revision, 'v3');
    if (width === 820) await checkTabletActions();
    assert.deepEqual(errors, []);
    console.log('Closure calendar OK', width, height);
  } catch (error) {
    console.error(width, errors, writes);
    throw error;
  } finally { await page.close(); }
}

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  for (const [width, height] of [[820, 1024], [390, 844], [1440, 960]]) await check(browser, width, height);
} finally { await browser.close(); }
