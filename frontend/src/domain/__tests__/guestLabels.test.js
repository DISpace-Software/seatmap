import test from "node:test";
import assert from "node:assert/strict";
import { placeGuestLabels } from "../adminMap/guestLabels.js";

const table = { id: "24a", x: 10, y: 8, width: 52, height: 48 };
const guest = {
  id: 1, anchors: [table], priority: false,
  sizes: [{ width: 110, height: 48, variant: "full" }, { width: 70, height: 40, variant: "small" }],
  bounds: { x: 0, y: 0, width: 200, height: 64 },
};

test("a name shrinks before it could cover a wall, a counter or a neighbouring table", () => {
  const wall = { x: 146, y: 0, width: 16, height: 64 };
  const rect = placeGuestLabels([guest], [table, wall]).get(1);
  assert.equal(rect.variant, "small");
  assert.equal(rect.side, "right");
  assert.equal(rect.x, 70);
  assert.ok(rect.x + rect.width < wall.x);
  assert.equal(rect.y + rect.tip, table.y + table.height / 2);
});

test("in a crowded hall a label can use a second joined table or wait for zoom", () => {
  const edge = { ...table, id: "24", x: 210 };
  const group = { ...guest, anchors: [edge, table] };
  assert.equal(placeGuestLabels([group], [edge, table]).get(1).tableId, "24a");
  const noSpace = { ...guest, bounds: { ...guest.bounds, width: 90 } };
  assert.equal(placeGuestLabels([noSpace], [table]).size, 0);
});

test("a new order wins the only readable slot independent of network order", () => {
  const alert = { ...guest, id: 2, priority: true };
  for (const feed of [[guest, alert], [alert, guest]]) {
    assert.deepEqual([...placeGuestLabels(feed, [table]).keys()], [2]);
  }
});

test("a label can slide along the edge without losing its pointer", () => {
  const anchor = { ...table, x: 60, y: 60 };
  const row = { ...guest, anchors: [anchor], bounds: { x: 0, y: 0, width: 200, height: 116 } };
  const sign = { x: 15, y: 0, width: 40, height: 45 };
  const label = placeGuestLabels([row], [anchor, sign]).get(1);
  assert.equal(label.variant, "full");
  assert.equal(label.side, "above");
  assert.equal(label.x + label.tip, 86);
  assert.ok(label.x > sign.x + sign.width);
});
