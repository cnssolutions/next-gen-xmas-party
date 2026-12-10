export const rows = value => Array.isArray(value) ? value : value?.items || [];
export const scope = room => room.meta.ns === "sim" ? { namespace: "sim" } : { namespace: { $ne: "sim" } };
export const blankMetrics = () => ({ endpoints: {}, windows: {}, blocked: {}, joins: 0, joinFail: 0, attempts: 0, votesOk: 0, votesFail: 0, duplicates: 0, errors: 0, rateLimited: 0, polls: 0, connFail: 0, voteMs: 0, maxMs: 0 });
const READS = new Set(["filter", "list", "get", "count", "aggregate"]);
const GROUP = { filter: "list", count: "list", bulkUpdate: "bulkUpdate", updateMany: "bulkUpdate" };
// Conservative per-event budgets leave room for the other event and admin editing.
const BUDGET = { list: 55, get: 120, create: 60, update: 55, delete: 50, bulkCreate: 20, bulkUpdate: 20, deleteMany: 25, aggregate: 12 };
export function retryTime(error) {
  if (error?.retryAt) return error.retryAt;
  const headers = error?.response?.headers;
  const raw = headers?.get?.("retry-after") || error?.data?.retry_after;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? Date.now() + seconds * 1000 + 1000 : Date.now() + 65000;
}
export async function checkpoint(room, keys = []) {
  // Cross-key commit: aggregate, dedupe versions and per-device ledgers move together.
  await room.storage.transaction(async tx => {
    await tx.put("meta", room.meta);
    await tx.put("people", room.people);
    await tx.put("metrics", room.metrics);
    for (const key of keys) await tx.put(`ballot:${key}`, room.ballots[key] || null);
  });
}
export async function db(room, endpoint, entity, operation, ...args) {
  const group = GROUP[operation] || operation;
  const now = Date.now();
  const window = (room.metrics.windows[group] || []).filter(at => at > now - 61000);
  const blocked = room.metrics.blocked[group] || 0;
  if (blocked > now || window.length >= (BUDGET[group] || 50)) {
    throw Object.assign(new Error("Database operation deferred until its request window resets"), { status: 429, deferred: true, retryAt: Math.max(blocked, (window[0] || now) + 62000) });
  }
  const name = `${endpoint}|${entity}.${operation}`;
  const counter = room.metrics.endpoints[name] ||= { endpoint, entity, operation, read: READS.has(operation), attempted: 0, succeeded: 0, failed: 0, limited: 0 };
  counter.attempted += 1;
  window.push(now);
  room.metrics.windows[group] = window;
  // Count the dispatch durably BEFORE making it; an interrupted request remains visible.
  await room.storage.put("metrics", room.metrics);
  try {
    const result = await room.client.asServiceRole.entities[entity][operation](...args);
    counter.succeeded += 1;
    await room.storage.put("metrics", room.metrics);
    return result;
  } catch (error) {
    counter.failed += 1;
    if (Number(error?.status) === 429) {
      counter.limited += 1;
      room.metrics.rateLimited += 1;
      room.metrics.blocked[group] = retryTime(error);
      error.retryAt = room.metrics.blocked[group];
    } else room.metrics.errors += 1;
    await room.storage.put("metrics", room.metrics);
    throw error;
  }
}
export async function listPages(room, endpoint, entity, query, limit = 500) {
  const all = [];
  let cursor;
  do {
    const page = await db(room, endpoint, entity, "filter", query, { limit, ...(cursor ? { cursor } : {}) });
    all.push(...rows(page));
    cursor = page?.has_more ? page.next_cursor : null;
    if (page?.has_more && !cursor) throw new Error(`${entity} pagination did not return a cursor`);
  } while (cursor);
  return all;
}
export function readReport(room) {
  const entries = Object.values(room.metrics.endpoints);
  return { scope: "Ceremony coordinator only; includes initialization, recovery and verification. Other tabs' direct admin edits and platform internals are excluded.", runId: room.meta.runId, startedAt: room.meta.startedAt, capturedAt: new Date().toISOString(), totalReads: entries.filter(e => e.read).reduce((n,e) => n + e.attempted, 0), entries: structuredClone(entries), zeroReadEndpoints: ["getGuestContext", "presenceBeat", "submitBallot", "duplicateVote", "getShowState", "getHostSummary", "getDiagnostics", "loadStatus", "getTestLink"] };
}