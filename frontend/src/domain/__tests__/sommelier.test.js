import test from "node:test";
import assert from "node:assert/strict";
import { budgetInCents, pairedWines, readSelection, validWineVolume } from "../sommelier.js";

const wine = { menuItemId: 7, name: "Test", volume: "150 ml", priceMinor: 975, currency: "EUR" };
const dish = { menuItemId: 3, name: "Test dish" };
const { wines } = readSelection({ wines: [wine], dishes: [dish] });
const row = { ...wine, why: "Test reason", estimated: false, serving: "glass" };
const check = (rows, filters = {}) => pairedWines({ status: "ok", recommendations: rows }, wines, filters);

test("public sommelier requires separate real restaurant choices and cent prices", () => {
  for (const bad of [null, [], { dishes: [], wines: [wine] }, { dishes: [dish], wines: [] },
    { dishes: [wine], wines: [wine] }, { dishes: [dish], wines: [{ ...wine, currency: "USD" }] },
    { dishes: [dish], wines: [{ ...wine, priceMinor: 0 }] },
    { dishes: [dish], wines: [{ ...wine, volume: " " }] }]) assert.equal(readSelection(bad), null);
  assert.deepEqual(check([row, row]), [row]);
  for (const changes of [{ volume: "750 ml" }, { menuItemId: 88 }, { name: "Changed label" },
    { why: "" }, { priceMinor: 950 }, { currency: "USD" }, { estimated: true }]) {
    assert.deepEqual(check([{ ...row, ...changes }]), []);
  }
  assert.deepEqual(check([row], { maxPriceMinor: 974 }), []);
  assert.deepEqual(check([row], { maxPriceMinor: 975, serving: "glass" }), [row]);
  assert.deepEqual(check([row], { serving: "bottle" }), []);
});
test("consultation never turns generic menu options into pairings", () => {
  const suggested = { ...row, estimated: true };
  const response = { status: "consultation", menuOptions: [row], recommendations: [row] };
  assert.deepEqual(pairedWines(response, wines, {}), []);
  assert.deepEqual(pairedWines({ ...response, suggestedPairings: [row, suggested] }, wines, {}), [suggested]);
});
test("parse localized euro ceilings without rounding up", () => {
  assert.equal(budgetInCents(" "), null);
  for (const [value, expected] of [["9,75", 975], ["9.75", 975], [" 9,7 ", 970], ["0,01", 1], ["100000", 10000000]])
    assert.equal(budgetInCents(value), expected);
  for (const bad of ["0", "-1", "1.999", "11e2", "1.", "99,", "100000.01", "foo"]) assert.ok(Number.isNaN(budgetInCents(bad)));
});

test("a price must refer to one positive serving with units", () => {
  for (const size of ["150 ml", "0,75 л", "12.5 CL", "750мл."]) assert.ok(validWineVolume(size));
  for (const size of ["", null, "250 g", "150 / 750 ml", "150ml/750ml", "-1l", "0 ml", "0.0 l", "150"])
    assert.equal(validWineVolume(size), false);
});
