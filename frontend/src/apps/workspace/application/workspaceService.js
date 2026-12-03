import { execute } from "./execute.js";

/** Repository port: load(tenant), save(next, expectedRevision), reset(tenant),
 * readRaw(tenant). The UI receives a new snapshot only after persistence succeeds.
 * This synchronous port describes the local demo, not a future network API. */
export function createWorkspaceService({ repository, clock, createId }) {
  return Object.freeze({
    load: (tenant) => repository.load(tenant),
    reset: (tenant) => repository.reset(tenant),
    readRaw: (tenant) => repository.readRaw(tenant),
    dispatch(state, command, actor) {
      const next = execute(state, command, actor, clock(), createId);
      repository.save(next, state.revision);
      return next;
    },
  });
}
