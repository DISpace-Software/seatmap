// The revision is a hint, never a substitute for an authoritative read. Even
// if database statistics lag, refresh the entire list after 30s. All explicit
// loads (including after a write) and tab resumes bypass the hint.
const reconcileMs = 30_000;

export function createLiveList({ read, role, onRoleChange, onRows, now = Date.now }) {
  let active;
  let revision;
  let snapshotAt;

  function reset() {
    active?.abort();
    active = undefined;
    revision = undefined;
  }

  async function load({ poll = false } = {}) {
    // A timer never interrupts another read. A newer explicit read supersedes
    // an older snapshot, even when the underlying transport ignores abort.
    if (active && poll) return;
    active?.abort();
    const controller = new AbortController();
    active = controller;
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const started = now();
    const age = started - snapshotAt;
    const hint = poll && age >= 0 && age < reconcileMs && revision;
    try {
      const result = await read({
        signal: controller.signal,
        cache: "no-store",
        headers: { "X-SeatMap-Live-Revision": hint || "snapshot" },
      });
      if (active !== controller) return;
      if (controller.signal.aborted) throw new Error("List request timed out.");
      // Old API replicas still send bare arrays. Never turn a malformed
      // response into an empty working list or silently retain a changed role.
      const legacy = Array.isArray(result);
      if (!legacy && result?.role && result.role !== role) {
        reset();
        onRoleChange();
        return;
      }
      if (!legacy && result?.role !== role) throw new Error("Invalid list response.");
      if (result.unchanged === true) {
        if (!hint || result.revision !== hint) throw new Error("Invalid list revision.");
        return;
      }
      const rows = legacy ? result : result.items;
      if (!Array.isArray(rows)) throw new Error("Invalid list rows.");
      onRows(rows);
      revision = typeof result.revision === "string" ? result.revision : undefined;
      snapshotAt = started;
    } catch (error) {
      if (active !== controller) return;
      revision = undefined;
      throw error;
    } finally {
      clearTimeout(timeout);
      if (active === controller) active = undefined;
    }
  }

  return { load, reset };
}
