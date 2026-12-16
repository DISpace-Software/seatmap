# Restaurant sommelier

The guest chooses a dish and gets up to three pairings with a price, portion, taste, explanation and a sentence to show a waiter. The API selects only wines that the current restaurant has linked to a verified profile and marked available. No generative model, external catalogue lookup or paid service runs during a guest request.

## First wine and first dish

1. Open **Menu → Online sommelier → Add wine** in the shared admin. Enter the actual menu label, a price in EUR and a single serving size. Use a separate menu item for each glass and bottle. The shortcut preselects the bar and the tenant’s wine category and starts with publication and subscriber notifications off.
2. In **Catalogue**, look up the exact wine and vintage. Only the Developer role can create or change a shared profile. The source should identify a producer sheet or a documented tasting. Capture style, body, acidity, sweetness, tannin and alcohol. Do not copy traits from a different vintage or infer them from a grape alone.
3. In **Wines**, link the restaurant item to that catalogue entry. Check the serving, label, volume and price, then verify the link and mark the wine available. Activate the item in the menu once ready. Split combined colour options before linking. Turn off availability when the last bottle runs out.
4. In **Dishes**, rate intensity, acidity, sweetness, fat, heat and umami with the chef, including the sauce and preparation. Mark the profile verified and open **Guest view**. Check the relationship between the explanation, the portion and the price. Update profiles when a recipe changes.
5. Check the public menu and the app in the restaurant’s languages. Use a ceiling below the lowest price as a negative check. A missing wine should never be replaced with a wine from another restaurant.

### Situation on 16 December 2026

A local replay of the public Casa menu covered 79 active dishes and found no wines. The Cofein replay covered 106 active dishes and found two generic wine options, a glass of wine and a dessert wine. Neither is a confirmed individual wine. The two sangrias in that category are excluded. Both restaurants therefore have an empty pairing menu until staff enter and verify actual inventory. No live menu, catalogue entry or availability was changed by these checks.

## Public API and presentation

Both anonymous reads use the existing tenant route and send `Cache-Control: no-store`. The restaurant database determines menu IDs, translated labels, prices, activation and availability. Tenant resolution rejects conflicting selectors. The client never supplies a price for a pairing.

- `GET /api/v1/restaurants/{restaurantId}/sommelier/menu?language=ru` returns `wines` and `dishes` without images. Each wine carries a menu item ID, name, volume, integer price in cents and currency. Dishes have their restaurant IDs, names, descriptions and weights. With no verified wines both arrays are empty. The Casa and Cofein sites show the entry point only with usable choices. Cofein’s static menu slugs never enter pairing requests. Flutter handles an empty menu before dish selection and supports an older server without the compact route.
- `GET /api/v1/restaurants/{restaurantId}/sommelier?dishId=1&language=ru` selects a dish. Optional controls are `maxPriceMinor` in cents, `serving` (glass or bottle), `style` (white, red, rose, sparkling, dessert) and `preference` (fresh, soft, bold). Omitting a preference keeps the standard ranking. Language defaults to Bulgarian and also supports English and Russian. Arbitrary IDs from another menu have no authority over local records.
- `status=ok` carries verified dish and wine pairs in `recommendations`. Each includes `why`, `taste` and `ask` in the requested language, plus legacy reason codes. Only verified pairs are eligible for the Flutter preorder action. It additionally requires an enabled preorder and a matching current menu item. The existing preorder service checks the menu and local availability at save time.
- `status=consultation` may include `suggestedPairings` marked `estimated=true` when the dish has no verified profile. Only the food assessment is estimated. A recognizable ingredient or preparation, an enabled rule and compatible verified wine traits are required. No preorder action is offered. Generic `menuOptions` remain separate for older clients and never become advice.
- `no_wines`, `no_match` and `not_configured` do not authorize any recommendation. A missing dish returns 404. The public interfaces check the local menu ID, name, currency, volume and price before showing a pairing. Changed prices can be refreshed. Ingredient estimates are deliberately conservative and can miss dishes with multiple choices, exclusions or ambiguous names.

## How matching works

The platform database holds reusable `SommelierWines` and the enabled `SommelierRules`. The local `SommelierProfiles` table associates each menu ID with one wine or dish profile. Restaurant administrators, owners and developers manage local profiles. Only verified links to active, available, priced bar items with a single positive volume are eligible for advice. A staff-maintained availability flag does not reserve stock.

Hard conflicts exclude incompatible pairings before scoring. The five rule dimensions are balance, freshness, sweetness, spice and umami. Preference reorders eligible wines. The API breaks ties by price then local ID and returns up to three distinct wines. A dish profile takes precedence over ingredient recognition. The rules do not parse staff notes.

The scoring dimensions draw on [WSET’s food and wine pairing principles](https://www.wsetglobal.com/news-insights/insight-opinion/four-rules-to-masterful-food-and-wine-pairing/) and [its explanation of heat in food](https://www.wsetglobal.com/news-insights/insight-opinion/how-to-pair-drinks-with-spice/). The weights and thresholds are application heuristics. Validate them with the restaurant’s own tasting panel.

## Local verification and release

- `dotnet run --project backend/SeatMap.SommelierChecks` runs SQLite and loopback HTTP checks. Append `-- --print-samples` for synthetic examples. Append `-- --public-menus DIRECTORY` to replay the December baseline with the two public menu JSON arrays named `casa-di-fratelli.json` and `cofein.json`. The snapshot check intentionally expects that historical dataset.
- Run `npm --prefix frontend test` and `npm --prefix frontend run test:cofein`. Against the corresponding packaged output run `node frontend/tests/sommelier.browser.mjs casa DIRECTORY`, the same command with `cofein`, and `node frontend/tests/sommelier-admin.browser.mjs DIRECTORY` for admin. Browser checks intercept requests. Test data is separate from application bundles.
- In `mobile`, run `flutter analyze` and `flutter test`. Optional screenshots use `flutter test --dart-define=SOMMELIER_VISUALS=DIRECTORY test/sommelier_visual_test.dart` with the printed controller samples saved as separate JSON files, one per printed key.
- This change reuses the existing tables. Deploy the backend before the shared admin, public web packages and mobile client. Check the anonymous menu and a known dish in each tenant before enabling any new inventory. Keep pre-existing profiles and the shared catalogue intact on rollback.

## Original database prerequisites

1. Apply restaurant migration 20261124175322_SommelierProfiles to every restaurant DB with the migration owner. Grant the actual runtime role SELECT/INSERT/UPDATE/DELETE on only SommelierProfiles. Verify access with that role. Existing menu/profile/order records are not rewritten.
2. Deploy backend, then apply platform migration 20261124175331_SommelierCatalogue using the separate `--MigratePlatform=true` job before publishing mobile/admin access to the feature. Keep restaurant startup migration settings unchanged.

For PostgreSQL migration scripts use AppDbContextFactory's `--postgres` design-time argument. It uses a dummy local connection for script generation, never production credentials. The normal SQLite design-time path is preserved. Do not scaffold unrelated legacy schema drift into feature migrations.

## Release evidence — 24 November 2026

- Restaurant migrations applied to Casa and Cofein using the database owner. Cofein runtime CRUD/read access verified as `cofein_app`.
- Platform job `job-dc2t3irrjlhs73dmr360` succeeded and seeded five shared rules; restaurant startup migration policy was not changed.
- Shared administration deployment `dpl_7KhuRZEME5kVon3sobm91mJkHeuc` promoted to the existing `seatmap-admin-eight.vercel.app` alias. Staged and public HTML matched the reviewed standalone package.
- Live API reads: Casa `no_wines`, Cofein `consultation` with four menu options, conflicting tenant selectors rejected, configuration endpoint requires authentication, invalid budget rejected.
- Backend: 17 sommelier checks plus existing guest/account checks passed. Mobile: 77 passed, 8 optional visuals skipped; separate sommelier image capture inspected. Flutter analysis and admin component ESLint clean; admin production build passed.
- iPhone 14 Plus: version 1.1.0 (8) installed. Automatic launch denied because the device was locked; manual launch remains to be observed.
