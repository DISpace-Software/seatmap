import test from 'node:test';
import assert from 'node:assert/strict';
import { replenishment } from '../replenishment.js';

test('Replenishment separates missing costs, accounts for negative stock and excludes inactive items', () => {
  const plan = replenishment([
    { currentQuantity: 0.1, minimumQuantity: 0.3, unitCost: 2.55 },
    { CurrentQuantity: -1, MinimumQuantity: 3, UnitCost: 0 },
    { currentQuantity: 0, minimumQuantity: 1, isActive: false },
    { currentQuantity: 1, minimumQuantity: 1 },
  ]);
  assert.deepEqual(plan.lines.map(line=>line.quantity),[4,0.2]);
  assert.equal(plan.unpriced,1);
  assert.equal(plan.subtotal,51);
});
