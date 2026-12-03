import { createWorkspaceService } from "./application/workspaceService.js";
import { createLocalStorageRepository } from "./infrastructure/localStorageRepository.js";
import { seed } from "./data/seed.js";

// Composition root: only this module chooses browser storage, clock and ID source.
// Storage access is deferred so the recovery screen can render when it is blocked.
const repository = createLocalStorageRepository({
  seed,
  storage: {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  },
});
export const workspaceService = createWorkspaceService({
  repository,
  clock: () => new Date().toISOString(),
  createId: () => crypto.randomUUID(),
});
