// Preview fixtures only. Production membership must come from the authenticated API.
// Persist only the fixture ID, never trust a stored client-supplied role or tenant.
export const demoMemberships = Object.freeze(
  [
    {
      id: "casa-staff",
      tenant: "casa",
      personId: "u4",
      name: "София",
      role: "staff",
      label: "Сотрудник",
    },
    {
      id: "casa-owner",
      tenant: "casa",
      personId: "u1",
      name: "Елена",
      role: "owner",
      label: "Владелец",
    },
    {
      id: "casa-manager",
      tenant: "casa",
      personId: "u1",
      name: "Елена",
      role: "manager",
      label: "Управляющий",
    },
    {
      id: "casa-chef",
      tenant: "casa",
      personId: "u2",
      name: "Мартин",
      role: "chef",
      label: "Шеф-повар",
    },
    {
      id: "cofein-owner",
      tenant: "cofein",
      personId: "u1",
      name: "Елена",
      role: "owner",
      label: "Владелец",
    },
    {
      id: "cofein-staff",
      tenant: "cofein",
      personId: "u4",
      name: "София",
      role: "staff",
      label: "Сотрудник",
    },
  ].map(Object.freeze),
);
export function resolveDemoMembership(id) {
  return demoMemberships.find((membership) => membership.id === id) ?? null;
}
