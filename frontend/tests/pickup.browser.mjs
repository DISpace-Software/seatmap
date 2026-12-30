import { lunchSelection } from "../src/components/pickup/model.js";
// Exercise the packaged sites. Requests including POSTs never leave this intercepted page.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { CASA_BRANDING } from "../src/config/tenantBranding.js";

const [site, dir] = process.argv.slice(2);
assert.ok(["casa", "cofein"].includes(site) && dir);
const root = path.resolve(dir);
const entry = !existsSync(path.join(root, "index.html")) && site === "cofein" ? "cofein-preview.html" : "index.html";
const casa = site === "casa";
const tenant = casa ? "casa-di-fratelli" : "cofein";
const base = "http://127.0.0.1:39147";
const endpoint = "/api/v1/restaurants/" + tenant + "/pickup";
const storage = "seatmap.pickup." + tenant;
const id = "1559f9e9-2daa-4394-affe-f57261ff94cb";
const secondId = "5345e257-d836-4478-b66f-44f155df2db9";
const date = "2026-12-18";
const lunchDishes = [
  { id: 1, category: "Супи", name: "Крем супа от тиква", description: "Печена тиква и джинджифил", weightGrams: 250, priceMinor: 350 },
  { id: 2, category: "Дневни обедни предложения", name: "Пилешко филе с ориз", description: "", weightGrams: 350, priceMinor: 650 },
  { id: 3, category: "Десерти", name: "Домашен крем карамел", description: "", weightGrams: null, priceMinor: 300 },
];
const dishes = [
  { id: 123, name: "Салата Капрезе", description: "Домати, моцарела, пресен босилек и зехтин", weight: "320 г", category: "salads", priceMinor: 1055 },
  { id: 125, name: "Ризото с манатарки", description: "Ориз арборио, манатарки, пармезан и мащерка", weight: "350 г", category: "mains", priceMinor: 1220 },
  { id: 127, name: "Шоколадово суфле", description: "Черен шоколад и ванилов сладолед", weight: "150 г", category: "desserts", priceMinor: 610 },
];

function lunchPhoto() {
  const canvas = document.createElement("canvas");
  canvas.width = 700;
  canvas.height = 810;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff8e9";
  ctx.fillRect(0, 0, 700, 810);
  ctx.strokeStyle = ctx.fillStyle = "#223f34";
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 22, 656, 766);
  ctx.textAlign = "center";
  ctx.font = "600 21px Arial";
  ctx.fillText("О Б Е Д   •   1 1 : 3 0   –   1 5 : 0 0", 350, 110);
  ctx.font = "italic 66px Georgia";
  ctx.fillText("Обедно меню", 350, 207);
  for (const [i, text] of ["Крем супа от тиква", "Пилешко филе с ориз", "Домашен крем карамел"].entries()) {
    ctx.fillStyle = "#223f34";
    ctx.font = "36px Georgia";
    ctx.fillText(text, 350, 355 + 142 * i);
    ctx.fillStyle = "#815637";
    ctx.font = "600 26px Arial";
    ctx.fillText(["3,50 €", "6,50 €", "3,00 €"][i], 350, 402 + 142 * i);
  }
  return canvas.toDataURL("image/jpeg", .91);
}

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  for (const width of [390, 1120]) {
    const mixed = width === 390;
    const lang = casa && !mixed ? "en" : "bg";
    const page = await browser.newPage({ viewport: { width, height: 852 }, isMobile: mixed, hasTouch: mixed,
      serviceWorkers: "block", reducedMotion: "reduce" });
    page.setDefaultTimeout(7500);
    const errors = [], posts = [], reads = [], rejected = [];
    let emailError, group, groupSecret;
    const photo = await page.evaluate(lunchPhoto);
    const lunch = { date, photo, revision: "r1", published: true };
    const reviewed = { ...lunch, revision: "r3", reviewed: true, dishes: lunchDishes };
    const catalog = { date, now: "12:00", timeZoneId: "Europe/Sofia", serverNowUtc: "2026-12-18T10:00:00Z",
      refreshInSeconds: 240, pickupEnabled: false, pickupStart: "11:00", pickupEnd: "21:30", discountPercent: 15,
      lunchStart: "11:30", lunchEnd: "15:00", slots: [], lunch: null };
    let receipt, full = 0, reused = 0, canRecover = mixed;
    await page.addInitScript(language => {
      localStorage.setItem("restaurant-lang", language);
      localStorage.setItem("restaurant-theme", language === "en" ? "light" : "dark");
      document.cookie = "casa_cookie_consent=rejected; path=/";
    }, lang);
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      const file = path.resolve(root, ["/", "/menu"].includes(url.pathname) ? entry : "." + url.pathname);
      if (req.method() === "GET" && url.origin === base && file.startsWith(root + path.sep)) return route.fulfill({ path: file });
      const reply = (json, status = 200) => route.fulfill({ status, json, headers: {
        "Access-Control-Allow-Origin": base, "Access-Control-Allow-Headers": "content-type,x-pickup-token,x-lunch-revision",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      } });
      if (req.method() === "OPTIONS") return reply({});
      if (url.pathname.startsWith(endpoint)) {
        const headers = req.headers();
        if (headers.referer || headers["x-admin-token"] || headers.authorization || headers.cookie) errors.push(req.url());
        if (url.pathname === endpoint && req.method() === "GET") {
          if (url.searchParams.get("language") !== lang) errors.push("language");
          const list = url.searchParams.get("catalog") === "true" && catalog.pickupEnabled;
          if (list) full++;
          if (catalog.lunch && headers["x-lunch-revision"] === catalog.lunch.revision) {
            if (list) reused++;
            return reply({ ...catalog, lunch: { ...catalog.lunch, photo: "" }, menu: list ? dishes : [] });
          }
          return reply({ ...catalog, menu: list ? dishes : [] });
        }
        if (casa && url.pathname.startsWith(endpoint + "/groups")) {
          const body=req.postDataJSON();
          if (body.action === "create") {
            groupSecret=body.secret;
            group={id,host:true,title:body.title,date,slot:body.slot,version:1,discount:15,
              deadline:new Date(Date.now()+900000),now:new Date(),people:[{mine:true,name:body.name,items:[],note:""}]};
          }
          assert.equal(body.secret,groupSecret);
          if(body.action==="save"){
            assert.equal(body.items[0].key,"menu:123");
            group.people[0].items=[{...body.items[0],name:dishes[0].name}];
            group.version++;
          }
          return reply(group);
        }
        if (url.pathname === endpoint + "/orders" && req.method() === "POST") {
          const body = req.postDataJSON();
          if (emailError) {
            rejected.push(body);
            if (emailError === "ORDER_EMAIL_UNAVAILABLE") catalog.emailConfirmationEnabled = false;
            return reply({ code: emailError }, emailError === "INVALID_EMAIL" ? 400 : 409);
          }
          posts.push(body);
          if (posts.length > 1) {
            receipt = { id: secondId, number: "0043", date, time: body.time, status: "pending", discountPercent: 15,
              needsPricing: false, hasLunch: true, emailRequested: Boolean(body.email),
              subtotalMinor: mixed ? 2055 : 1000, discountMinor: mixed ? 308 : 150,
              totalMinor: mixed ? 1747 : 850, items: body.items.map(row => ({ ...row, name: row.key === "menu:123" ?
                dishes[0].name : lunchDishes.find(d => row.key === "lunch:" + d.id)?.name })) };
            return reply(receipt);
          }
          receipt = { id, number: "0042", date, time: body.time, status: "pending", discountPercent: 15, needsPricing: true,
            hasLunch: true, subtotalMinor: mixed ? 1055 : 0, discountMinor: mixed ? 158 : 0, totalMinor: mixed ? 897 : 0,
            items: [...body.items.map(row => ({ ...row, name: dishes[0].name })),
              { key: "lunch:0", name: body.lunchItems[0].name, quantity: 2, priceMinor: null }] };
          if (!mixed) return route.abort(); // Server succeeded, but client never saw its response.
          return reply(receipt);
        }
        if (req.method() === "GET" && [endpoint + "/orders/current", endpoint + "/orders/" + receipt?.id].includes(url.pathname)) {
          if (!posts.length || headers["x-pickup-token"] !== posts.at(-1).requestId || url.search) errors.push("token");
          reads.push(url.pathname);
          return canRecover ? reply(receipt) : reply({ code: "ORDER_NOT_FOUND" }, 404);
        }
      }
      if (!url.pathname.startsWith("/api/") || req.method() !== "GET") {
        errors.push(req.method() + " " + url.pathname);
        return route.abort();
      }
      const menu = dishes.map(row => ({ ...row, nameBg: row.name, price: row.priceMinor / 100, isActive: true, department: "Kitchen" }));
      return reply(url.pathname.endsWith("/branding") ? casa ? CASA_BRANDING : { name: "Cofein" }
        : url.pathname.endsWith("closure") ? { isActive: false } : url.pathname.endsWith("/menu") ? menu : []);
    });
    const dialog = page.locator("dialog[data-pickup-dialog]");
    const launch = (view, placement = "home") => page.locator(`[data-pickup-entry="${placement}"] [data-pickup-open="${view}"]`);
    const tab = view => dialog.locator(`[data-pickup-tab="${view}"]`).click();
    const update = async () => {
      const fetched = page.waitForResponse(r => r.request().method() === "GET" && new URL(r.url()).pathname === endpoint);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await fetched;
    };
    const snap = async name => {
      if (!process.env.SEATMAP_SCREENSHOTS) return;
      await page.screenshot({ path: path.join(process.env.SEATMAP_SCREENSHOTS, [site, "pickup", name, page.viewportSize().width].join("-") + ".png"),
        animations: "disabled" });
    };
    async function delivery(enabled) {
      if (!casa) return;
      const action = page.locator(".site-hero .luxury-button");
      assert.equal(await page.locator("#delivery [data-pickup-entry]").count(), 0);
      assert.equal(await page.locator("#delivery .delivery-card").count(), 2);
      if (enabled) {
        assert.match(await action.innerText(), /Поръчай за вземане|Order for pickup/i);
        assert.match(await launch("menu").innerText(), /−15%/);
        assert.equal(await page.locator('.site-hero a[href^="tel:"]').count(), 1);
        await action.click();
        await dialog.locator("[data-pickup-add]").first().waitFor();
        assert.equal(await page.locator("dialog.casa-dialog[open]").count(), 0);
        assert.equal(await dialog.locator("a.delivery-card").count(), 0);
        await dialog.locator("[data-pickup-close]").click();
        await dialog.waitFor({ state: "hidden" });
        return;
      }
      await action.click();
      const popup = page.locator("dialog.casa-dialog[open]");
      for (const prefix of ["https://glovoapp.com/", "https://wolt.com/", "tel:+359888218318"]) {
        await popup.locator(`a[href^="${prefix}"]`).waitFor();
      }
      assert.match(await popup.locator('a[href^="tel:"]').innerText(), /10%/);
      await page.keyboard.press("Escape");
      await popup.waitFor({ state: "hidden" });
    }
    const loaded = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
    Object.assign(catalog,{lunch:reviewed,pickupEnabled:true,slots:["12:30"]});
    const prefix = "#seatmap-lunch/" + tenant + "/" + date + "/";
    for (const invalid of ["r2/1x2x350", "r3/1x2x349", "r3/1x2x350,1x1x350", "r3/1x21x350"]) {
      assert.equal(lunchSelection(prefix + invalid, tenant, catalog), null);
    }
    assert.equal(lunchSelection(prefix + "r3/1x2x350", "other", catalog), null);
    await page.goto(base + "/#seatmap-lunch/" + tenant + "/" + date + "/r3/1x2x350");
    await dialog.locator('[data-pickup-total="595"]').waitFor();
    assert.equal(posts.length,0);
    assert.equal(new URL(page.url()).hash,"");
    Object.assign(catalog,{lunch:null,pickupEnabled:false,slots:[]});
    await page.reload();
    full = 0;
    reused = 0;
    reads.length = 0;
    await loaded;
    await delivery(false);
    assert.equal(await page.locator("[data-pickup-entry]").count(), 0);
    catalog.lunch = lunch;
    await update();
    await launch("lunch").waitFor();
    // A changed revision with no image must never show the cached photo.
    catalog.lunch = { ...lunch, revision: "r2", photo: "" };
    await update();
    await launch("lunch").waitFor({ state: "hidden" });
    catalog.lunch = lunch;
    await update();
    await launch("lunch").click();
    const zoom = dialog.locator("[data-pickup-zoom]");
    await zoom.click();
    await dialog.locator(".pk-enlarged img").waitFor();
    assert.equal(await dialog.locator("[name=lunchName]").count(), 0);
    await page.keyboard.press("Escape");
    await zoom.waitFor();
    assert.equal(await dialog.locator("[name=lunchName]").count(), 0);
    // The reviewed lunch list must also work as a stand-alone read-only menu.
    const rows = dialog.locator("[data-pickup-lunch-dish]");
    catalog.lunch = reviewed;
    await update();
    await rows.first().waitFor();
    assert.deepEqual(await rows.locator("h3").allTextContents(), lunchDishes.map(d => d.name));
    assert.equal(await dialog.locator("[data-pickup-add], [data-pickup-add-lunch]").count(), 0);
    assert.equal(await rows.last().locator("small").count(), 0);
    await snap("lunch-list");
    catalog.now = "15:00";
    await update();
    await zoom.waitFor({ state: "hidden" });
    await dialog.locator("[data-pickup-close]").click();
    await launch("lunch").waitFor({ state: "hidden" });
    assert.equal(full, 0);
    Object.assign(catalog, { now: "12:00", pickupEnabled: true, slots: ["12:30", "13:15", "15:00", "18:30"], lunch: null });
    await update();
    await launch("menu").waitFor();
    assert.equal(await launch("lunch").count(), 0);
    await delivery(true);
    catalog.lunch = lunch;
    await update();
    await launch("lunch").waitFor();
    await snap("home");
    if (casa) await page.goto(base + "/menu");
    else await page.locator(".hero-actions .text-link").click();
    await launch("lunch", "menu").click();
    await dialog.locator("[name=lunchName]").fill("Пилешко филе с ориз");
    assert.ok(reused > 0);
    assert.equal(await zoom.locator("img").getAttribute("src"), photo);
    await dialog.locator("[name=lunchQuantity]").fill("2");
    await snap("lunch");
    await dialog.locator("[data-pickup-add-lunch]").click();
    if (mixed) {
      await tab("menu");
      await snap("catalog");
      await dialog.locator("[type=search]").fill("босилек");
      assert.equal(await dialog.locator("[data-pickup-add]").count(), 1);
      await dialog.locator('[data-pickup-add="123"]').click();
    }
    await tab("cart");
    await dialog.locator("[data-pickup-partial]").waitFor();
    assert.equal(await dialog.locator("[name=email]").count(), 0); // Legacy API.
    assert.equal(await dialog.locator("[data-pickup-total]").count(), Number(mixed));
    if (mixed) await dialog.locator('[data-pickup-total="897"]').waitFor();
    assert.deepEqual(await dialog.locator("[name=time] option").evaluateAll(options => options.map(o => o.value)), ["", "12:30", "13:15"]);
    await dialog.locator("[name=time]").selectOption("13:15");
    await dialog.locator("[name=guestName]").fill("Тест Гост");
    await dialog.locator("[name=phone]").fill("+359\u00a000.000.0000");
    assert.ok(await dialog.locator(".pk-scroll").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await snap("cart");
    await dialog.locator("[data-pickup-submit]").evaluate(button => { button.click(); button.click(); });
    if (!mixed) {
      await dialog.locator("[role=alert]").waitFor();
      assert.ok(reads.includes(endpoint + "/orders/current"));
      canRecover = true;
      await page.goto(base);
      await launch("status").click();
    }
    await dialog.locator('[data-pickup-status=pending]').waitFor();
    assert.equal(await dialog.locator("[data-pickup-email]").count(), 0);
    await dialog.locator("[data-pickup-partial]").waitFor();
    assert.equal(posts.length, 1);
    assert.match(posts[0].requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(posts[0], { requestId: posts[0].requestId, date, time: "13:15", guestName: "Тест Гост", note: "",
      phone: "+35900.000.0000", discountPercent: 15, totalMinor: mixed ? 897 : 0, lunchRevision: "r1",
      items: mixed ? [{ key: "menu:123", quantity: 1, priceMinor: 1055 }] : [],
      lunchItems: [{ name: "Пилешко филе с ориз", quantity: 2 }] });
    const saved = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), storage);
    assert.deepEqual(Object.keys(saved).sort(), ["id", "recorded", "token"]);
    assert.equal(saved.id, id);
    await snap("pending");
    receipt = { ...receipt, status: "accepted", needsPricing: false, items: receipt.items.map(row => ({ ...row, priceMinor: row.priceMinor ?? 650 })),
      subtotalMinor: mixed ? 2355 : 1300, discountMinor: mixed ? 353 : 195, totalMinor: mixed ? 2002 : 1105 };
    await dialog.locator("[data-pickup-refresh]").click();
    await dialog.locator('[data-pickup-status=accepted]').waitFor();
    assert.equal(await dialog.locator("[data-pickup-partial]").count(), 0);
    await dialog.locator(`[data-pickup-total="${receipt.totalMinor}"]`).waitFor();
    await snap("accepted");
    assert.ok(reads.includes(endpoint + "/orders/" + id));

    // A second, fully priced order. Close the first receipt before adding dishes.
    receipt = { ...receipt, status: "completed" };
    await dialog.locator("[data-pickup-refresh]").click();
    await dialog.locator("[data-pickup-status=completed]").waitFor();
    await dialog.locator(".pk-receipt button").click();
    if (!mixed) await page.setViewportSize({ width: 820, height: 1024 });
    const slots = catalog.slots;
    catalog.emailConfirmationEnabled = true;
    catalog.lunch = { ...reviewed, reviewed: false, revision: "draft" };
    catalog.slots = ["15:00", "18:30"];
    await update();
    await tab("lunch");
    await zoom.waitFor();
    await dialog.locator("[name=lunchName]").waitFor({ state: "hidden" });
    assert.equal(await rows.count(), 0);
    catalog.lunch = reviewed;
    await update();
    const soup = dialog.locator('[data-pickup-add="lunch:1"]');
    await soup.waitFor();
    assert.equal(await soup.isEnabled(), false);
    catalog.slots = slots;
    await update();
    await soup.click();
    await tab("cart");
    await dialog.locator('[data-pickup-total="297"]').waitFor(); // 52.5 cent discount rounds up.
    // A changed price alone must invalidate the cart, even with a reused revision.
    catalog.lunch = { ...reviewed, dishes: [{ ...lunchDishes[0], priceMinor: 445 }] };
    await update();
    await dialog.locator(".pk-stale").waitFor();
    assert.equal(await dialog.locator("[data-pickup-total]").count(), 0);
    catalog.lunch = reviewed;
    await update();
    await dialog.locator('[data-pickup-total="297"]').waitFor();
    // Even unchanged prices are invalid if the menu was republished.
    catalog.lunch = { ...reviewed, revision: "r4" };
    await update();
    await dialog.locator(".pk-stale").waitFor();
    assert.equal(await dialog.locator("[data-pickup-submit]").isEnabled(), false);
    await dialog.locator(".pk-stale button").click();
    await tab("lunch");
    await snap("reviewed");
    const search = dialog.locator("[type=search]");
    await search.fill("джинджифил");
    assert.equal(await rows.count(), 1);
    await zoom.click();
    await dialog.locator(".pk-enlarged img").waitFor();
    await dialog.locator(".pk-enlarged button").click();
    await page.keyboard.press("Escape");
    await search.waitFor();
    assert.ok(await zoom.evaluate(button => button === document.activeElement));
    assert.equal(await search.inputValue(), "джинджифил");
    await search.fill("");
    assert.equal(await search.inputValue(), "");
    assert.ok(await search.evaluate(input => input === document.activeElement));
    await rows.nth(2).waitFor();
    const category = dialog.locator(".pk-search select");
    await category.selectOption("Супи");
    assert.equal(await rows.count(), 1);
    await soup.click();
    const quantity = rows.first().locator(".pk-quantity");
    await quantity.locator("button").last().click();
    assert.equal(await quantity.locator("output").innerText(), "2");
    await quantity.locator("button").first().click();
    await category.selectOption({ index: 0 });
    assert.equal(await category.inputValue(), "");
    await rows.nth(2).waitFor();
    await dialog.locator('[data-pickup-add="lunch:2"]').click();
    assert.ok(await dialog.locator(".pk-scroll").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await snap("reviewed-selected");
    if (mixed) {
      await tab("menu");
      await dialog.locator('[data-pickup-add="123"]').click();
    }
    await tab("cart");
    const total = mixed ? 1747 : 850;
    assert.equal(await dialog.locator("[data-pickup-total]").getAttribute("data-pickup-total"), String(total));
    assert.equal(await dialog.locator("[data-pickup-partial]").count(), 0);
    assert.deepEqual(await dialog.locator("[name=time] option").evaluateAll(options => options.map(o => o.value)), ["", "12:30", "13:15"]);
    const submit = dialog.locator("[data-pickup-submit]");
    const email = dialog.locator("[name=email]");
    const mailbox = "pickup+guest@example.test";
    await submit.click();
    await dialog.locator("[name=time][aria-invalid=true]").waitFor();
    await dialog.locator("[data-pickup-earliest]").click();
    assert.equal(await dialog.locator("[name=time]").inputValue(), "12:30");
    await submit.click();
    await dialog.locator("[name=guestName][aria-invalid=true]").waitFor();
    await dialog.locator("[name=guestName]").fill("Тест Гост");
    await submit.click();
    await dialog.locator("[name=phone][aria-invalid=true]").waitFor();
    await dialog.locator("[name=phone]").fill("+359000000000");
    assert.equal(await email.getAttribute("maxlength"), "254");
    assert.equal(await email.getAttribute("required"), null);
    await email.fill("not-an-email");
    await submit.click();
    await dialog.locator("[name=email][aria-invalid=true]").waitFor();
    assert.equal(posts.length, 1);
    await email.fill(mailbox);
    if (mixed) {
      // The server may reject a mailbox or lose its mail transport while the cart is open.
      for (emailError of ["INVALID_EMAIL", "ORDER_EMAIL_UNAVAILABLE"]) {
        await submit.click();
        await dialog.locator("[name=email][aria-invalid=true]").waitFor();
        if (emailError === "ORDER_EMAIL_UNAVAILABLE") {
          await dialog.locator("#pk-alert").filter({ hasText: "не можем" }).waitFor();
          await email.fill("retry@example.test");
          await dialog.locator("#pk-email-hint").filter({ hasText: "не можем" }).waitFor();
          await submit.click();
          assert.equal(rejected.length, 2);
          await email.fill(mailbox);
          catalog.emailConfirmationEnabled = true;
          await update();
          await dialog.locator("#pk-email-hint").filter({ hasText: "само след" }).waitFor();
        }
        assert.equal(await email.inputValue(), mailbox);
        assert.equal(await dialog.locator("[name=time]").inputValue(), "12:30");
        await email.fill("");
        await email.fill(mailbox);
      }
      emailError = null;
      assert.equal(posts.length, 1);
    }
    assert.ok(await dialog.locator(".pk-scroll").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await snap("reviewed-cart");
    // Opening the cart from the footer must never submit a filled-in draft.
    await tab("menu");
    await dialog.locator(".pk-footer button").click();
    await submit.waitFor();
    assert.equal(await email.inputValue(), mailbox);
    assert.equal(posts.length, 1);
    await dialog.locator("[data-pickup-submit]").evaluate(button => { button.click(); button.click(); });
    await dialog.locator("[data-pickup-status=pending]").waitFor();
    assert.equal(posts.length, 2);
    assert.notEqual(posts[1].requestId, posts[0].requestId);
    assert.deepEqual(posts[1], { requestId: posts[1].requestId, date, time: "12:30", guestName: "Тест Гост", note: "",
      phone: "+359000000000", email: mailbox, language: lang,
      discountPercent: 15, totalMinor: total, lunchRevision: "r4", lunchItems: [],
      items: [{ key: "lunch:1", quantity: 1, priceMinor: 350 }, { key: "lunch:2", quantity: 1, priceMinor: 650 },
        ...(mixed ? [{ key: "menu:123", quantity: 1, priceMinor: 1055 }] : [])] });
    const emailInfo = dialog.locator("[data-pickup-email]");
    const pending = await emailInfo.innerText();
    assert.match(pending, lang === "en" ? /only after/ : /само след/);
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    for (const value of [mailbox, "Тест Гост", "+359000000000"]) assert.ok(!stored.includes(value));
    receipt = { ...receipt, status: "accepted" };
    await dialog.locator("[data-pickup-refresh]").click();
    await dialog.locator("[data-pickup-status=accepted]").waitFor();
    assert.equal(await dialog.locator("[data-pickup-total]").getAttribute("data-pickup-total"), String(total));
    assert.equal(await dialog.locator("[data-pickup-partial]").count(), 0);
    assert.notEqual(await emailInfo.innerText(), pending);
    assert.equal(await dialog.locator(".pk-steps [aria-current=step]").innerText(), lang === "en" ? "Accepted" : "Приета");
    await snap("confirmed");
    for (const status of ["ready", "completed"]) {
      receipt = { ...receipt, status };
      await dialog.locator("[data-pickup-refresh]").click();
      await dialog.locator(`[data-pickup-status=${status}]`).waitFor();
    }
    assert.equal(posts.length, 2);
    assert.ok(reads.includes(endpoint + "/orders/" + secondId));
    if (casa) {
      catalog.slots=["13:45"];
      await page.goto(base+"/#group/new");
      await page.reload();
      await dialog.locator('[name=name]').fill("Test host");
      await dialog.locator('form.pg-card button').click();
      await dialog.locator(".pg-actions button").nth(1).click();
      assert.equal(await dialog.locator('[aria-label=URL]').inputValue(),base+"/#group/"+id);
      await dialog.locator('article .pk-primary').click();
      await dialog.locator('[data-pickup-add="123"]').click();
      await dialog.locator('.pk-footer .pk-primary').click();
      await dialog.locator('article .pk-primary').waitFor();
      assert.match(await dialog.locator("article").innerText(),/Капрезе/);
      assert.equal(posts.length,2);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(site + " pickup browser OK");
} finally {
  await browser.close();
}
