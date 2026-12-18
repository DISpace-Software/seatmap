import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patchCustomerDraft, rebaseCustomerDraft } from '../customers/customerDraft.js';

const first = Object.freeze({ profileId: 7, crmRevision: 10, staffNote: 'before', isVip: false });
const newest = Object.freeze({ ...first, crmRevision: 11, staffNote: 'team', isVip: true });

test('a concurrent refresh does not change the revision or send extra fields from a profile', () => {
  const edit = patchCustomerDraft(first, null, { staffNote: 'pending' });
  const next = patchCustomerDraft(newest, edit, { staffNote: 'local' });
  assert.deepEqual(next.draft, { isVip: false, staffNote: 'local', crmRevision: 10 });
  assert.equal(patchCustomerDraft(newest, edit, { staffNote: 'before' }), null);
});

test('applying a local note to a newer version adopts the current VIP value and revision', () => {
  const edit = patchCustomerDraft(first, null, { staffNote: 'local' });
  const result = rebaseCustomerDraft(newest, edit);
  assert.deepEqual(result.draft, { isVip: true, staffNote: 'local', crmRevision: 11 });
  assert.deepEqual(result.base, { isVip: true, staffNote: 'team', crmRevision: 11 });
  assert.equal(edit.draft.crmRevision, 10);
  assert.equal(rebaseCustomerDraft({ ...newest, crmRevision: 12, isVip: false }, result).draft.isVip, false);
});

test('a local VIP change preserves a concurrent note, and identical edits need no new save', () => {
  const edit = patchCustomerDraft(first, null, { isVip: true });
  assert.deepEqual(rebaseCustomerDraft({ ...newest, isVip: false }, edit).draft,
    { isVip: true, staffNote: 'team', crmRevision: 11 });
  assert.equal(rebaseCustomerDraft(newest, edit), null);
});
