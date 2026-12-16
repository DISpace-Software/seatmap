// Exercise shipped code with intercepted GETs only. All menu entries here are test data.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { CASA_BRANDING } from "../src/config/tenantBranding.js";

const [site, dir] = process.argv.slice(2);
assert.ok(["casa", "cofein"].includes(site) && dir);
const root = path.resolve(dir);
const casa = site === "casa";
const tenant = casa ? "casa-di-fratelli" : "cofein";
const base = "http://127.0.0.1:39147";
const endpoint = "/api/v1/restaurants/" + tenant + "/sommelier";
const fixture = async (name, lang, fallback) => process.env.SOMMELIER_FIXTURES
  ? JSON.parse(await readFile(path.join(process.env.SOMMELIER_FIXTURES, "sample-" + name + "-" + lang + ".json"), "utf8"))
  : fallback;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  for (const width of [375, 1280]) {
    const lang = casa ? width === 375 ? "ru" : "en" : "bg";
    const page = await browser.newPage({ viewport: { width, height: 812 }, hasTouch: width < 600,
      isMobile: width < 600, reducedMotion: width < 600 ? "reduce" : "no-preference", serviceWorkers: "block" });
    page.setDefaultTimeout(5000);
    const errors = [], queries = [];
    let empty = false, fail = false, delay = false, changed = false, menuReads = 0;
    const selection = await fixture("menu", lang, {
      wines: [{ menuItemId: 2, name: "Test wine", volume: "150 ml", priceMinor: 800, currency: "EUR" }],
      dishes: [{ menuItemId: 1, name: "Test seabass", weight: "280 g", description: "Butter sauce" },
        { menuItemId: 3, name: "Test pizza", description: "Basil", weight: "420 g" }],
    });
    const row = { ...selection.wines[0], serving: "glass", style: "white", why: "Test explanation", taste: "Dry", ask: "Test request" };
    const exact = await fixture("dish-1", lang, { status: "ok", recommendations: [row] });
    const estimated = await fixture("dish-3", lang, { status: "consultation",
      menuOptions: [{ name: "Generic wine" }], suggestedPairings: [{ ...row, estimated: true, why: "Tomatoes" }] });
    const menu = selection.dishes.map(d => ({ id: d.menuItemId, nameBg: d.name, price: 12, descriptionBg: d.description,
      category: "main", department: "Kitchen", weight: d.weight, isActive: true }));
    await page.addInitScript(language => {
      localStorage.setItem("restaurant-lang", language);
      if (language === "en") localStorage.setItem("restaurant-theme", "light");
      document.cookie = "casa_cookie_consent=rejected; path=/";
    }, lang);
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      const file = path.resolve(root, ["/", "/menu"].includes(url.pathname) ? "index.html" : "." + url.pathname);
      if (req.method() === "GET" && url.origin === base && file.startsWith(root + path.sep)) return route.fulfill({ path: file });
      if (!url.pathname.startsWith("/api/") || !["GET", "OPTIONS"].includes(req.method())) {
        errors.push(req.method() + " " + url.pathname);
        return route.abort();
      }
      const reply = json => route.fulfill({ json, headers: { "Access-Control-Allow-Origin": base, "Access-Control-Allow-Headers": "*" } });
      if (url.pathname.includes("sommelier")) {
        if (url.searchParams.get("language") !== lang || req.headers().referer || req.headers()["x-admin-token"]) errors.push(req.url());
        if (url.pathname === endpoint + "/menu") {
          menuReads++;
          return reply(empty ? { wines: [], dishes: [] } : changed ? {
            ...selection, wines: [{ ...selection.wines[0], priceMinor: 910 }]
          } : selection);
        }
        if (url.pathname !== endpoint) errors.push(url.pathname);
        queries.push(url.searchParams);
        if (fail) return route.abort();
        if (changed) return reply({ status: "ok", recommendations: [{ ...row, priceMinor: 910 }] });
        if (delay) {
          delay = false;
          await new Promise(resolve => setTimeout(resolve, 600));
          return reply({ status: "no_match" });
        }
        return reply(url.searchParams.get("dishId") === "1" ? exact : estimated);
      }
      return reply(url.pathname.endsWith("/branding") ? casa ? CASA_BRANDING : { name: "Cofein" }
        : url.pathname.endsWith("closure") ? { isActive: false } : url.pathname.endsWith("/menu") ? menu : []);
    });
    async function openMenu() {
      await page.goto(base + (casa ? "/menu" : ""));
      if (!casa) await page.locator(".hero-actions .text-link").click();
      await page.locator(casa ? ".dish-card" : "#cofein-menu-search").first().waitFor();
    }
    const snap = async name => {
      if (!process.env.SEATMAP_SCREENSHOTS) return;
      await page.screenshot({ path: path.join(process.env.SEATMAP_SCREENSHOTS, [site, name, width].join("-") + ".png"),
        animations: "disabled" });
    };
    await openMenu();
    const launch = page.locator(".sm-launch");
    const dialog = page.locator(".sm-dialog");
    const wine = dialog.locator(".sm-wine").first();
    await launch.click();
    await dialog.locator("#sm-search").fill(selection.dishes[1].description.split(",")[0]);
    assert.equal(await dialog.locator(".sm-list button").count(), 1);
    await snap("picker");
    await dialog.locator(".sm-list button").click();
    await wine.waitFor();
    assert.ok((await wine.innerText()).includes(estimated.suggestedPairings[0].why));
    assert.ok(!(await dialog.innerText()).includes("Generic wine"));
    await snap("ingredients");
    await dialog.locator(".sm-dish button").click();
    await dialog.locator(".sm-list button").first().click();
    await wine.waitFor();
    assert.ok((await wine.innerText()).includes(exact.recommendations[0].why));
    assert.match(await wine.innerText(), /8[.,]00\s*€/);
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement) && el.scrollWidth <= el.clientWidth));
    assert.equal(await dialog.locator(".sm-pour .sm-liquid").first().evaluate(el => getComputedStyle(el).animationName),
      width < 600 ? "none" : "sm-fill");
    await snap("pairing");
    await wine.locator("summary").click();
    assert.ok((await wine.innerText()).includes(exact.recommendations[0].ask));
    await snap("waiter");
    const amount = dialog.locator(".sm-controls input");
    await amount.fill("0,001");
    await dialog.getByRole("alert").waitFor();
    assert.equal(await dialog.locator(".sm-wine").count(), 0);
    await amount.fill("7,99");
    await dialog.locator(".sm-status button").waitFor();
    assert.equal(queries.at(-1).get("maxPriceMinor"), "799");
    await dialog.locator(".sm-status button").click();
    await wine.waitFor();
    delay = true;
    const prefs = dialog.locator(".sm-pills").first().locator("button");
    const pending = page.waitForRequest(r => r.url().includes("preference=soft"));
    await prefs.nth(1).click();
    await pending;
    await prefs.first().click();
    await dialog.locator(".sm-pills").last().locator("button").first().click();
    await wine.waitFor();
    await page.waitForTimeout(650);
    assert.equal(queries.at(-1).get("preference"), "fresh");
    assert.equal(queries.at(-1).get("serving"), "glass");
    assert.ok(await wine.isVisible());
    fail = true;
    await prefs.first().click();
    await dialog.getByRole("alert").waitFor();
    fail = false;
    await dialog.locator(".sm-status button").click();
    await wine.waitFor();
    changed = true;
    await prefs.nth(1).click();
    await dialog.locator(".sm-status button").waitFor();
    assert.equal(await dialog.locator(".sm-wine").count(), 0);
    await dialog.locator(".sm-status button").click();
    await wine.waitFor();
    assert.match(await wine.innerText(), /9[.,]10\s*€/);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    if (casa) {
      await page.locator(".sm-pair").first().click();
      await wine.waitFor();
      assert.equal(queries.at(-1).get("dishId"), "1");
      await dialog.locator(".sm-head button").click();
    } else assert.ok(await page.locator(".menu-modal").isVisible());
    empty = true;
    await openMenu();
    await page.waitForLoadState("networkidle");
    assert.ok(menuReads >= 3);
    assert.equal(await page.locator(".sm-launch, .sm-pair").count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Sommelier OK", site, width, lang);
  }
} finally { await browser.close(); }
