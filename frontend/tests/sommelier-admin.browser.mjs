// Run against a packaged admin or dist-admin. No requests reach the network.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(process.argv[2] || 'dist-admin');
const origin = 'http://127.0.0.1:39147';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
const kitchen = { id: 1, nameBg: 'Телешко със сос от вино', nameEn: 'Beef with wine sauce',
  department: 'Kitchen', category: 'mains', weight: '250 g', price: 12, isActive: true };
const offer = { id: 2, nameBg: 'Мавруд', nameEn: 'Mavrud', department: 'Bar', category: 'wine-sangria', weight: '150 ml', price: 5, isActive: true };
const label = { id: '11111111-1234-4823-8261-dba3912f79c4', name: 'Пробна изба 2022', style: 'red',
  body: 4, acidity: 3, sweetness: 1, tannin: 2, alcohol: 12.5, verified: true, source: 'Test' };

async function check(tenant, width, role) {
  const cafe = tenant === 'cofein', developer = role === 'Developer';
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 960 },
    isMobile: width < 600, hasTouch: width < 600, serviceWorkers: 'block', reducedMotion: 'reduce' });
  page.setDefaultTimeout(7500);
  const optionalMenu = process.env.SOMMELIER_FIXTURES;
  const menu = optionalMenu ? JSON.parse(readFileSync(path.join(optionalMenu, tenant + '.json'))) : [
    kitchen, ...(cafe ? [offer, { ...offer, id:3, nameBg:'САНГРИЯ', nameEn:'Sangria' },
      { ...offer, id:4, nameBg:'Белое вино', nameEn:'House wine', descriptionBg:'Бяло, червено, розе' },
      { ...offer, id:6, nameBg:'Шардоне', nameEn:'Chardonnay', weight:'   ' },
      { ...offer, id:5, nameBg:'Пробна бутилка', nameEn:'Test', category:'other' }] : []),
  ];
  const config = { profiles: [], wines: !developer && !optionalMenu ? [label] : [], canEditCatalogue:developer, platformAvailable:true };
  const errors = [], writes = [];
  let menuCalls = 0, configCalls = 0, failNext = false;
  const respond = (route, json, status=200) => route.fulfill({ json, status, headers:{
    'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Headers':'*', 'Access-Control-Allow-Methods':'GET, PUT, OPTIONS' } });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (p.startsWith('/api/')) {
      if (req.method() === 'OPTIONS') return respond(route, {});
      if (req.headers()['x-tenant-id'] !== tenant) errors.push('Wrong tenant');
      if (p === '/api/menu' && req.method() === 'GET') menuCalls++;
      if (!optionalMenu && !cafe && p === '/api/menu' && req.method() === 'POST') {
        const item = { ...req.postDataJSON(), id:45 };
        writes.push(item);
        menu.push(item);
        return respond(route, item);
      }
      if (p === '/api/sommelier/configuration') configCalls++;
      if (req.method() === 'PUT' && /^\/api\/sommelier\/(profiles|wines)\/[^/]+$/.test(p)) {
        const payload = req.postDataJSON();
        const collection = p.split('/')[3], key = collection === 'wines' ? 'id' : 'menuItemId';
        if (!p.endsWith('/' + payload[key]) || (collection === 'wines' && !developer)) errors.push('Wrong write');
        writes.push(payload);
        if (failNext) { failNext = false; return respond(route, {}, 503); }
        config[collection] = [...config[collection].filter(r=>r[key]!==payload[key]), payload];
        await new Promise(resolve=>setTimeout(resolve,70));
        return respond(route, payload);
      }
      if (req.method() !== 'GET') { errors.push('Unexpected request'); return route.abort(); }
      if (p === '/api/v1/restaurants/' + tenant + '/sommelier') {
        if (req.headers()['x-admin-token']) errors.push('Guest preview leaked credentials');
        const pair = { menuItemId:offer.id, name:offer.nameBg, wineName:'Other language', priceMinor:500, currency:'EUR', volume:'150 ml',
          why:'Баланс на вкуса', taste:'Плодов вкус', ask:'Чаша от менюто' };
        const estimated = !config.profiles.some(x=>x.kind==='dish' && x.verified);
        const incorrect = [{menuItemId:999}, {currency:'USD'}, {name:'Unknown offer'}, {priceMinor:900}, {volume:'300 ml'}, {estimated:!estimated}]
          .map(change => ({...pair, estimated, ...change, why:'Invalid pairing'}));
        const items = [...incorrect, {...pair, estimated}];
        return respond(route, estimated
          ? {status:'consultation', recommendations:[pair], suggestedPairings:items}
          : {status:'ok', recommendations:items, suggestedPairings:[pair]});
      }
      return respond(route, {
        '/api/branding':{ name:cafe?'Cofein':'Casa di Fratelli', timeZoneId:'Europe/Sofia' },
        '/api/admin/context':{tenantId:tenant}, '/api/admin/me':{user:{role,id:1,name:'Team'}},
        '/api/product-tier':{tier:'Pro',isPro:true}, '/api/floor-plan':{zones:[],tables:[],combinations:[]},
        '/api/reservations':{role,items:[]}, '/api/seasonal-zones':{closedAreas:[]},
        '/api/dining-orders':{role,items:[]}, '/api/restaurant-closure':{isActive:false},
        '/api/menu':menu, '/api/sommelier/configuration': config,
      }[p] ?? []);
    }
    const file = path.resolve(root, p === '/r/'+tenant+'/admin' ? (existsSync(path.join(root,'admin.html')) ? 'admin.html' : 'index.html') : '.'+p);
    if(url.origin !== origin || !file.startsWith(root+path.sep) || !existsSync(file)){ errors.push('Unknown '+p); return route.abort(); }
    return route.fulfill({path:file});
  });
  const button = (parent, name) => parent.getByRole('button', {name});
  const app = page.locator('section.smr');
  const dialog = page.locator('dialog.smr-dialog');
  const capture = async name => {
    if (process.env.SEATMAP_SCREENSHOTS) await page.screenshot({path:path.join(process.env.SEATMAP_SCREENSHOTS,
      'sommelier-'+tenant+'-'+role+'-'+width+'-'+name+'.png')});
  };
  const open = async () => {
    await page.locator('summary').filter({hasText:'Онлайн сомелиер'}).click();
    await app.waitFor();
    await app.evaluate(el => el.closest('details').scrollIntoView({behavior:'instant', block:'start'}));
  };
  const rate = async () => {
    for (const key of ['body','acidity','sweetness','fat','heat','umami','tannin']) {
      const radio = dialog.locator('input[name="'+key+'"][value="3"]');
      if (await radio.count()) await radio.check();
    }
  };
  try {
    await page.addInitScript(id => sessionStorage.setItem('seatmap:'+id+':admin-token','mock-test-session'), tenant);
    await page.goto(origin+'/r/'+tenant+'/admin');
    await button(page,/^Меню/).first().click();
    await page.locator('summary').filter({hasText:'Онлайн сомелиер'}).waitFor();
    assert.equal(configCalls,0);
    await open();
    assert.equal(menuCalls,1);
    await capture('start');
    assert.ok(await app.evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
    if (optionalMenu) {
      await button(app,/^Вина/).click();
      await capture('real-menu');
      assert.equal(await app.locator('.smr-row').count(), cafe ? 2 : 0);
    } else if (!cafe) {
      await button(app,/^Вина/).click();
      assert.equal(await app.locator('.smr-row').count(),0);
      await button(app,/^Добави вино/).click();
      const form = page.locator('form').filter({ has:page.locator('input[name="menuItem.nameBg"]') });
      const field = name => form.locator('[name="menuItem.'+name+'"]');
      await form.waitFor();
      assert.equal(await button(form,/^Напитки/).getAttribute('aria-pressed'),'true');
      assert.equal(await button(form,/^Винена листа/).getAttribute('aria-pressed'),'true');
      assert.equal(await field('isActive').isChecked(),false);
      assert.equal(await field('notifySubscribers').isChecked(),false);
      for (const key of ['nameBg','weight','price']) assert.ok(await field(key).evaluate(el=>el.required && el.validity.valueMissing));
      await field('nameBg').fill('Мавруд');
      await field('weight').fill('150 ml');
      await field('price').fill('0');
      assert.ok(await field('price').evaluate(el=>el.validity.rangeUnderflow));
      await field('price').fill('5.50');
      await field('weight').fill('150 ml / 750 ml');
      await button(form,/^Запази виното/).click();
      assert.equal(writes.length,0);
      assert.equal(await field('weight').getAttribute('aria-invalid'),'true');
      assert.ok(await field('weight').evaluate(el=>el === document.activeElement));
      await field('weight').fill('150 ml');
      await capture('create');
      await open();
      assert.ok(await button(app,/^Добави вино/).isDisabled());
      assert.equal(writes.length,0);
      await button(form,/^Запази виното/).click();
      await form.waitFor({state:'detached'});
      assert.equal(writes.length,1);
      assert.equal(writes[0].isActive,false);
      assert.equal(writes[0].notifySubscribers,false);
      assert.equal(writes[0].category,'wine');
      assert.equal(writes[0].department,'Bar');
      assert.equal(writes[0].price,5.50);
      assert.equal(writes[0].weight,'150 ml');
      if (!await app.isVisible()) await open();
      await button(app,/Отвори профила/).waitFor();
      await app.evaluate(el => el.closest('details').scrollIntoView({behavior:'instant'}));
      await capture('inactive');
      await button(app,/Отвори профила/).click();
      await dialog.getByRole('combobox',{name:'Каталог'}).selectOption(label.id);
      await dialog.getByLabel('Сервиране').selectOption('glass');
      await dialog.getByLabel('Налично в ресторанта').check();
      await dialog.getByLabel(/Проверих/).check();
      await button(dialog,/Запази проверен/).click();
      await dialog.waitFor({state:'detached'});
      await app.getByText(/След проверката активирайте/).waitFor();
      assert.equal(config.profiles[0].menuItemId,45);
      assert.equal(await app.locator('progress').getAttribute('value'),'2');
    } else if (developer) {
      await button(app,/^Каталог/).click();
      await button(app,/^Ново вино/).click();
      await dialog.getByLabel(/^Производител/).fill(label.name);
      await dialog.getByLabel(/^Източник/).fill('Test');
      await dialog.locator('select').selectOption('red');
      await dialog.getByRole('spinbutton').fill('12.5');
      await rate();
      await dialog.getByRole('checkbox').check();
      await capture('new-wine');
      failNext = true;
      await button(dialog,/Запази проверен/).click();
      await dialog.getByRole('alert').waitFor();
      assert.equal(await dialog.getByLabel(/^Производител/).inputValue(),label.name);
      await button(dialog,/Запази проверен/).click();
      await dialog.waitFor({state:'detached'});
      assert.equal(writes.length,2);
      assert.equal(writes[0].id,writes[1].id);
      assert.equal(config.wines[0].alcohol,12.5);
    } else {
      await button(app,/^Каталог/).click();
      assert.equal(await button(app,/^Ново вино/).count(),0);
      await app.getByRole('searchbox').fill('2022');
      assert.equal(await app.locator('.smr-row').count(),1);
      await button(app,/^Цялото меню/).click();
      await app.getByRole('searchbox').fill('Пробна бутилка');
      await app.locator('.smr-item').click();
      await dialog.getByLabel('Вид профил').selectOption('wine');
      await dialog.getByRole('combobox',{name:'Каталог'}).waitFor();
      page.once('dialog',popup=>popup.accept());
      await page.keyboard.press('Escape');
      await button(app,/^Вина/).click();
      assert.equal(await app.locator('.smr-row').count(),3);
      await app.getByText(/^Посочете един обем/).waitFor();
      await app.getByText('Разделете вината в отделни позиции',{exact:true}).waitFor();
      await app.getByRole('searchbox').fill('mavrud');
      await app.locator('.smr-item').click();
      await dialog.getByRole('searchbox').fill('Пробна');
      await dialog.getByRole('combobox',{name:'Каталог'}).selectOption(label.id);
      await dialog.getByLabel('Сервиране').selectOption('glass');
      await dialog.getByLabel('Налично в ресторанта').check();
      await dialog.getByLabel(/Проверих/).check();
      await capture('link');
      await button(dialog,/Запази проверен/).click();
      await dialog.waitFor({state:'detached'});
      assert.equal(config.profiles[0].wineId,label.id);
      const stock = app.getByRole('switch');
      await stock.click();
      await page.locator('[role="switch"][aria-checked=false]').waitFor();
      assert.equal(config.profiles[0].verified,true);
      await stock.click();
      await page.locator('[role="switch"][aria-checked=true]').waitFor();
      await button(app,/^Ястия/).click();
      await button(app,/^Като гост/).click();
      await dialog.getByText(/съставките/).waitFor();
      assert.equal(await dialog.getByText('Unknown offer').count(),0);
      assert.equal(await dialog.getByText(/Invalid pairing|Other language|Подбрани вина/).count(),0);
      await dialog.getByText(/Баланс на вкуса/).waitFor();
      await page.keyboard.press('Escape');
      await app.getByRole('searchbox').fill('wine sauce');
      await app.locator('.smr-item').click();
      await rate();
      await dialog.getByRole('checkbox').check();
      await dialog.locator('textarea').fill('Сос');
      assert.equal(await dialog.getByRole('checkbox').isChecked(),false);
      await dialog.getByRole('checkbox').check();
      await capture('dish');
      await button(dialog,/Запази проверен/).click();
      await dialog.waitFor({state:'detached'});
      assert.equal(await app.locator('progress').getAttribute('value'),'4');
      await button(app,/^Като гост/).click();
      await dialog.getByText(/Подбрани вина/).waitFor();
      await dialog.getByText(/Баланс на вкуса/).waitFor();
      assert.equal(await dialog.getByText(/Invalid pairing|Other language|съставките/).count(),0);
      await dialog.getByText(/€5.00/).waitFor();
      await capture('guest');
      await page.keyboard.press('Escape');
      await app.locator('.smr-item').click();
      await dialog.locator('textarea').fill('Нови бележки');
      config.profiles.find(row=>row.kind==='dish').notes='Друго устройство';
      page.once('dialog',popup=>popup.accept());
      await button(dialog,/Запази чернова/).click();
      await dialog.getByText(/по-нови данни/).waitFor();
      assert.equal(await dialog.locator('textarea').inputValue(),'Нови бележки');
      assert.equal(writes.length,4);
      page.once('dialog',popup=>popup.accept());
      await page.keyboard.press('Escape');
      // Closing after a conflict intentionally reloads the updated profile.
      await dialog.waitFor({state:'detached'});
      const search = await app.getByRole('searchbox').inputValue();
      assert.equal(search, 'wine sauce');
      const beforeSwitch = { menuCalls, configCalls };
      for (const [locale, title, dishes] of [
        [/: RU$/, 'Онлайн-сомелье', /^Блюда/], [/: EN$/, 'Online sommelier', /^Dishes/],
      ]) {
        await button(page,locale).click();
        const summary = page.locator('summary').filter({hasText:title});
        await summary.waitFor();
        await button(app,dishes).waitFor();
        assert.ok(await summary.evaluate(el => el.parentElement.open));
        assert.equal(await app.getByRole('searchbox').inputValue(), search);
        assert.deepEqual({ menuCalls, configCalls }, beforeSwitch);
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Sommelier OK', tenant, width, role, 'mock writes', writes.length);
  } finally { await page.close(); }
}

try {
  await check('casa-di-fratelli',390,'Owner');
  await check('cofein',390,'Owner');
  await check('cofein',1440,'Developer');
} finally { await browser.close(); }
