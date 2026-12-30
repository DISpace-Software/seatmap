// Packaged staff app, synthetic orders only. Nothing is sent to a live API.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(process.argv[2] || 'dist-admin');
const origin = 'http://127.0.0.1:39147';
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const today = '2026-12-18';

function fixture(number, time, status, guestName, mixed = false) {
  return {
    id: '00000000-0000-4000-8000-00000000'+number, number:'P'+number, date:today, time, status,
    guestName, phone:'+359000000000', note:mixed ? 'Без лук, моля.' : '',
    hasLunch:mixed, needsPricing:mixed, discountPercent:10, subtotalMinor:925, discountMinor:93, totalMinor:832,
    items:[{key:'menu:14', name:'Маргарита', quantity:1, priceMinor:925},
      ...(mixed ? [
        {key:'lunch:0', name:'Пилешка супа', quantity:2, priceMinor:null},
        {key:'lunch:1', name:'Домашна торта', quantity:1, priceMinor:null},
      ] : [])],
  };
}

async function check(role, width, tenant='casa-di-fratelli', alerts = false) {
  const page = await browser.newPage({viewport:{width, height:width < 600 ? 844 : 1180},
    hasTouch:true, isMobile:true, locale:'bg-BG', timezoneId:'Europe/Sofia', serviceWorkers:'block', reducedMotion:'reduce'});
  page.setDefaultTimeout(18000);
  await page.clock.setFixedTime(new Date('2026-12-18T10:05:00Z'));
  const api = '/api/pickup/';
  const errors = [], writes = [], reads = [];
  const orders = [
    {...fixture('1042','12:00','pending','Анна Петрова',true),email:'anna@example.test',emailRequested:true},
    fixture('1043','12:15',alerts?'accepted':'pending','Иван Марков'),
    {...fixture('1044','12:30','accepted','Елена Стоянова'),email:'elena@example.test',emailRequested:true,emailStatus:'sent'},
  ];
  if (!alerts && tenant === 'casa-di-fratelli') orders[2].group = { title:'Office', people:[
    {name:'Алекс',items:orders[2].items,note:'Без лук'},
  ] };
  if (alerts) orders.push(fixture('1045','13:00','accepted','Ива Стефанова'));
  let settings = {today, now:'12:05', timeZoneId:'Europe/Sofia', lunchEnabled:false, lunchStart:'11:30',
    lunchEnd:'15:00', pickupEnabled:false, pickupStart:'11:00', pickupEnd:'21:30', leadMinutes:30,
    discountPercent:5, revision:'s1'};
  const menus = {};
  let conflict = false;
  let concurrentChange = false;
  const reply = (route, json, status=200) => route.fulfill({json, status, headers:{
    'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Headers':'*', 'Access-Control-Allow-Methods':'GET, PUT, PATCH, OPTIONS',
  }});
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, method = req.method();
    if (method === 'OPTIONS') return reply(route,{});
    if (p.startsWith(api)) {
      if (req.headers()['x-tenant-id'] !== tenant || req.headers()['x-admin-token'] !== 'mock-session') errors.push('Wrong credentials');
      const resource = p.slice(api.length);
      if (method === 'GET') {
        reads.push(resource+url.search);
        if (resource === 'orders/history') {
          return reply(route,[
            {...fixture('1039','11:30','completed','Анна Петрова'),date:'2026-12-17',acceptedAtUtc:'2026-12-17T09:00:00Z',
              readyAtUtc:'2026-12-17T09:20:00Z',closedAtUtc:'2026-12-17T09:30:00Z'},
            {...fixture('1040','12:00','declined','Иван Марков'),declineReason:'guest'}
          ].filter(row=>row.date>=url.searchParams.get('from') && row.date<=url.searchParams.get('to')));
        }
        if (resource === 'orders') {
          if (!url.searchParams.has('summary')) return reply(route,orders);
          const pendingIds = orders.filter(row => row.status === 'pending').map(row => row.id);
          return reply(route, { pending:pendingIds.length, ...(alerts || role === 'Waiter' ? { pendingIds } : {}) });
        }
        if (alerts && resource.startsWith('orders/')) {
          const found = orders.find(item => resource === 'orders/'+item.id);
          if (found) return reply(route,found);
        }
        if (resource === 'settings') return reply(route,settings);
        if (resource === 'lunch-dictionary') return reply(route,{names:['Пилешка супа','Домашна торта']});
        const date = resource.split('/')[1];
        if (resource.startsWith('lunch/')) return reply(route,menus[date] || {date,photo:'',published:false,revision:'',dishes:[],reviewed:false});
      } else {
        const payload = req.postDataJSON();
        writes.push({resource,payload});
        if (conflict) {
          conflict = false;
          return reply(route,{code:'VERSION_CONFLICT'},409);
        }
        if (method === 'PATCH' && resource.startsWith('orders/')) {
          const order = orders.find(item => resource === 'orders/'+item.id);
          if (concurrentChange) {
            concurrentChange = false;
            order.status = 'ready';
          }
          if (!order || order.status !== payload.expectedStatus) return reply(route,{code:'ORDER_CHANGED'},409);
          if (payload.lunchPrices) {
            for (const price of payload.lunchPrices) order.items.find(item => item.key === price.key).priceMinor = price.priceMinor;
            Object.assign(order, {needsPricing:false, subtotalMinor:2620, discountMinor:262, totalMinor:2358});
          }
          order.status = payload.status;
          if (order.email && order.status === 'accepted') order.emailStatus = 'queued';
          return reply(route,order);
        }
        if (method === 'PUT' && resource === 'settings') {
          settings = {...settings,...payload,revision:'s2'};
          return reply(route,settings);
        }
        if (method === 'PUT' && resource === 'lunch/'+payload.date) {
          menus[payload.date] = {...payload,revision:'m'+writes.length};
          return reply(route,menus[payload.date]);
        }
      }
    }
    if (method !== 'GET' || p.startsWith(api)) {
      errors.push(method+' '+p);
      return route.abort();
    }
    if (p.startsWith('/api/')) return reply(route,{
      '/api/branding':{name:'Bistro',timeZoneId:'Europe/Sofia'},
      '/api/admin/context':{tenantId:tenant}, '/api/admin/me':{user:{role,id:1,name:'Team'}},
      '/api/product-tier':{tier:'Pro',isPro:true}, '/api/floor-plan':{schemaVersion:1, revision:'plan',zones:[],tables:[],combinations:[]},
      '/api/reservations':{role,items:[]}, '/api/dining-orders':{role,items:[]},
      '/api/seasonal-zones':{closedAreas:[]}, '/api/restaurant-closure':{isActive:false},
    }[p] ?? []);
    const file = path.resolve(root, p === '/r/'+tenant+'/admin' ? (existsSync(path.join(root,'admin.html')) ? 'admin.html' : 'index.html') : '.'+p);
    if (url.origin !== origin || !file.startsWith(root+path.sep) || !existsSync(file)) {
      errors.push('Unknown '+p);
      return route.abort();
    }
    return route.fulfill({path:file});
  });
  const app = page.locator('.pk-admin');
  const field = name => app.locator('[name="'+name+'"]');
  const action = key => app.locator('[data-pickup-action="'+key+'"]:visible');
  const dish = (key, index=1) => app.locator('[data-lunch-row="'+index+'"] [data-dish-field="'+key+'"]');
  const tab = key => app.locator('[data-pickup-tab="'+key+'"]');
  const card = i => app.locator('[data-pickup-order="'+orders[i].id+'"]');
  const status = (i,key) => card(i).locator('[data-pickup-status="'+key+'"]');
  const search = app.getByRole('searchbox');
  const capture = async view => {
    const surface = view === 'alert' ? page.locator('[data-online-alert]') : app;
    assert.ok(await surface.evaluate(el => el.scrollWidth <= el.clientWidth + 1), view+' overflows');
    if (view === 'queue') {
      assert.ok(await page.locator('.admin-hero-panel').evaluate(panel => {
        const bounds = panel.getBoundingClientRect();
        return [...panel.querySelectorAll('button')].every(button => {
          const box = button.getBoundingClientRect();
          return box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
        });
      }), 'Pickup header clips controls');
    }
    assert.equal(await page.getByText('Invalid floor plan response.').count(),0);
    if (!process.env.SEATMAP_SCREENSHOTS) return;
    await page.evaluate(() => window.scrollTo({top:0,behavior:'instant'}));
    await page.screenshot({path:path.join(process.env.SEATMAP_SCREENSHOTS,'pickup-'+role+'-'+width+'-'+view+'.png'),animations:'disabled',fullPage:view !== 'alert', timeout:45000});
  };
  async function checkQuickAccept() {
    const alert = page.locator('[data-online-alert]');
    const accept = alert.locator('[data-alert-accept]');
    const refresh = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await alert.getByText(orders[0].guestName, {exact:true}).waitFor();
    assert.equal(await accept.count(),0,'A photo quote must be priced first');
    await alert.locator('[data-alert-later]').click();
    await alert.waitFor({state:'hidden'});
    assert.deepEqual(writes,[]);
    // Replace a pending request without changing the pending count.
    orders[0].status = 'declined';
    const first = {...fixture('1061','13:15','pending','Гост 1'), email:'guest@example.test', emailRequested:true,
      note:'Без лук. Ще взема поръчката от ресторанта.'};
    orders.push(first);
    await refresh();
    await alert.getByText(first.guestName, {exact:true}).waitFor();
    assert.equal(await alert.locator('a').getAttribute('href'),'tel:'+first.phone);
    assert.equal(await alert.getByText(first.note,{exact:true}).count(),1);
    assert.ok(await alert.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth;
    }));
    await capture('alert');
    orders.push(fixture('1062','13:30','pending','Гост 2'));
    await accept.evaluate(button => {button.click(); button.click();});
    await alert.getByText('Гост 2',{exact:true}).waitFor();
    assert.deepEqual(writes,[{resource:'orders/'+first.id,payload:{status:'accepted',expectedStatus:'pending'}}]);
    assert.equal(first.emailStatus,'queued');
    concurrentChange = true;
    await accept.click();
    await alert.waitFor({state:'hidden'});
    await page.locator('[data-pickup-pending]').waitFor({state:'hidden'});
    assert.equal(writes.length,2);
    assert.equal(orders.at(-1).status,'ready','Concurrent change wins');
    assert.equal(await page.locator('[data-admin-view=home]').count(),1,'Stay on current workspace');
  }
  async function checkAlertFocus() {
    const alert = page.locator('[data-online-alert]');
    const open = async i => {
      await alert.getByText(orders[i].guestName, {exact:true}).waitFor();
      await alert.locator('[data-alert-open]').click();
      await app.locator('[data-focused=true][data-pickup-order="'+orders[i].id+'"]').waitFor();
      assert.equal(await tab('orders').getAttribute('aria-pressed'),'true');
      assert.equal(await app.locator('[data-pickup-filter=active]').getAttribute('aria-pressed'),'true');
      assert.equal(await search.inputValue(),'');
      assert.ok(await card(i).evaluate(el => {
        const rect = el.getBoundingClientRect();
        return document.activeElement === el && rect.top >= -1 && rect.top < innerHeight;
      }), 'The linked order should be visible and focused');
    };
    // A request for a photo quote opens the queue before it has ever been mounted.
    await open(0);
    const price = card(0).locator('[data-lunch-price="lunch:0"]');
    await price.fill('6,50');
    await app.locator('[data-pickup-filter=closed]').click();
    await search.fill('xxxxx');
    await tab('settings').click();
    await field('pickupEnabled').check();
    await field('leadMinutes').fill('45');

    // This order is not yet in the paused queue. The fresh response must drive scrolling.
    const next = { ...fixture('1046','15:30','pending','Виктор Тодоров'), email:'viktor+pickup@example.test',emailRequested:true };
    orders.push(next);
    const refresh = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await refresh();
    await open(4);
    assert.equal(await price.inputValue(),'6,50');
    assert.equal(writes.length,0);
    await capture('linked-order');
    await status(4,'accepted').click();
    await card(4).locator('[data-email-status="queued"]').waitFor();
    assert.equal(writes.length,1);
    assert.deepEqual(writes[0],{resource:'orders/'+next.id,payload:{status:'accepted',expectedStatus:'pending'}});
    next.emailStatus = 'failed';
    await refresh();
    await card(4).locator('[data-email-status="failed"]').getByText(/Обадете се/).waitFor();
    assert.equal(await card(4).locator('a[href^="tel:"]').getAttribute('href'),'tel:'+next.phone);
    await search.fill('viktor+');
    assert.equal(await app.locator('[data-pickup-order]:visible').count(),1);
    assert.ok(await card(4).isVisible());
    await capture('mail-failure');
    await tab('settings').click();
    assert.ok(await field('pickupEnabled').isChecked());
    assert.equal(await field('leadMinutes').inputValue(),'45');
    assert.match(await tab('orders').locator('[data-pickup-pending]').innerText(),/\b1\s*$/);
  }
  try {
    await page.addInitScript(id => sessionStorage.setItem('seatmap:'+id+':admin-token','mock-session'),tenant);
    await page.goto(origin+'/r/'+tenant+'/admin'+(role==='Waiter' ? '?tab=pickup' : ''));
    if (role === 'Owner' && width===820 && !alerts) {
      await page.goto(origin+'/r/'+tenant+'/admin?tab=pickup&section=lunch&keep=1#test');
      await page.locator('[data-pickup-tab=lunch][aria-pressed=true]').waitFor();
      await page.locator('.section-switch select').selectOption('reports');
      await page.locator('[data-admin-view=reports]').waitFor();
      const url=new URL(page.url());
      assert.equal(url.searchParams.get('tab'),'reports');
      assert.equal(url.searchParams.has('section'),false);
      assert.equal(url.searchParams.get('keep'),'1');
      assert.equal(url.hash,'#test');
      await page.reload();
      await page.locator('[data-admin-view=reports]').waitFor();
      await page.locator('.section-switch select').selectOption('pickup');
      await tab('history').click();
      assert.equal(new URL(page.url()).searchParams.get('section'),'history');
      await page.reload();
      await app.locator('[data-pickup-tab=history][aria-pressed=true]').waitFor();
      await tab('orders').click();
      assert.equal(new URL(page.url()).searchParams.has('section'),false);
    }
    if (role === 'Kitchen') {
      await page.locator('[data-admin-link=orders]').waitFor();
      assert.equal(await page.locator('[data-admin-link=pickup]').count(),0);
      assert.deepEqual(reads,[]);
      return;
    }
    if (alerts === 'quick') return await checkQuickAccept();
    if (alerts) return await checkAlertFocus();
    if (role !== 'Waiter' && !(role === 'Owner' && width===820)) {
      await page.locator('[data-pickup-pending]').waitFor();
      assert.equal(reads[0],'orders?summary=true');
      await page.locator('[data-admin-link=pickup]').click();
    }
    await card(0).waitFor();
    assert.equal(await card(0).locator('[data-pickup-overdue]').count(),1);
    if (orders[2].group) {
      await app.locator('[data-pickup-filter=groups]').click();
      assert.equal(await card(0).isVisible(),false);
      await card(2).locator('.pk-filters button').nth(1).click();
      assert.match(await card(2).innerText(),/Алекс/);
      assert.match(await card(2).innerText(),/Без лук/);
      await card(2).locator('.pk-filters button').first().click();
      await app.locator('[data-pickup-filter=active]').click();
    }
    if (['Administrator','Developer','Owner'].includes(role)) {
      if (width===320) await page.locator('.admin-header-controls').getByRole('button',{name:/RU$/}).click();
      await tab('history').click();
      const tickets=app.locator('.ph-ticket');
      await tickets.nth(1).waitFor();
      await field('pickupHistorySearch').fill('Анна');
      assert.equal(await tickets.count(),1);
      await field('pickupHistorySearch').fill('');
      await tickets.last().locator('summary').click();
      assert.match(await tickets.last().innerText(),/Маргарита/);
      assert.ok(await app.locator('.ph-find select').evaluate(el=>el.clientWidth>90));
      await capture('history');
      await tab('statistics').click();
      assert.match(await app.locator('.ph-metrics').innerText(),/8,32/);
      assert.match(await app.locator('.ph-stats strong').innerText(),/20/);
      await capture('statistics');
      await tab('history').click();
      await app.locator('.ph-quick button').first().click();
      await tickets.nth(1).waitFor({state:'detached'});
      await tickets.first().waitFor();
      assert.match(await tickets.first().innerText(),/1040/);
      await tickets.first().locator('summary').click();
      assert.match(await tickets.first().innerText(),/По желание|По просьбе/);
      await field('pickupFrom').fill('2026-12-19');
      await app.locator('.ph [role=alert]').waitFor();
      if(width===320) return;
      await tab('orders').click();
    }
    if (role === 'Administrator' || role === 'Developer') {
      const russian = role === 'Administrator';
      await page.locator('.admin-header-controls').getByRole('button',{name:russian ? /RU$/ : /EN$/}).click();
      if (russian) await page.locator('.admin-header-controls button').last().click();
      await capture('queue');
      await tab('settings').click();
      assert.equal(await tab('settings').innerText(),russian ? 'Настройки' : 'Settings');
      await field('pickupEnabled').check();
      await capture('settings');
      conflict=true;
      await action('save-settings').click();
      await action('reload').waitFor();
      assert.equal(await action('save-settings').isDisabled(),true);
      assert.equal(await field('pickupEnabled').isChecked(),true);
      menus[today] = {
        date:today,photo:await page.evaluate(() => {
          const sheet = document.createElement('canvas');
          sheet.width = 600; sheet.height = 850;
          const ctx = sheet.getContext('2d');
          ctx.fillStyle = '#fff6db'; ctx.fillRect(0,0,600,850);
          ctx.fillStyle = '#192326'; ctx.font = 'bold 42px Georgia'; ctx.fillText('Обедно меню',140,140);
          ctx.font = '22px Georgia'; ctx.fillText('Пилешка пържола с картофки и кетчуп    6,30 €',42,272);
          return sheet.toDataURL('image/jpeg');
        }),
        dishes:[{id:1,name:'Пилешка пържола с картофки и кетчуп',category:'Аламинути',description:'',
          weightGrams:350,priceMinor:630}],reviewed:false,published:false,revision:'saved-draft',
      };
      await tab('lunch').click();
      await dish('name').waitFor();
      assert.equal(await dish('price').inputValue(),russian ? '6,30' : '6.30');
      assert.equal(await field('lunchReviewed').isChecked(),false);
      assert.equal(await action('publish').isDisabled(),true);
      await capture('lunch');
      await tab('settings').click();
      assert.equal(await field('pickupEnabled').isChecked(),true);
      return;
    }
    await capture('queue');
    if (role === 'Waiter') {
      assert.equal(await app.locator('[data-pickup-tab]').count(),0);
      assert.ok(reads.every(r => r === 'orders' || r === 'orders?summary=true'));
      assert.equal(await page.locator('[data-online-alert]').count(),0);
    }
    const price = i => card(0).locator('[data-lunch-price="lunch:'+i+'"]');
    const confirm = card(0).locator('[name=confirmedByPhone]');
    assert.equal(await status(0,'accepted').isDisabled(),true);
    assert.equal(await card(0).locator('[data-partial=true]').innerText(),'8,32 €');
    await price(0).fill('1000,01');
    await price(1).fill('3.95');
    assert.equal(await confirm.isDisabled(),true);
    await price(0).fill('6,50');
    await confirm.check();
    await price(0).fill('6.51');
    assert.equal(await confirm.isChecked(),false);
    await price(0).fill('6.50');
    await confirm.check();
    assert.equal(await card(0).locator('[data-partial=false]').innerText(),'23,58 €');
    await capture('quote');
    await status(0,'accepted').click();
    await status(0,'ready').waitFor();
    assert.deepEqual(writes.at(-1),{resource:'orders/'+orders[0].id,payload:{
      expectedStatus:'pending',status:'accepted',confirmedByPhone:true,
      lunchPrices:[{key:'lunch:0',priceMinor:650},{key:'lunch:1',priceMinor:395}],
    }});
    await status(0,'ready').click();
    await status(0,'completed').click();
    await card(0).waitFor({state:'hidden'});
    await status(1,'declined').click();
    await action('confirm').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(writes.length,3);
    await status(1,'declined').click();
    await field('declineReason').selectOption('guest');
    await action('confirm').click();
    await card(1).waitFor({state:'hidden'});
    assert.deepEqual(writes.at(-1).payload,{status:'declined',expectedStatus:'pending',declineReason:'guest'});
    await app.locator('[data-pickup-filter=closed]').click();
    await card(0).waitFor();
    await card(1).waitFor();
    if (role === 'Waiter') return;

    // Another device advanced this order. A conflict refresh must not replay our action.
    await app.locator('[data-pickup-filter=active]').click();
    await status(2,'ready').waitFor();
    concurrentChange = true;
    await status(2,'ready').click();
    await status(2,'completed').waitFor();
    assert.equal(writes.length,5);
    assert.equal(writes.at(-1).payload.expectedStatus,'accepted');
    assert.match(await app.locator('.pk-notice:visible').innerText(),/променена/);

    await tab('settings').click();
    await field('lunchEnabled').check();
    await field('lunchEnd').fill('10:00');
    assert.equal(await action('save-settings').isDisabled(),true);
    await field('lunchEnd').fill('14:30');
    await capture('settings');
    await action('save-settings').click();
    await app.locator('.pk-settings [role=status]').waitFor();
    assert.equal(writes.at(-1).payload.revision,'s1');
    assert.equal(settings.lunchEnabled,true);
    assert.equal(settings.pickupEnabled,false);
    await field('pickupEnabled').check();
    await action('save-settings').click();
    await app.locator('.pk-settings [role=status]').waitFor();
    assert.equal(writes.at(-1).payload.revision,'s2');
    await tab('lunch').click();
    await field('lunchPhoto').waitFor();
    assert.equal(await field('lunchDate').inputValue(),today);
    const png = await page.evaluate(() => {
      const canvas=document.createElement('canvas');
      canvas.width=960; canvas.height=1100;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fffbec'; ctx.fillRect(0,0,960,1100);
      ctx.fillStyle='#26382d'; ctx.textAlign='center'; ctx.font='bold 64px Georgia';
      ctx.fillText('Обедно меню',480,195);
      ctx.font='40px Georgia';
      ['Пилешка супа    6,50 €','Печени зеленчуци    8,25 €','Домашна торта    3,95 €'].forEach((line,i)=>ctx.fillText(line,480,400+i*160));
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await field('lunchPhoto').setInputFiles({name:'lunch.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await action('preview').click();
    await app.locator('dialog[open] img').waitFor();
    await page.keyboard.press('Escape');
    await action('publish').click();
    await action('publish').waitFor({state:'hidden'});
    await action('hide').waitFor();
    const first = menus[today];
    assert.match(first.photo,/^data:image\/jpeg;base64,/);
    assert.ok(Buffer.from(first.photo.split(',')[1],'base64').length <= 1048576);
    assert.equal(first.published,true);
    assert.deepEqual(first.dishes,[]);
    assert.equal(first.reviewed,false);
    await capture('lunch');
    await action('hide').click();
    await action('publish').waitFor();
    assert.equal(menus[today].published,false);
    assert.equal(writes.at(-1).payload.revision,first.revision);

    // A verified name is an opt-in suggestion only, never a source of prices.
    await action('recognize').waitFor();
    await action('add-dish').click();
    assert.equal(await page.locator('[data-back-to-top]').isVisible(), false, 'keep prices unobstructed');
    await dish('name').fill('Пилешка супь');
    await action('suggest-name').waitFor();
    assert.equal(await dish('name').inputValue(),'Пилешка супь');
    await dish('price').fill('6,51');
    await action('suggest-name').click();
    assert.equal(await dish('name').inputValue(),'Пилешка супа');
    assert.equal(await dish('price').inputValue(),'6,51');
    await dish('category').fill('Супи');
    await dish('weight').fill('0');
    assert.equal(await action('hide').isDisabled(),true);
    await dish('weight').fill('10000');
    assert.equal(await action('hide').isDisabled(),true);
    await dish('weight').fill('250');
    await dish('price').fill('1.234');
    assert.equal(await field('lunchReviewed').isDisabled(),true);
    await dish('price').fill('6,50');
    await app.locator('[data-lunch-row="1"] summary').click();
    await dish('description').fill('С моркови');
    assert.equal(await action('publish').isDisabled(),true);
    await action('add-dish').click();
    await dish('name',2).fill('Печени зеленчуци');
    await dish('price',2).fill('8.25');
    await capture('lunch-editor');
    await action('hide').click();
    await app.locator('.pk-lunch .pk-notice').waitFor();
    assert.deepEqual(menus[today].dishes,[
      {id:1,name:'Пилешка супа',category:'Супи',description:'С моркови',weightGrams:250,priceMinor:650},
      {id:2,name:'Печени зеленчуци',category:'',description:'',weightGrams:null,priceMinor:825},
    ]);
    assert.equal(menus[today].reviewed,false);
    assert.equal(menus[today].published,false);
    await field('lunchDate').fill('2026-12-19');
    await action('preview').waitFor({state:'hidden'});
    await field('lunchDate').fill(today);
    await dish('name').waitFor();
    assert.equal(await dish('name').inputValue(),'Пилешка супа');
    await field('lunchReviewed').check();
    assert.equal(await action('publish').isEnabled(),true);
    await dish('price').fill('10000.01');
    assert.equal(await field('lunchReviewed').isChecked(),false);
    assert.equal(await action('hide').isDisabled(),true);
    await dish('price').fill('6,50');
    await field('lunchReviewed').check();
    await action('remove-dish').last().click();
    await action('confirm').click();
    assert.equal(await field('lunchReviewed').isChecked(),false);
    assert.equal(await app.locator('[data-lunch-row]').count(),1);
    await field('lunchReviewed').check();
    await action('publish').click();
    await action('publish').waitFor({state:'hidden'});
    assert.ok(menus[today].reviewed && menus[today].published && menus[today].dishes.length === 1);
    assert.ok(reads.includes('lunch-dictionary'));
    page.once('dialog', dialog => dialog.accept());
    await field('lunchPhoto').setInputFiles({name:'new.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await field('lunchReviewed').waitFor({state:'hidden'});
    assert.equal(await app.locator('[data-lunch-row]').count(),0);
    page.once('dialog', dialog => dialog.accept());
    await field('lunchDate').fill('2026-12-19');
    await action('copy').click();
    await action('preview').waitFor();
    assert.equal(await app.locator('[data-lunch-row]').count(),0);
    conflict=true;
    await action('publish').click();
    await action('reload').waitFor();
    assert.equal(await action('publish').isDisabled(),true);
    assert.ok(await action('preview').isVisible());
    assert.equal(writes.at(-1).payload.date,'2026-12-19');
    assert.equal(writes.at(-1).payload.revision,'');
    assert.equal(writes.at(-1).payload.photo,first.photo);
    page.once('dialog', dialog => dialog.accept());
    await field('lunchDate').fill(today);
    await action('remove-photo').click();
    await action('confirm').click();
    await action('preview').waitFor({state:'hidden'});
    assert.equal(menus[today].published,false);
    assert.equal(menus[today].photo,'');
    assert.deepEqual(menus[today].dishes,[]);
    assert.equal(menus[today].reviewed,false);

    // Older servers only understand the photograph. Never offer an editor that would drop all lines.
    menus['2026-12-20'] = {date:'2026-12-20',photo:first.photo,published:false,revision:'legacy'};
    await field('lunchDate').fill('2026-12-20');
    await action('preview').waitFor();
    assert.equal(await action('recognize').count(),0);
    assert.equal(await action('add-dish').count(),0);
    await action('publish').click();
    await action('publish').waitFor({state:'hidden'});
    assert.equal('dishes' in writes.at(-1).payload,false);
  } finally {
    await page.close();
    assert.deepEqual(errors,[]);
  }
}
try {
  for (const width of [390,820]) await check('Administrator',width,'casa-di-fratelli','quick');
  console.log('PASS pickup alert snooze, queue handoff, direct acceptance and concurrent change');
  await check('Owner',820,'casa-di-fratelli',true);
  console.log('PASS pickup alert focus, drafts and email');
  for (const [role, width, tenant] of [['Owner',320],['Owner',820],['Waiter',390,'cofein'],['Kitchen',820],['Administrator',390,'cofein'],['Developer',1180]]) {
    await check(role,width,tenant);
    console.log('PASS pickup admin',role,width);
  }
} finally { await browser.close(); }
