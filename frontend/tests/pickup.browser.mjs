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
const date = "2026-12-18";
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
    const errors = [], posts = [], reads = [];
    const photo = await page.evaluate(lunchPhoto);
    const lunch = { date, photo, revision: "r1", published: true };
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
        if (url.pathname === endpoint + "/orders" && req.method() === "POST") {
          const body = req.postDataJSON();
          posts.push(body);
          receipt = { id, number: "0042", date, time: body.time, status: "pending", discountPercent: 15, needsPricing: true,
            hasLunch: true, subtotalMinor: mixed ? 1055 : 0, discountMinor: mixed ? 158 : 0, totalMinor: mixed ? 897 : 0,
            items: [...body.items.map(row => ({ ...row, name: dishes[0].name })),
              { key: "lunch:0", name: body.lunchItems[0].name, quantity: 2, priceMinor: null }] };
          if (!mixed) return route.abort(); // Server succeeded, but client never saw its response.
          return reply(receipt);
        }
        if (req.method() === "GET" && [endpoint + "/orders/current", endpoint + "/orders/" + id].includes(url.pathname)) {
          if (!posts[0] || headers["x-pickup-token"] !== posts[0].requestId || url.search) errors.push("token");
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
    const update = () => page.evaluate(() => window.dispatchEvent(new Event("online")));
    const snap = async name => {
      if (!process.env.SEATMAP_SCREENSHOTS) return;
      await page.screenshot({ path: path.join(process.env.SEATMAP_SCREENSHOTS, [site, "pickup", name, width].join("-") + ".png"),
        animations: "disabled" });
    };
    async function delivery(enabled) {
      if (!casa) return;
      await page.locator(".site-hero button").first().click();
      const popup = page.locator("dialog.casa-dialog[open]");
      for (const prefix of ["https://glovoapp.com/", "https://wolt.com/", "tel:+359888218318"]) {
        await popup.locator(`a[href^="${prefix}"]`).waitFor();
      }
      assert.match(await popup.locator('a[href^="tel:"]').innerText(), enabled ? /15%/ : /10%/);
      assert.equal(await launch("menu", "hero").count(), Number(enabled));
      await page.keyboard.press("Escape");
      await popup.waitFor({ state: "hidden" });
    }
    const loaded = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
    await page.goto(base);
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
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(site + " pickup browser OK");
} finally {
  await browser.close();
}
