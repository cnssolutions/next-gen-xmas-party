/**
 * The interrupted run, kept on the device.
 *
 * A load test lives in one browser tab, so a refresh would otherwise throw away
 * everything it knows: which guests exist, which questions are finished and which
 * votes the server confirmed. The runner writes this record as it goes, and the
 * page offers it back so the run carries on instead of starting a second one.
 */
const KEY = "ngxp.loadtest.run.v1";

export function readCheckpoint() {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.guests) || !saved.guests.length) return null;
    return saved;
  } catch {
    return null;
  }
}

export function writeCheckpoint(record) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // Storage full or blocked: the run itself carries on, it just cannot be resumed.
  }
}

export function clearCheckpoint() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing stored, nothing to remove.
  }
}