import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveList } from '../../admin/api/liveList.js';

function setup(...responses) {
  const hints = [], rows = [], signals = [];
  let time = 0, loggedOut = false;
  const list = createLiveList({
    role: 'Waiter',
    now: () => time,
    onRoleChange: () => { loggedOut = true; },
    onRows: value => rows.push(value),
    read: async ({ headers, signal, cache }) => {
      assert.equal(cache, 'no-store');
      hints.push(headers['X-SeatMap-Live-Revision']);
      signals.push(signal);
      return responses.shift();
    },
  });
  return { ...list, hints, rows, signals,
    poll: () => list.load({ poll: true }),
    advance: ms => { time += ms; },
    loggedOut: () => loggedOut,
  };
}

const initial = { role: 'Waiter', revision: 'r1', items: [{ id: 1 }] };
const same = { role: 'Waiter', revision: 'r1', unchanged: true };
const changed = { role: 'Waiter', revision: 'r2', items: [] };

test('poll skips unchanged state and re-reads on deadline even when the revision never changes', async () => {
  const list = setup(initial, same, same, changed);
  await list.load();
  list.advance(5000);
  await list.poll();
  list.advance(24999);
  await list.poll();
  list.advance(1);
  await list.poll();
  assert.deepEqual(list.hints, ['snapshot', 'r1', 'r1', 'snapshot']);
  assert.deepEqual(list.rows, [initial.items, []]);
});

test('manual refresh always reads, legacy replicas and missing statistics fall back to full reads', async () => {
  const list = setup(initial, [2], { ...initial, revision: null }, changed);
  await list.load();
  await list.load();
  await list.poll();
  await list.poll();
  assert.deepEqual(list.hints, Array(4).fill('snapshot'));
  assert.deepEqual(list.rows, [initial.items, [2], initial.items, []]);
});

test('a late poll cannot undo a deletion or cancel a manual read', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const list = setup(initial, promise, changed);
  await list.load();
  const pending = list.poll();
  await list.poll();
  const manual = list.load();
  await list.poll();
  await manual;
  resolve(initial);
  await pending;
  assert.equal(list.signals[1].aborted, true);
  assert.deepEqual(list.hints, ['snapshot', 'r1', 'snapshot']);
  assert.deepEqual(list.rows, [initial.items, []]);
});

test('a malformed response leaves the last list intact and forces a complete retry', async () => {
  const list = setup(initial, null, initial, { ...same, revision: 'wrong' }, changed);
  await list.load();
  await assert.rejects(list.poll(), /Invalid list response/);
  await list.poll();
  await assert.rejects(list.poll(), /Invalid list revision/);
  await list.poll();
  assert.deepEqual(list.hints, ['snapshot', 'r1', 'snapshot', 'r1', 'snapshot']);
  assert.deepEqual(list.rows, [initial.items, initial.items, []]);
});

test('role changes end the old session, disposal prevents late state updates', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const list = setup(initial, { ...same, role: 'Bar' }, promise);
  await list.load();
  await list.poll();
  assert.equal(list.loggedOut(), true);
  const old = list.load();
  list.reset();
  resolve(changed);
  await old;
  assert.deepEqual(list.rows, [initial.items]);
});
