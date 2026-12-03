import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoMemberships, resolveDemoMembership } from '../data/demoMemberships.js';
import { seed } from '../data/seed.js';
import { execute } from '../application/execute.js';

test('unknown or client-supplied membership payload cannot restore a demo session', () => {
  for (const value of [null, undefined, '', '__proto__', 'owner', '{"tenant":"casa","role":"owner"}', { id:'casa-owner' }]) {
    assert.equal(resolveDemoMembership(value), null);
  }
});
test('each fixed demo identity resolves to a real fixture person within its restaurant', () => {
  for (const member of demoMemberships) {
    const state = seed(member.tenant);
    assert.equal(state.people.find((p) => p.id === member.personId)?.name, member.name);
    assert.ok(Object.isFrozen(member));
  }
});
test('employee demo membership cannot execute manager purchase approval', () => {
  const member = resolveDemoMembership('casa-staff');
  const state = seed(member.tenant);
  const actor = { name: state.people.find(p => p.id === member.personId).name, role:member.role, personId:member.personId, isOwner:false };
  const before = structuredClone(state);
  assert.throws(() => execute(state, {type:'order.approve',payload:{id:'o1'}}, actor));
  assert.deepEqual(state, before);
});
