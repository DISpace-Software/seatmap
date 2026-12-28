// Exercise the packaged staff app. Only the fixture below can handle a write.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const root = path.resolve(process.argv[2] || 'dist-admin');
const origin = 'http://127.0.0.1:39147';
const today = '2026-12-16';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
const inside = {
  schemaVersion: 1, revision: 'local', staffCombinationMode: 'same-zone',
  zones: [{ id: 'indoor', name: 'Зала', presentation: 'casa-indoor', isActive: true }],
  tables: [[83,12],[83,22],[83,32],[83,42],[51,22],[51,35],[16,10],[16,20],[16,30],[16,40],
    [16,54],[16,64],[16,74],[51,65],[51,78],[83,60],[83,73],[83,86]]
    .map(([x,y],i) => ({ id: String(i+1), area: 'indoor', seats: 4, isActive: true, x, y })),
  combinations: [],
};
async function check(width, tenant) {
  const role = width === 820 ? 'Administrator' : 'Owner';
  const cafe = tenant === 'cofein';
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : width === 820 ? 1024 : 960 }, isMobile: width <= 820,
    hasTouch: width <= 820, serviceWorkers: 'block', locale: 'bg-BG', timezoneId: 'Europe/Sofia',
    reducedMotion: width < 600 ? 'reduce' : 'no-preference' });
  await page.clock.setFixedTime(new Date('2026-12-16T16:05:00Z'));
  page.setDefaultTimeout(10000);
  const plan = cafe ? { ...JSON.parse(readFileSync(new URL('../../docs/cofein-floor-plan.initial.json', import.meta.url))), revision: 'local' } : inside;
  const [first, second, third] = cafe ? ['T21','T20','T19'] : ['5','6','3'];
  const area = plan.zones[0].id;
  const writes = [], creates = [], errors = [];
  let conflict = false, nextBookingId = 101;
  function booking(id, guestName, reservedTime, table, extra = {}) {
    return { id, guestName, reservedTime, area, tableIds: [table], reservedDate: today, guestCount: 3,
      createdByAdmin: false, bookingOrigin: 'guest', status: 'Approved', ...extra };
  }
  const rows = [
    booking(1, 'Ива Колева', '17:00', first, { isArrived: true, createdByAdmin: true, bookingOrigin: 'staff' }),
    booking(2, 'Петър Илиев', '20:30', first, { phone: '+359000000007' }),
    booking(3, 'Мария Александрова Стоянова-Иванова', '15:00', third, { createdByAdmin: true, bookingOrigin: 'staff' }),
    booking(4, 'Отменена', '11:00', first, {status:'Cancelled'}),
    booking(5, 'Завършена', '13:00', first, {status:'Released'}),
    booking(6, 'Утре', '19:30', first, {reservedDate:'2026-12-17'}),
  ];
  page.on('pageerror', err => errors.push(err.stack));
  const respond = (route, json, status=200) => route.fulfill({ json, status, headers:{
    'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Headers':'*', 'Access-Control-Allow-Methods':'GET, POST, PATCH, OPTIONS' } });
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (p.startsWith('/api/')) {
      if (req.method() === 'OPTIONS') return respond(route, {});
      if (req.method() === 'POST' && p === '/api/customers/lookup') {
        assert.equal(url.search, '');
        return respond(route, {matched:true, frequentNoShow:true, recentNoShows:3});
      }
      if (req.method() === 'POST' && p === '/api/reservations') {
        const payload = req.postDataJSON();
        creates.push(payload);
        const sameTime = rows.filter(row => row.status === 'Approved' && row.reservedDate === payload.reservedDate &&
          row.reservedTime === payload.reservedTime && row.tableIds.some(id => payload.tableIds.includes(id)));
        if (sameTime.length && !sameTime.every(row => payload.confirmedReservationIds?.includes(row.id))) {
          return respond(route, { code:'SAME_TABLE_TIME', reservedTime:payload.reservedTime, tableIds:payload.tableIds,
            conflictingReservationIds:sameTime.map(row => row.id) }, 409);
        }
        const row = { ...payload, id:nextBookingId++, status:'Approved', bookingOrigin:'staff' };
        rows.push(row);
        return respond(route, row, 201);
      }
      if (req.method() === 'PATCH' && /^\/api\/reservations\/\d+\/tables$/.test(p)) {
        const payload = req.postDataJSON();
        const row = rows.find(item => item.id === Number(p.split('/')[3]));
        writes.push({ id:row.id, payload });
        if (conflict) {
          row.tableIds = [third];
          return respond(route, { code:'RESERVATION_TABLES_CHANGED', tableIds:[third] }, 409);
        }
        row.tableIds = payload.tableIds;
        return respond(route, { ok:true });
      }
      if (req.method() !== 'GET') { errors.push('Unexpected write '+p); return route.abort(); }
      return respond(route, {
        '/api/waitlist':{settings:{enabled:false,offerMinutes:5},metrics:{waiting:0,offered:0},entries:[],zones:plan.zones},
        '/api/branding':{ name:cafe?'Cofein':'Casa di Fratelli',timeZoneId:'Europe/Sofia' },
        '/api/admin/context':{tenantId:tenant}, '/api/admin/me':{user:{role,id:1,name:'Team'}},
        '/api/product-tier':{tier:'Pro',isPro:true}, '/api/floor-plan':plan,
        '/api/reservations':{role,items:rows,revision:'test'}, '/api/seasonal-zones':{closedAreas:[]},
        '/api/dining-orders':{role,items:[]}, '/api/restaurant-closure':{isActive:false},
      }[p] ?? []);
    }
    const file = path.resolve(root, p === '/r/'+tenant+'/admin' ? (existsSync(path.join(root,'admin.html')) ? 'admin.html' : 'index.html') : '.'+p);
    if(url.origin !== origin || !file.startsWith(root+path.sep) || !existsSync(file)){ errors.push('Unknown '+p); return route.abort(); }
    return route.fulfill({path:file});
  });
  const button = (where, name) => where.getByRole('button', {name,exact:true});
  const table = id => page.locator('[data-table-code="'+id+'"]');
  const modal = page.locator('.admin-map-overlay-modal');
  const tools = page.locator('.shift-tools[data-expanded=true]');
  const confirm = page.locator('dialog.guest-move-dialog[open]');
  const save = button(page.locator('.admin-map-overlay-floating'), 'Запази');
  const capture = async name => {
    if (process.env.SEATMAP_SCREENSHOTS) await page.screenshot({animations:'disabled',path:path.join(process.env.SEATMAP_SCREENSHOTS, tenant+'-'+width+'-'+name+'.png')});
  };
  async function checkOccupiedTableBooking() {
    // At 18:05 Sofia time the 20:30 guest has moved. Only the seated 17:00 party remains.
    await table(first).click();
    assert.deepEqual(await modal.locator('time').allTextContents(), ['17:00']);
    await button(modal, 'Създай резервация').click();
    const form = modal.getByRole('form', {name:'Резервация'});
    const field = name => form.locator('[name="mapReservation.'+name+'"]');
    assert.equal(await field('reservedDate').inputValue(), today);
    await field('guestName').fill('Никола Иванов');
    await field('phone').fill('+359000000008');
    assert.match(await form.locator('[data-guest-flag=noShow]').innerText(), /90.*3/);
    await field('reservedTime').selectOption('19:00');
    await field('guestCount').fill('2');
    await button(form, 'Запази').click();
    await form.getByRole('alert').or(page.locator('[data-booking-count="2"][data-table-code="'+first+'"]')).waitFor();
    if (cafe) {
      assert.deepEqual(creates, [], 'Cofein should reject a two-hour gap before POST');
      assert.match(await form.getByRole('alert').innerText(), /заета/);
      await button(form, 'Откажи').click();
    } else {
      assert.equal(creates.length, 1, 'Casa staff should be able to book an occupied table two hours later');
      assert.deepEqual(creates[0].tableIds, [first]);
      assert.equal(creates[0].area, area);
      assert.equal(creates[0].reservedDate, today);
      assert.equal(creates[0].reservedTime, '19:00');
      assert.equal(creates[0].guestName, 'Никола Иванов');
      assert.equal(creates[0].guestCount, 2);
      assert.equal(creates[0].createdByAdmin, true);
    }
    await modal.waitFor({state:'hidden'});
    await table(first).click();
    assert.deepEqual(await modal.locator('time').allTextContents(), cafe ? ['17:00'] : ['17:00','19:00']);
    await capture('occupied-table');
    if (!cafe) {
      // Reusing the exact minute requires a server challenge. Cancelling must not drop the draft.
      assert.equal(creates[0].confirmedReservationIds?.length || 0, 0);
      await button(modal, 'Създай резервация').click();
      await field('guestName').fill('Десислава Петрова');
      await field('phone').fill('+359000000009');
      await field('reservedTime').selectOption('19:00');
      await field('guestCount').fill('3');
      const warning = page.locator('[data-same-time-dialog]');
      await button(form, 'Запази').click();
      await warning.waitFor();
      assert.equal(creates.length, 2);
      assert.match(await warning.innerText(), /19:00/);
      assert.match(await warning.innerText(), /1 резервация/);
      assert.equal(creates[1].confirmedReservationIds?.length || 0, 0);
      await capture('same-time-warning');
      await warning.locator('[data-same-time-cancel]').click();
      await warning.waitFor({state:'hidden'});
      assert.equal(await field('guestName').inputValue(), 'Десислава Петрова');
      assert.equal(await field('phone').inputValue(), '+359000000009');
      assert.equal(await field('reservedTime').inputValue(), '19:00');
      assert.equal(await field('guestCount').inputValue(), '3');
      assert.equal(creates.length, 2);

      await button(form, 'Запази').click();
      await warning.waitFor();
      assert.equal(creates.length, 3);
      assert.deepEqual(creates[2], creates[1]);
      await warning.locator('[data-same-time-confirm]').click();
      await warning.waitFor({state:'hidden'});
      await form.waitFor({state:'hidden'});
      assert.equal(creates.length, 4);
      assert.deepEqual(creates[3], { ...creates[2], confirmedReservationIds:[101] });
      await table(first).click();
      assert.deepEqual(await modal.locator('time').allTextContents(), ['17:00','19:00','19:00']);
    }
    await button(modal, 'Close map window').click();
  }
  try {
    await page.addInitScript(id => sessionStorage.setItem('seatmap:'+id+':admin-token','mock-test-session'), tenant);
    await page.goto(origin+'/r/'+tenant+'/admin');
    if (!cafe) {
      await page.getByRole('button',{name:/^Резервации/}).first().click();
      await page.getByText('Петър Илиев',{exact:true}).filter({visible:true}).first().click();
      if (width < 600) {
        const cards = page.locator('.admin-rsv-cards');
        assert.ok(await cards.evaluate(list =>
          list.scrollWidth <= list.clientWidth && [...list.children].every(row => row.scrollWidth <= row.clientWidth)
        ), 'Reservation cards must fit the mobile list with details open');
      }
      await button(page,first).click();
      await button(page,second).click();
      await button(page,'Запази масите').click();
      await confirm.waitFor();
      assert.deepEqual(await confirm.locator('.guest-move-compare strong').allTextContents(),[first,second]);
      await button(confirm,'Назад').click();
      await confirm.waitFor({state:'hidden'});
      assert.equal(writes.length,0);
      await page.getByRole('button',{name:/Назад/}).first().click();
    }
    await page.getByRole('button',{name:/^Карта на резервациите/}).first().click();
    await table(first).locator('.shift-count').waitFor();
    assert.equal(await table(first).locator('.shift-count').innerText(),'2');
    assert.equal(await table(second).locator('.shift-count').count(),0);
    await capture('map');
    const node = await table(first).boundingBox();
    assert.ok(node.width >= 24 && node.height >= 24, 'A table should stay tappable when the map fits the screen');
    const covered = await table(first).locator('.shift-count').evaluate(el => {
      const badge = el.getBoundingClientRect();
      return [...document.querySelectorAll('.admin-reservation-guest-marker, .shift-map-stats')].some(element => {
        const rect = element.getBoundingClientRect();
        return badge.left < rect.right && badge.right > rect.left && badge.top < rect.bottom && badge.bottom > rect.top;
      });
    });
    assert.equal(covered, false, 'badges should not overlap the marker or stats');
    assert.ok(await tools.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    await button(tools,'Следващ ден').click();
    await page.locator('[data-booking-count="1"][data-table-code="'+first+'"]').waitFor();
    await button(tools,'Днес').click();
    await table(first).click();
    assert.deepEqual(await modal.locator('time').allTextContents(),['17:00','20:30']);
    await capture('schedule');
    await modal.locator('.shift-visit').last().click();
    await page.getByRole('dialog',{name:'Петър Илиев',exact:true}).waitFor();
    await button(modal,'Премести').click();
    await table(second).click();
    await save.click();
    await confirm.waitFor();
    assert.equal(writes.length,0);
    assert.deepEqual(await confirm.locator('.guest-move-compare strong').allTextContents(),[first,second]);
    assert.ok(await confirm.evaluate(el => el.scrollWidth <= el.clientWidth+1));
    await capture('confirm');
    await page.keyboard.press('Escape');
    await confirm.waitFor({state:'hidden'});
    assert.equal(writes.length,0);
    await save.click();
    await button(confirm,'Назад').click();
    assert.equal(writes.length,0);
    await save.click();
    await button(confirm,'Да, премести').click();
    await table(second).locator('.shift-count').waitFor();
    assert.deepEqual(writes,[{id:2,payload:{area,tableIds:[second],expectedTableIds:[first]}}]);
    assert.equal(await table(first).locator('.shift-count').innerText(),'1');
    await checkOccupiedTableBooking();
    await button(tools,'Намери гост').click();
    const timeMode = modal.getByRole('switch');
    await timeMode.click();
    assert.equal(await table(second).locator('.shift-count').innerText(),'20:30');
    await timeMode.click();
    assert.equal(await table(second).locator('.shift-count').innerText(),'1');
    await modal.getByRole('searchbox').fill('мария');
    assert.equal(await modal.locator('.shift-visit').count(),1);
    await capture('search');
    await modal.getByRole('searchbox').press('Enter');
    await button(modal,'Премести').click();
    await table(second).click();
    await save.click();
    await page.locator('.admin-map-overlay-floating').waitFor({state:'hidden'});
    assert.equal(writes.length,2);
    assert.equal(await confirm.count(),0);
    assert.equal(writes[1].id,3);
    await button(tools,'Намери гост').click();
    await modal.getByRole('searchbox').fill('000007');
    await modal.locator('.shift-visit').click();
    await button(modal,'Премести').click();
    await table(third).click();
    await save.click();
    conflict=true;
    await button(confirm,'Да, премести').click();
    await tools.getByText(/Променена резервация/).waitFor();
    assert.equal(writes.length,3);
    await button(tools,'Отказ').click();
    await table(third).locator('.shift-count').waitFor();
    assert.equal(creates.length, cafe ? 0 : 4);
    assert.deepEqual(errors,[]);
    console.log('PASS',tenant,width,'count, date, all visits, guest warning, cancel, move, occupied table booking, search, staff, conflict');
  } catch (error) {
    await capture('error');
    console.error(tenant,width,errors,await page.locator('body').innerText().then(s=>s.slice(-400)));
    throw error;
  } finally { await page.close(); }
}

try {
  for (const [width,tenant] of [[820,'casa-di-fratelli'],[1440,'casa-di-fratelli'],[390,'casa-di-fratelli'],[390,'cofein']]) await check(width,tenant);
} finally { await browser.close(); }
