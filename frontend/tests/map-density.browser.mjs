// SEATMAP_SCREENSHOTS=/tmp/density node tests/map-density.browser.mjs dist-admin [casa-dense]
// Every route, including the API, stays offline. Zoom uses the app's own controls.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { getAdminSessionPlan } from '../src/domain/adminMap/adminSessionPlan.js';
import { defaultGardenTables, defaultIndoorTables, defaultOpenTerraceTables, indoorGroups } from '../src/domain/reservations/tableConfig.js';

const root = path.resolve(process.argv[2] || 'dist-admin');
const origin = 'http://127.0.0.1:39147';
const screenshots = process.env.SEATMAP_SCREENSHOTS;
const savedTables = Object.entries({ indoor: defaultIndoorTables, garden: defaultGardenTables, openTerrace: defaultOpenTerraceTables })
  .flatMap(([area, tables]) => tables.map(t => ({...t, area, isActive: true})));
// Only public table IDs and coordinates. Keep the Cyrillic а in 29а and Latin a in 24a.
const denseTables = Object.entries({
  indoor: [
    ['1',83,12], ['2',83,22], ['3',83,32], ['4',83,42], ['5',53.6,15.9], ['6',53.5,26.7],
    ['7',53,45.1], ['8',16.2,11], ['9',16.4,20.8], ['10',16.8,30], ['11',16.9,39.4],
    ['20',82,60], ['21',82,70], ['22',82,80], ['23',82,90], ['24',57.8,60.1],
    ['25',57.7,81.5], ['26',57.8,90.7], ['27',30.6,89.9], ['28',16,90], ['29',16,80],
    ['29а',29.8,79.8], ['24a',57.9,69.2],
  ],
  garden: [
    ['42',17,22], ['43',17,42], ['44',17,62], ['45',17,82], ['38',38,24], ['39',38,44],
    ['40',38,64], ['41',38,84], ['34',59,24], ['35',59,44], ['36',59,64], ['37',59,84],
    ['30',78,22], ['31',78,42], ['32',78,62], ['33',78,82], ['30aa',67.7,9.8], ['34aa',44.9,9.8],
  ],
  openTerrace: [
    ['50',87.1,23], ['51',72.7,23.1], ['52',87.4,46.1], ['53',72.8,45.7], ['60',39.1,22.6],
    ['61',29.1,22.6], ['62',19.3,22.9], ['63',9.6,23.2], ['64',9.6,46.2], ['65',19.6,46.1],
  ],
}).flatMap(([area, coords]) => coords.map(([id,x,y]) => ({id, x, y, area, seats: 4, isActive: true})));
const denseGroups = [['5','6'], ['20','21','22','23'], ['24','24a'], ['29','29а']];
const casa = getAdminSessionPlan({loaded: true, savedTables}, {isCasa: true});
const plans = {
  'casa-di-fratelli': casa,
  'casa-dense': {...casa, tables: denseTables, combinations: denseGroups},
  cofein: JSON.parse(readFileSync(new URL('../../docs/cofein-floor-plan.initial.json', import.meta.url))),
};

function fullShift(plan) {
  const names = ['Александра-Мария Стоянова-Димитрова', 'Иво Колев', 'Елена Петрова', 'María de los Ángeles Fernández'];
  const rows = [];
  function visit(table, tableIds, isArrived, reservedTime = isArrived ? '17:00' : '20:30') {
    const id = rows.length + 1;
    const guestCount = plan.tables.filter(t => tableIds.includes(t.id)).reduce((n, t) => n + t.seats, 0);
    rows.push({id, tableIds, guestCount, guestName: names[id % names.length] + ' ' + id, area: table.area, isArrived,
      reservedDate: '2026-12-16', reservedTime, status: 'Approved',
      createdByAdmin: false, bookingOrigin: 'guest'});
  }
  for (const [index, t] of plan.tables.entries()) {
    const groups = plan === plans['casa-dense'] ? denseGroups : indoorGroups;
    const group = groups.find(ids => ids.includes(t.id)) || [t.id];
    if (t.id === group[0]) visit(t, group, true);
    if (['24a','30aa'].includes(t.id)) {
      // Exercise two-digit counters next to both three- and four-character IDs.
      for (let n = 0; n < 9; n++) visit(t, [t.id], false, (20 + Math.floor(n / 4)) + ':' + ['00','15','30','45'][n % 4]);
    } else if (index % 2 === 0) visit(t, [t.id], false);
  }
  return rows;
}

async function mock(page, tenant, mode, plan, rows, errors) {
  const role = 'Owner';
  const data = {
    '/api/waitlist': {settings: {enabled: false, offerMinutes: 5}, metrics: {waiting: 0, offered: 0}, entries: [], zones: plan.zones},
    '/api/branding': {name: tenant === 'cofein' ? 'Cofein' : 'Casa di Fratelli', timeZoneId: 'Europe/Sofia'},
    '/api/admin/context': {tenantId: tenant}, '/api/admin/me': {user: {role, id: 1, name: 'Team'}},
    '/api/product-tier': {tier: 'Pro', isPro: true}, '/api/floor-plan': {...plan, revision: 'local'},
    '/api/reservations': {role, items: rows, revision: 'test'}, '/api/seasonal-zones': {closedAreas: []},
    '/api/dining-orders': {role, items: []}, '/api/restaurant-closure': {isActive: false},
  };
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (!['GET','OPTIONS'].includes(req.method())) {
      errors.push('Unexpected write ' + p);
      return route.abort();
    }
    if (p.startsWith('/api/')) return route.fulfill({json: data[p] ?? [], headers: {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS',
    }});
    const file = path.resolve(root, p === '/r/'+tenant+'/admin' ? (existsSync(path.join(root,'admin.html')) ? 'admin.html' : 'index.html') : '.'+p);
    if (url.origin !== origin || !file.startsWith(root+path.sep) || !existsSync(file)) {
      errors.push('Unknown ' + p);
      return route.abort();
    }
    return route.fulfill({path: file});
  });
  await page.addInitScript(({tenant, mode}) => {
    const prefix = 'seatmap:' + tenant + ':';
    sessionStorage.setItem(prefix + 'admin-token', 'mock-test-session');
    const key = tenant === 'cofein' ? 'cofein-admin-map-view-mode-v1' : 'casa-admin-map-view-mode';
    localStorage.setItem(prefix + key, mode);
  }, {tenant, mode});
}

// Measure post-transform CSS pixels. A badge can sit on its own table edge, but
// the number must remain clear. Cofein's SVG includes transparent margins and
// chairs, so measure the painted tabletop and its separate number.
function measure(surface, {rows, expectedIds, fixed}) {
  const issues = [], boxes = [];
  const viewport = surface.getBoundingClientRect();
  const shown = el => el?.checkVisibility({opacityProperty: true, visibilityProperty: true});
  const intersect = (a, b) => ({
    left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
  });
  const overlaps = r => r.right - r.left > 1 && r.bottom - r.top > 1;
  const add = (kind, id, rect, shape) => {
    if (!overlaps(rect)) issues.push(kind+' '+id+' has no visible size');
    const clipped = intersect(rect, viewport);
    if (fixed && Object.keys(clipped).some(key => Math.abs(clipped[key] - rect[key]) > 1)) {
      issues.push(kind+' '+id+' clipped at map edge');
    }
    if (overlaps(clipped)) boxes.push({kind, id, rect: clipped, full: rect, shape});
  };
  // Rotated tabletops and round counters have transparent corners. Require
  // an actual shared pixel inside the clipped intersection, not just a corner.
  const painted = (box, x, y) => {
    if (box.kind === 'count') {
      const {left, top, width, height} = box.full;
      const radius = Math.min(width, height) / 2;
      const dx = Math.max(0, Math.abs(x-left-width/2) - width/2 + radius);
      return Math.hypot(dx, y-top-height/2) < radius;
    }
    if (!box.shape) return true;
    const point = new DOMPoint(x, y).matrixTransform(box.shape.getScreenCTM().inverse());
    return box.shape.isPointInFill(point);
  };
  const collides = (a, b, rect) => {
    if (!overlaps(rect)) return false;
    for (let x = rect.left + .5; x < rect.right; x++) {
      for (let y = rect.top + .5; y < rect.bottom; y++) {
        if (painted(a, x, y) && painted(b, x, y)) return true;
      }
    }
    return false;
  };
  const tables = Array.from(surface.querySelectorAll('[data-table-code]'));
  if (tables.length !== expectedIds.length || !expectedIds.every(id => tables.some(t => t.dataset.tableCode === id))) {
    issues.push('Unexpected tables: '+tables.map(t => t.dataset.tableCode).join(','));
  }
  for (const table of tables) {
    const id = table.dataset.tableCode;
    const count = rows.filter(row => row.tableIds.includes(id)).length;
    const badge = table.querySelector('.shift-count');
    const body = table.querySelector('.cofein-map-table-top') || table;
    const number = table.querySelector('.shift-table-id, .cofein-map-table-id')?.firstChild || table.firstChild;
    if (!shown(body) || !shown(number?.parentElement) || number.textContent !== id || !shown(badge) ||
        badge.textContent !== String(count) || table.dataset.arrived !== 'true') {
      issues.push('Missing occupied table, number or correct badge: '+id);
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(number);
    add('table', id, body.getBoundingClientRect(), body instanceof SVGGeometryElement ? body : null);
    add('number', id, range.getBoundingClientRect());
    add('count', id, badge.getBoundingClientRect());
  }
  const signs = Array.from(surface.querySelectorAll('[data-label-obstacle]'), el => el.getBoundingClientRect());
  const markers = Array.from(surface.querySelectorAll('.admin-reservation-guest-marker')).filter(shown);
  for (const [i, marker] of markers.entries()) {
    const label = marker.getAttribute('aria-label') || '';
    const id = Number(marker.closest('[data-guest-label]')?.dataset.guestLabel);
    const visit = rows.find(row => row.isArrived && row.id === id);
    if (!visit || !label.startsWith(visit.guestName+',')) issues.push('Missing full guest name on marker '+i);
    const rect = marker.getBoundingClientRect();
    if (signs.some(sign => overlaps(intersect(sign, rect)))) issues.push('Guest overlaps map signage '+i);
    add('guest', visit?.id ?? i, rect);
  }
  const summary = document.querySelector('[aria-label="Текуща заетост"]');
  if (!shown(summary) || !summary.innerText.match(/\d+/g)?.includes(String(rows.length))) issues.push('Missing occupancy summary or wrong total');
  else boxes.push({kind: 'summary', rect: summary.getBoundingClientRect()});
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      if (a.id === b.id && a.kind === 'table') continue;
      const rect = intersect(a.rect, b.rect);
      if (collides(a, b, rect)) {
        const size = Math.round(rect.right-rect.left)+'×'+Math.round(rect.bottom-rect.top);
        issues.push(a.kind+' '+a.id+' overlaps '+b.kind+' '+(b.id ?? '')+' ('+size+'px)');
      }
    }
  }
  const visible = type => boxes.filter(box => box.kind === type).length;
  if (!visible('number') || !visible('count')) issues.push('No table numbers or counts in view');
  const scale = fixed ? 1 : new DOMMatrix(getComputedStyle(surface.firstElementChild).transform).a;
  const tableIds = boxes.filter(box => box.kind === 'table').map(box => box.id);
  return {scale, tableIds, guests: visible('guest'), issues};
}

const fixtures = process.argv[3] ? [process.argv[3]] : Object.keys(plans);
assert.ok(fixtures.every(key => Object.hasOwn(plans, key)), 'Unknown map fixture');
const browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
async function check(width, height, fixture, mode) {
  const page = await browser.newPage({viewport: {width, height}, isMobile: width < 1280, hasTouch: width < 1280,
    serviceWorkers: 'block', locale: 'bg-BG', timezoneId: 'Europe/Sofia', reducedMotion: 'reduce'});
  const label = [fixture, mode, width].join('-');
  const dense = fixture === 'casa-dense';
  const tenant = dense ? 'casa-di-fratelli' : fixture;
  const plan = plans[fixture], rows = fullShift(plan), errors = [];
  const fixed = tenant !== 'cofein' && mode === 'section';
  const tabletPlan = tenant === 'casa-di-fratelli' && mode === 'scroll' && [820,1180].includes(width);
  const roomIds = area => plan.tables.filter(t => t.area === area).map(t => t.id);
  const surface = page.locator(fixed ? '.admin-reservation-map-surface' : '.admin-unified-map-viewport');
  const capture = async view => {
    if (screenshots) await page.screenshot({path: path.join(screenshots, label+'-'+view+'.png'), animations: 'disabled'});
  };
  const inspect = async (view, area = 'indoor') => {
    const expectedIds = mode === 'scroll' ? plan.tables.map(t => t.id)
      : fixed ? roomIds(area) : ['T19','T20','T21','T22'];
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await capture(view);
    const {scale, tableIds, guests, issues} = await surface.evaluate(measure, {rows, expectedIds, fixed});
    if ((fixed || view === 'zoom') && !guests) issues.push('No guest labels visible');
    if (fixed && area === 'indoor' && [820,1024,1180].includes(width) && guests !== (dense ? 17 : 16)) {
      issues.push('An indoor party is missing');
    }
    if (tenant === 'cofein' && mode === 'section' && view === 'initial' && guests !== 4) issues.push('Missing guests beside booths');
    if (tabletPlan && view === 'initial' && roomIds('indoor').some(id => !tableIds.includes(id))) {
      issues.push('The active hall should be visible on entry');
    }
    if (view === 'full' && tableIds.length !== expectedIds.length) issues.push('Fit should show all tables');
    console.log(label, view, Math.round(scale * 100)+'%', tableIds.length, 'tables,', guests, 'labels,', issues.length, 'issues');
    errors.push(...issues.map(issue => view+': '+issue));
    return scale;
  };
  try {
    page.setDefaultTimeout(5000);
    await page.clock.setFixedTime(new Date('2026-12-16T16:05:00Z'));
    await mock(page, tenant, mode, plan, rows, errors);
    await page.goto(origin+'/r/'+tenant+'/admin');
    await page.getByRole('button', {name: /^Карта на резервациите/}).first().click();
    await surface.locator('.shift-count').first().waitFor();
    if (fixed) await surface.scrollIntoViewIfNeeded();
    const initial = await inspect('initial');
    if (fixed && dense && [390,820,1024].includes(width)) {
      const tabs = page.locator('.shift-room-tabs');
      for (const [area, name] of [['garden', /^Покрита тераса/], ['openTerrace', /^Открита тераса/], ['indoor', /^Зала/]]) {
        await tabs.getByRole('button', {name}).click();
        await surface.locator('[data-table-code="'+roomIds(area)[0]+'"] .shift-count').waitFor();
        await surface.scrollIntoViewIfNeeded();
        if (area !== 'indoor') await inspect(area, area);
      }
    }
    if (!fixed) {
      const zoom = page.getByRole('button', {name: 'Увеличи', exact: true});
      for (let i=0; i<3; i++) await zoom.click();
      if (await inspect('zoom') <= initial) errors.push('Zoom did not change the map scale');
      if (tabletPlan) {
        await page.getByRole('button', {name: 'Покажи цялата карта', exact: true}).click();
        if (await inspect('full') >= initial) errors.push('Tablet should start closer than the entire floor plan');
      }
    }
    const toolbar = page.locator('.shift-tools[data-expanded='+!fixed+']');
    const roster = toolbar.locator('.shift-roster-button');
    if (!await roster.count()) errors.push('Guest roster is missing');
    else {
      if (!await toolbar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)) errors.push('Map toolbar overflows');
      await roster.click();
      const names = page.locator('.admin-map-overlay-modal .shift-visit-details strong');
      await names.first().waitFor();
      await capture('roster');
      assert.ok(await page.locator('.admin-map-overlay-content').evaluate(el =>
        el.scrollWidth <= el.clientWidth + 1
      ), 'Roster does not fit horizontally');
      const checkNames = async visits => assert.deepEqual(
        (await names.allTextContents()).sort(), visits.map(row => row.guestName).sort()
      );
      await checkNames(rows);
      assert.ok(await names.evaluateAll(list => list.every(el =>
        el.checkVisibility() && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
      )), 'Roster must show full names without clipping');
      if (width === 820 && fixed) {
        for (const filter of ['seated', 'expected', 'all']) {
          await page.locator('.shift-filters [data-filter='+filter+']').click();
          await checkNames(rows.filter(row => filter === 'all' || row.isArrived === (filter === 'seated')));
          if (filter !== 'all') await capture('roster-'+filter);
        }
      }
      if (width === 390 && fixed) {
        const hidden = await surface.locator('[data-guest-label][hidden]').first().getAttribute('data-guest-label');
        const name = rows.find(row => row.id === Number(hidden)).guestName;
        await page.getByText(name, {exact: true}).filter({visible: true}).last().click();
        await page.getByRole('dialog', {name, exact: true}).waitFor();
      }
    }
    if (errors.length) throw new Error(errors.length+' issues');
  } catch (error) {
    console.error(label, error.message, errors.slice(0, 10));
    process.exitCode = 1;
  } finally { await page.close(); }
}

try {
  for (const [width, height] of [[820,1180],[1180,820],[1024,1220],[390,844],[1440,960]]) {
    for (const fixture of fixtures) await Promise.all(['section','scroll'].map(mode => check(width, height, fixture, mode)));
  }
} finally { await browser.close(); }
