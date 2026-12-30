// node tests/casa-motion.browser.mjs <built Casa directory>
import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright";
import { CASA_BRANDING } from "../src/config/tenantBranding.js";

import { defaultGardenTables, defaultIndoorTables, defaultOpenTerraceTables } from "../src/domain/reservations/tableConfig.js";

const root = path.resolve(process.argv[2] || "dist");
const origin = "http://127.0.0.1:39147";
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });

try {
  for (const [width, reducedMotion] of [[375, "reduce"], [1440, "no-preference"]]) {
    const page = await browser.newPage({
      viewport: { width, height: 812 }, isMobile: width < 600, hasTouch: width < 600,
      reducedMotion, serviceWorkers: "block",
    });
    page.setDefaultTimeout(7500);
    const errors = [];
    const plan = {
      zones: ["indoor", "garden", "openTerrace"].map(id => ({id, isActive:true})),
      tables: [defaultIndoorTables, defaultGardenTables, defaultOpenTerraceTables].flatMap((tables,i) =>
        tables.map(table => ({...table,area:["indoor","garden","openTerrace"][i]}))),
    };
    page.on("pageerror", error => errors.push(error.message));

    // Nothing goes over the network, including the test page and the API.
    await page.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const file = path.resolve(root, url.pathname === "/" ? "index.html" : "." + url.pathname);
      if (["GET", "OPTIONS"].includes(request.method()) && url.pathname.startsWith("/api/")) {
        const json = url.pathname.endsWith("/floor-plan") ? plan : url.pathname.endsWith("/branding") ? { ...CASA_BRANDING, afternoonOfferEnabled: true }
          : url.pathname.endsWith("closure") ? { isActive: false } : [];
        return route.fulfill({ json, headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "*" } });
      }
      if (request.method() === "GET" && url.origin === origin && file.startsWith(root + path.sep)) {
        return route.fulfill({ path: file });
      }
      errors.push(request.method() + " " + url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    await page.locator("aside").getByText("Отказвам", { exact: true }).click();
    const reduced = reducedMotion === "reduce";
    assert.equal(await page.locator(".site-hero > img").first().getAttribute("fetchpriority"), "high");
    assert.equal(await page.locator(".casa-sprig path").first().evaluate(el => getComputedStyle(el).animationName),
      reduced ? "none" : "casa-ink");
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior),
      reduced ? "auto" : "smooth");

    const delivery = page.locator(".site-hero .luxury-button");
    await delivery.press("Enter");
    await page.getByRole("dialog").waitFor();
    for (const section of [page.locator("#delivery"), page.getByRole("dialog")]) {
      const providers = section.locator("a.delivery-card");
      assert.deepEqual(await providers.evaluateAll(links => links.map(a => a.href)), [
        "https://wolt.com/bg/bgr/plovdiv/restaurant/casa-di-fratelli",
        "https://glovoapp.com/en/bg/plovdiv/stores/jorjio-grill-pizza-pdv",
      ]);
      assert.equal(await section.getByRole("link", { name: /^Wolt/ }).count(), 1);
    }
    assert.equal(await page.getByRole("dialog").locator('a[href^="tel:"]').getAttribute("href"), "tel:" + CASA_BRANDING.phone);
    assert.ok(await page.getByRole("dialog").evaluate(el => el.contains(document.activeElement)));
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.ok(await delivery.evaluate(el => el === document.activeElement));

    await page.locator("#gallery").evaluate(el => el.scrollIntoView({ behavior: "instant" }));
    assert.ok(await page.evaluate(() =>
      document.querySelector("#gallery h2").getBoundingClientRect().top >= document.querySelector("header").getBoundingClientRect().bottom
    ));
    await page.locator("#reservation button").press("Enter");
    await page.locator(".casa-visit-details").waitFor();
    await page.waitForFunction(() => window.scrollY === 0);
    await page.getByRole("button", { name: "Утре" }).click();
    await page.keyboard.press("Escape");
    const selects = page.locator(".casa-visit-details select");
    await selects.first().selectOption({ index: 1 });
    await page.keyboard.press("Escape");
    await selects.last().selectOption("2");

    const tables = page.locator(".reservation-map-surface button");
    await page.locator(".indoor-map .cr-floor").waitFor();
    assert.match(await page.locator(".cr-floor").getAttribute("alt"), /Аквариум/);
    assert.ok(await page.locator(".cr-table.unavailable").count() > 0);
    await selects.last().selectOption("4");
    const sixSeat = page.locator('.indoor-map button[aria-label^="5, 6 "]');
    await sixSeat.press("Space");
    await selects.last().selectOption("3");
    assert.equal(await sixSeat.count(), 0);
    assert.equal(await page.locator('.cr-table[aria-pressed=true]').count(), 0);
    assert.ok(await page.locator('.indoor-map button[aria-label^="1, 4 "]').count());
    await selects.last().selectOption("2");
    const availableCount = await tables.count();
    await tables.nth(1).press("Space");
    assert.equal(await tables.count(), availableCount);
    await tables.first().press("Space");
    assert.equal(await tables.nth(1).getAttribute("aria-pressed"), "false");
    const selected = page.locator(".reservation-map-surface [aria-pressed=true]");
    await selected.locator(".casa-table-check").waitFor();
    assert.ok(await selected.evaluate(el => el === document.activeElement));
    await page.keyboard.press("Space");
    await selected.waitFor({ state: "detached" });
    await page.keyboard.press("Enter");
    await selected.waitFor();
    const openForm = page.getByRole("button", { name: /^Резервирай( избраната маса)?$/ });
    await openForm.press("Enter");
    await page.locator(".booking-modal-card").waitFor();
    assert.ok(await page.getByRole("dialog").evaluate(el => el.contains(document.activeElement)));
    assert.equal(await page.locator(".booking-modal-card").evaluate(el => getComputedStyle(el).animationName),
      reduced ? "none" : "casa-settle");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.keyboard.press("Escape");
    await page.locator(".booking-modal-card").waitFor({ state: "detached" });
    assert.ok(await openForm.evaluate(el => el === document.activeElement));
    // Simulate an admin save while this reservation view remains open.
    const refresh = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const original = plan.tables.find(t => t.id === "1");
    Object.assign(original, { seats: 6, x: 45, y: 33 });
    plan.tables.push({id:"T99", area:"indoor", seats:2, x:35, y:60});
    await refresh();
    const added = page.locator('button[aria-label^="T99,"]');
    await added.waitFor();
    assert.equal(await selected.count(), 0);
    const changed = page.locator('.cr-table[style*="left: 45%"]');
    assert.equal(await changed.locator('i').count(), 6);
    assert.equal(await changed.locator('b').textContent(), "6");
    assert.equal(await changed.evaluate(el => el.style.top), "33%");
    await added.press("Space");
    await selected.waitFor();
    plan.tables.at(-1).isActive = false;
    await refresh();
    await added.waitFor({state:"detached"});
    assert.equal(await selected.count(), 0);
    assert.deepEqual(errors, []);
    console.log("Casa motion and keyboard", width, reducedMotion, "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
