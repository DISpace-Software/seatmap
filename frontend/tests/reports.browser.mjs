// SEATMAP_SCREENSHOTS=/tmp/reports node tests/reports.browser.mjs dist-admin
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
const origin = 'http://127.0.0.1:39253';
const tenant = 'casa-di-fratelli';
const admin = '/r/' + tenant + '/admin';
const token = 'mock-test-session';
const savedTables = Object.entries({ indoor: defaultIndoorTables, garden: defaultGardenTables, openTerrace: defaultOpenTerraceTables })
  .flatMap(([area, tables]) => tables.map(t => ({ ...t, area, isActive: true })));
const plan = { ...getAdminSessionPlan({ loaded: true, savedTables }, { isCasa: true }), revision: 'local' };
const today = '2026-12-18';
const reservations = Array.from({length:42},(_,i) => ({
  id:i+1, guestName:'Guest '+i, guestCount:2+i%4, reservedDate:'2026-12-'+(12+i%7),
  reservedTime:'12:00', status:i<4?'Cancelled':'Released', isNoShow:i<3,
  hasCompletedVisit:i>=4, isWalkIn:i%8===7, createdByAdmin:i%3===0,
  bookingOrigin:i%3===0?'staff':i%9===1?'waitlist':'guest'
}));
const orders = reservations.slice(4).map((row,i) => ({
  id:i+1,reservationId:row.id,status:i<2?'New':i===2?'Completed':'Paid',
  assignedWaiterId:i%3+1,assignedWaiterName:['Мария Николова','Стефан Иванов','Анна Петрова'][i%3],
  tableLabel:String(1+i%12),totalPrice:(i%4+1)*12.5,
  items:[{id:i+1,menuItemId:i%6+1,name:['Паста с трюфел','Бурата','Ризото','Тирамису','Фокача','Капрезе'][i%6],
    quantity:i%4+1,unitPrice:12.5,status:'Done'}]
}));
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
try {
  for (const width of [820,390,1440,320,1024]) {
    const page = await browser.newPage({viewport:{width,height:width===820?1180:width===1024?768:900},
      isMobile:width<=1024,hasTouch:width<=1024,serviceWorkers:'block',timezoneId:'Europe/Sofia'});
    const errors=[];
    let role='Owner';
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date(today+'T16:00:00Z'));
    await page.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url()), p=url.pathname;
      if(p.startsWith('/api/')){
        if(!['OPTIONS','GET'].includes(req.method())) { errors.push(p); return route.abort(); }
        const data={
          '/api/branding':{name:'Casa di Fratelli',timeZoneId:'Europe/Sofia'},
          '/api/admin/context':{tenantId:tenant},'/api/admin/me':{user:{role,id:1,name:'Team'}},
          '/api/product-tier':{tier:'Pro',isPro:true},'/api/floor-plan':plan,
          '/api/waitlist':{settings:{enabled:false},metrics:{waiting:0,offered:0},entries:[],zones:plan.zones},
          '/api/recipes/summary':[{id:1,cost:2,status:'Ready'}],
          '/api/reservations':[...reservations,...Array.from({length:8},(_,i)=>({id:100+i,guestName:'Гость '+i,
            guestCount:4,status:'Pending',reservedDate:today,reservedTime:'20:00',tableIds:[],bookingOrigin:'guest'}))],'/api/dining-orders':role==='Owner' ? orders : [{...orders[0],
            items:[{...orders[0].items[0],status:'New',kind:role==='Kitchen'?'Dish':'Drink',queuedAtUtc:'2026-12-18T15:43:00Z'}]}],'/api/seasonal-zones':{closedAreas:[]},
          '/api/restaurant-closure':{isActive:false},'/api/pickup/orders':{pending:0}
        };
        return route.fulfill({json:data[p]??[],headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'*'}});
      }
      const file=path.resolve(root,p===admin?(existsSync(path.join(root,'admin.html'))?'admin.html':'index.html'):'.'+p);
      return url.origin===origin && file.startsWith(root+path.sep) && existsSync(file)?route.fulfill({path:file}):route.abort();
    });
    await page.addInitScript(({tenant,token})=>sessionStorage.setItem('seatmap:'+tenant+':admin-token',token),{tenant,token});
    if (width===820) orders[3].totalPrice+=1;
    await page.goto(origin+admin);
    await page.locator('[name=findSection]').fill('отчёт');
    assert.equal(await page.locator('[data-admin-link=reports]').count(),1);
    await page.locator('[name=findSection]').fill('');
    await page.locator('.shift-tasks button').first().click();
    assert.equal(await page.locator('[name=reservationStatusFilter]').inputValue(),'Pending');
    if(width<1280){
      await page.locator('.admin-rsv-row > button').first().click();
      if(width>=768) {
        await page.locator('.rsv-index button').nth(1).click();
        assert.match(await page.locator('.admin-rsv-row[data-expanded=true]').innerText(),/Гость 1/);
      }
      if(screenshots) await page.screenshot({path:path.join(screenshots,'bookings-'+width+'.png'),fullPage:true,animations:'disabled'});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    }
    await page.locator('.section-switch select').selectOption('reports');
    const visitors = page.locator('[data-report=guests]');
    await visitors.getByText('Резервации · 38', {exact:true}).waitFor();
    await page.getByRole('button',{name:/: RU$/}).click();
    if(width===390) await page.evaluate(()=>document.documentElement.dataset.theme='light');
    const guests=page.locator('[data-report=guests] strong');
    await guests.waitFor();
    assert.deepEqual(await page.locator("[data-bookings=total] td").allTextContents(),["45","41","138","1"]);
    assert.equal(Number(await guests.innerText()),reservations.slice(4).reduce((sum,r)=>sum+r.guestCount,0));
    assert.equal(await page.locator('.rp-part').count(),3);
    assert.deepEqual(await page.locator('.rp-bookings details tbody td').allTextContents(),['41','138','33']);
    assert.equal(await page.locator('.rp-bars button').count(),7);
    await page.evaluate(()=>window.scrollTo(0,0));
    if(screenshots) await page.screenshot({path:path.join(screenshots,'reports-'+width+'.png'),fullPage:true,animations:'disabled'});
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.rp,.rp-surface,.rp-controls')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)),[]);
    if(width===820) {
      await page.locator('[data-report-discrepancies] summary').click();
      await page.locator('[data-report-discrepancies] button').click();
      const bill=page.locator('[data-bill-id="4"]');
      await bill.locator('[aria-expanded=true]').first().waitFor();
      await bill.getByRole('button',{name:/К отчёту/}).click();
      await guests.waitFor();
    assert.deepEqual(await page.locator("[data-bookings=total] td").allTextContents(),["45","41","138","1"]);
      orders[3].totalPrice-=1;
    }
    await page.locator('.rp-compare:not([data-report-discrepancies]) summary').click();
    assert.equal(await page.locator('.rp-compare:not([data-report-discrepancies]) div').count(),4);
    await page.locator('.rp-cost button').click();
    await page.locator('.rp-cost [role=status]').waitFor();
    assert.match(await page.locator('.rp-cost [role=status]').innerText(),/1 \/ 6/);
    await page.locator('.rp-switch').click();
    await page.locator('[name=reportsPeriod]').selectOption('range');
    await page.locator('[name=reportFrom]').fill('2026-12-19');
    await page.locator('.rp [role=alert]').waitFor();
    await page.locator('[name=reportTo]').fill('2026-12-20');
    assert.equal(await guests.innerText(),'0');
    await page.locator('.section-switch select').selectOption('orders');
    assert.equal(new URL(page.url()).searchParams.get('tab'),'orders');
    await page.reload();
    await page.locator('[data-admin-view=orders]').waitFor();
    await page.locator('.shift-filters button').nth(1).click();
    assert.equal(await page.locator('.shift-filters b').innerText(),'2');
    await page.locator('[name=orderSearch]').fill('Бурата');
    assert.equal(await page.locator('.shift-filters b').innerText(),'1');
    await page.locator('[name=orderSearch]').fill('');
    if(width===820) {
      for(role of ['Kitchen','Bar']) {
        await page.reload();
        const link=page.locator('[data-admin-link=orders]');
        await page.locator('[data-admin-link=orders],article time[datetime]').first().waitFor();
        if(await link.isVisible()) await link.click();
        assert.match(await page.locator('article time[datetime]').first().innerText(),/17/);
        assert.equal(await page.locator('[data-admin-link=reports]').count(),0);
      }
    }
    assert.deepEqual(errors,[]);
    console.log('PASS report and open bills',width);
    await page.close();
  }
} finally { await browser.close(); }
