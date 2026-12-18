export function customerFields(customer) {
  return {
    isVip: customer.isVip === true,
    staffNote: customer.staffNote || '',
    crmRevision: customer.crmRevision,
  };
}

// A clean draft takes its values from the latest profile. On first edit, pin
// both the original values and revision until the server confirms the save.
export function patchCustomerDraft(customer, edit, changes) {
  const base = edit?.base || customerFields(customer);
  const draft = { ...(edit?.draft || base), ...changes };
  if (base.isVip === draft.isVip && base.staffNote === draft.staffNote) return null;
  return { base, draft };
}

// Only carry over fields this operator changed, leaving the colleague's other
// fields untouched. This creates a draft and never submits it.
export function rebaseCustomerDraft(customer, { base, draft }) {
  const changes = {};
  if (base.staffNote !== draft.staffNote) changes.staffNote = draft.staffNote;
  if (base.isVip !== draft.isVip) changes.isVip = draft.isVip;
  return patchCustomerDraft(customer, null, changes);
}
