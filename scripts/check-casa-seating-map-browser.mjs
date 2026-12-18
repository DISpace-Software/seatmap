// Usage: node scripts/check-casa-seating-map-browser.mjs <private-local-state.json> <output-directory> <playwright-index.mjs> <chromium-executable>
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const [statePath, output, playwrightPath, chromiumPath] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const state=JSON.parse(await fs.readFile(statePath,'utf8'));
assert.equal(state.localOnly,true);assert.equal(new URL(state.apiUrl).hostname,'127.0.0.1');assert.equal(new URL(state.origin).hostname,'127.0.0.1');
const tenant='casa-di-fratelli', auth=state.tenants[tenant], checks=[], errors=[], created=[];
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const date=new Date(Date.parse(today+'T12:00:00Z')+2*86400000).toISOString().slice(0,10);
const record=(name,details={})=>checks.push({name,passed:true,...details});
async function api(path,method='GET',body,authenticated=true){
 const r=await fetch(state.apiUrl+path,{method,redirect:'error',headers:{'Content-Type':'application/json','X-Tenant-Id':tenant,...(authenticated?{'X-Admin-Token':auth.auth.token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const text=await r.text(); let data;try{data=JSON.parse(text);}catch{data=text;}
 return {status:r.status,data};
}
const browser=await chromium.launch({headless:true,executablePath:chromiumPath});
const context=await browser.newContext({viewport:{width:1440,height:1100},timezoneId:'Europe/Sofia',serviceWorkers:'block'}),page=await context.newPage();
const allowedOrigins=new Set([new URL(state.origin).origin,new URL(state.apiUrl).origin]);
await context.route('**/*',route=>allowedOrigins.has(new URL(route.request().url()).origin)?route.continue():route.abort());
const reservationsUrl=new URL('/api/reservations',state.apiUrl).href;
const isCreate=request=>request.url()===reservationsUrl&&request.method()==='POST';
let attempts=0;
page.on('request',request=>{if(isCreate(request)) attempts++;});
page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
const shot=name=>page.screenshot({path:`${output}/${name}.png`,fullPage:true});
const mapTable=id=>page.locator(`[data-table-code="${id}"]`);
const mapButton=()=>page.getByRole('button',{name:/^Карта на резервациите/}).first();
const visit=()=>page.locator('.shift-table .shift-visit').filter({hasText:'QA Local Casa 23'});
const form=()=>page.getByRole('form',{name:'Резервация',exact:true});
const basePayload={guestName:'QA Local Casa 23',phone:'+359000000023',email:'',reservedDate:date,reservedTime:'19:00',guestCount:6,area:'indoor',tableIds:['23'],createdByAdmin:true,privacyConsent:true};
async function fillMap(name='QA Local Casa 23'){
 await form().getByLabel('Име',{exact:true}).fill(name);
 await form().getByLabel('Телефон',{exact:true}).fill(basePayload.phone);
 await form().getByLabel('Дата',{exact:true}).fill(date);
 await form().getByLabel('Час',{exact:true}).selectOption('19:00');
 await form().getByLabel('Гости',{exact:true}).fill('6');
}
try{
 await fs.mkdir(output,{recursive:true});
 const plan=(await api('/api/floor-plan')).data;
 const table23=plan.tables.find(t=>t.id==='23');assert.equal(table23.seats,4);basePayload.area=table23.area;
 await page.goto(`${state.origin}/r/casa-di-fratelli/admin`);
 await page.locator('input[type=email]').fill(auth.email);await page.locator('input[type=password]').fill(auth.password);await page.locator('button[type=submit]').click();
 await mapButton().click();
 await page.locator('input[name="expandedMapDate"]').fill(date);
 assert.equal(await page.locator('input[name="expandedMapDate"]').inputValue(),date);
 await mapTable('23').click();await page.getByRole('button',{name:'Създай резервация',exact:true}).click();
 await fillMap();await shot('01-map-create-six-before-save');
 const createResponse=page.waitForResponse(r=>isCreate(r.request()));
 await form().getByRole('button',{name:'Запази',exact:true}).click();
 const cr=await createResponse;assert.equal(cr.status(),200);const reservation=await cr.json();created.push(reservation.id);
 await form().waitFor({state:'hidden'});
 assert.equal((await api('/api/reservations')).data.find(r=>r.id===reservation.id).guestCount,6);
 await shot('02-map-created-six');record('Map creates six guests at nominal four-seat Casa table23 through real authenticated API',{status:200,id:reservation.id});
 await mapTable('23').focus();await mapTable('23').press('Enter');await page.getByRole('button',{name:'Създай резервация',exact:true}).click();await fillMap('QA Duplicate Casa 23');
 const duplicateResponse=page.waitForResponse(r=>isCreate(r.request()));
 await form().getByRole('button',{name:'Запази',exact:true}).click();
 const duplicate=await duplicateResponse;
 assert.equal(duplicate.status(),409);
 const conflict=await duplicate.json();
 assert.equal(conflict.code,'SAME_TABLE_TIME');
 assert.equal(conflict.reservedTime,'19:00');
 assert.deepEqual(conflict.tableIds,['23']);
 assert.deepEqual(conflict.conflictingReservationIds,[reservation.id]);
 const warning=page.locator('[data-same-time-dialog]');
 await warning.waitFor();
 assert.match(await warning.innerText(),/23.*19:00/);
 await shot('03-map-same-time-warning');
 await warning.locator('[data-same-time-cancel]').click();
 await warning.waitFor({state:'hidden'});
 assert.equal(await form().getByLabel('Име',{exact:true}).inputValue(),'QA Duplicate Casa 23');
 assert.equal(await form().getByLabel('Телефон',{exact:true}).inputValue(),basePayload.phone);
 assert.equal(await form().getByLabel('Дата',{exact:true}).inputValue(),date);
 assert.equal(await form().getByLabel('Час',{exact:true}).inputValue(),'19:00');
 assert.equal(await form().getByLabel('Гости',{exact:true}).inputValue(),'6');
 assert.equal(attempts,2);
 const matches=(await api('/api/reservations')).data.filter(row=>row.reservedDate===date&&row.reservedTime==='19:00'&&row.status==='Approved'&&row.tableIds.includes('23'));
 assert.deepEqual(matches.map(row=>row.id),[reservation.id]);
 await shot('04-map-draft-retained');
 record('Server warns on a duplicate time and cancellation keeps the draft without creating a second booking',{status:409,code:conflict.code});
 await form().getByRole('button',{name:'Откажи',exact:true}).click();
 // Exercise edit using the same shared map dialog.
 await mapTable('23').focus();await mapTable('23').press('Enter');
 await visit().click();
 await page.getByRole('dialog',{name:'QA Local Casa 23',exact:true}).getByRole('button',{name:'Редактирай',exact:true}).click();
 await form().getByLabel('Гости',{exact:true}).fill('7');
 const editResponse=page.waitForResponse(r=>r.url().endsWith(`/api/reservations/${reservation.id}`)&&r.request().method()==='PATCH');
 await form().getByRole('button',{name:'Запази',exact:true}).click();assert.equal((await editResponse).status(),200);await form().waitFor({state:'hidden'});
 assert.equal((await api('/api/reservations')).data.find(r=>r.id===reservation.id).guestCount,7);
 record('Existing map edit retains staff capacity override for seven guests');

 // Prefer the saved Cyrillic table. Fresh --hold databases have only numbered tables.
 const pair=['29',plan.tables.some(t=>t.id==='29а')?'29а':'23'];
 assert.ok(!plan.combinations.some(group=>group.length===2&&pair.every(id=>group.includes(id))));
 async function openMove(id) {
   await mapTable(id).focus(); await mapTable(id).press('Enter');
   await visit().click();
   await page.getByRole('dialog',{name:'QA Local Casa 23',exact:true}).getByRole('button',{name:'Премести',exact:true}).click();
 }
 async function saveMove(ids) {
   for(const id of ids) {assert.equal(await mapTable(id).isEnabled(),true); await mapTable(id).focus(); await mapTable(id).press('Enter');}
   const panel=page.getByRole('dialog',{name:'Премести резервация',exact:true});
   const response=page.waitForResponse(r=>r.url().endsWith(`/api/reservations/${reservation.id}/tables`)&&r.request().method()==='PATCH');
   await panel.getByRole('button',{name:'Запази',exact:true}).click(); assert.equal((await response).status(),200);
   await panel.waitFor({state:'hidden'});
   const row=(await api('/api/reservations')).data.find(r=>r.id===reservation.id);
   assert.deepEqual(new Set(row.tableIds),new Set(ids));assert.equal(row.guestCount,7);
 }
 await openMove('23'); await saveMove(['29']);
 record('Browser map move permits seven guests on nominal six-seat table29');
 await openMove('29'); await saveMove(pair);
 await shot('05-moved-custom-pair');
 record('Browser map saves two tables without a configured public combination',{pair});
 await page.reload();await mapButton().waitFor();
 const persisted=(await api('/api/reservations')).data.find(r=>r.id===reservation.id);
 assert.deepEqual(new Set(persisted.tableIds),new Set(pair));assert.equal(persisted.guestCount,7);
 record('Edited guest count and custom combined seating survive reload');
 assert.deepEqual(errors,[]);record('No browser JavaScript errors');
}catch(e){checks.push({name:'Failure',passed:false,error:e.message,stack:e.stack?.split('\n').slice(0,4).join('\n')});await shot('failure').catch(()=>{});process.exitCode=1;}
finally{
 for(const id of created){const r=await api(`/api/reservations/${id}/cancel`,'PATCH');if(r.status!==200)checks.push({name:`Cleanup${id}`,passed:false,status:r.status});}
 await context.close();await browser.close();
 const report={localOnly:true,realBrowser:true,browser:'Chromium1243 via Playwright',passed:checks.every(c=>c.passed),checks,errors};await fs.writeFile(`${output}/browser-report.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}
