export const rows = value => Array.isArray(value) ? value : value?.items || [];
export const scope = room => room.meta.ns === "sim" ? { namespace: "sim" } : { namespace: { $ne: "sim" } };
export const blankMetrics = () => ({ endpoints: {}, windows: {}, blocked: {}, joins: 0, joinFail: 0, attempts: 0, votesOk: 0, votesFail: 0, duplicates: 0, errors: 0, rateLimited: 0, polls: 0, connFail: 0, voteMs: 0, maxMs: 0 });
const READS = new Set(["filter", "list", "get", "count", "aggregate"]);
const GROUP = { filter: "list", count: "list", bulkUpdate: "bulkUpdate", updateMany: "bulkUpdate" };
const BUDGET = { list: 55, get: 120, create: 60, update: 55, delete: 50, bulkCreate: 20, bulkUpdate: 20, deleteMany: 25, aggregate: 12 };
export function retryTime(error) {
  if (error?.retryAt) return error.retryAt;
  const raw = error?.response?.headers?.get?.("retry-after") || error?.data?.retry_after;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? Date.now() + seconds * 1000 + 1000 : Date.now() + 65000;
}
// Immutable fragments + one atomic manifest put. Uses only the documented
// get/put/delete contract; no assumption about an undocumented transaction API.
async function writeFragment(room, value) {
  const text = JSON.stringify(value);
  const id = crypto.randomUUID();
  const count = Math.max(1, Math.ceil(text.length / 16000));
  for (let i = 0; i < count; i++) await room.storage.put(`${id}:${i}`, text.slice(i*16000, (i+1)*16000));
  return { id, count };
}
async function readFragment(room, ref) {
  const parts = [];
  for (let i = 0; i < ref.count; i++) {
    const part = await room.storage.get(`${ref.id}:${i}`);
    if (typeof part !== "string") throw new Error("Durable event checkpoint is incomplete");
    parts.push(part);
  }
  return JSON.parse(parts.join(""));
}
export async function restore(room) {
  room.storageHead = await room.storage.get("head") || { refs: {} };
  const refs = room.storageHead.refs;
  room.meta = refs.meta ? await readFragment(room, refs.meta) : null;
  room.people = refs.people ? await readFragment(room, refs.people) : {};
  room.metrics = refs.metrics ? await readFragment(room, refs.metrics) : blankMetrics();
  room.ballots = {};
  for (const key of room.meta?.initialized ? room.meta.ballotKeys : []) {
    if (!refs[`ballot:${key}`]) throw new Error("Missing durable ballot checkpoint");
    room.ballots[key] = await readFragment(room, refs[`ballot:${key}`]);
  }
}
export async function checkpoint(room, keys = []) {
  const old = room.storageHead || { refs: {} };
  const next = { refs: { ...old.refs } };
  const changes = { meta: room.meta, people: room.people, metrics: room.metrics };
  for (const key of keys) changes[`ballot:${key}`] = room.ballots[key] || null;
  try {
    for (const [name,value] of Object.entries(changes)) {
      if (value === null && name.startsWith("ballot:")) delete next.refs[name];
      else next.refs[name] = await writeFragment(room, value);
    }
    await room.storage.put("head", next);
    room.storageHead = next;
    // Old versions are unreachable only AFTER the manifest commit succeeds.
    for (const name of Object.keys(changes)) {
      const ref = old.refs[name];
      if (ref) for (let i=0; i<ref.count; i++) await room.storage.delete(`${ref.id}:${i}`);
    }
  } catch (error) {
    // Do not let a later retry checkpoint an updated aggregate alongside an old
    // per-device revision after an interrupted commit. Rehydrate the committed head.
    await restore(room);
    throw error;
  }
}
export async function db(room, endpoint, entity, operation, ...args) {
  const group = GROUP[operation] || operation;
  const now = Date.now();
  const window = (room.metrics.windows[group] || []).filter(at => at > now - 61000);
  const blocked = room.metrics.blocked[group] || 0;
  if (blocked > now || window.length >= (BUDGET[group] || 50)) throw Object.assign(new Error("Database operation deferred until its request window resets"), { status: 429, deferred: true, retryAt: Math.max(blocked, (window[0] || now) + 62000) });
  const name = `${endpoint}|${entity}.${operation}`;
  const counter = room.metrics.endpoints[name] ||= { endpoint, entity, operation, read: READS.has(operation), attempted: 0, succeeded: 0, failed: 0, limited: 0 };
  counter.attempted += 1;
  window.push(now);
  room.metrics.windows[group] = window;
  await checkpoint(room);
  try {
    const result = await room.client.asServiceRole.entities[entity][operation](...args);
    counter.succeeded += 1;
    await checkpoint(room);
    return result;
  } catch (error) {
    counter.failed += 1;
    if (Number(error?.status) === 429) { counter.limited += 1; room.metrics.rateLimited += 1; room.metrics.blocked[group] = retryTime(error); error.retryAt = room.metrics.blocked[group]; }
    else room.metrics.errors += 1;
    await checkpoint(room);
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
  const entries = Object.values(room.metrics.endpoints).filter(entry => entry.endpoint !== "initialize");
  return { scope: "Run-scoped ceremony coordinator calls, including recovery and verification; initialization is separate. Direct editor reads in other tabs and platform internals are excluded.", initializationReads: room.meta.initializationReads || [], runId: room.meta.runId, startedAt: room.meta.startedAt, capturedAt: new Date().toISOString(), totalReads: entries.filter(e => e.read).reduce((n,e) => n + e.attempted, 0), entries: structuredClone(entries), zeroReadEndpoints: ["joinEvent", "renameGuest", "getGuestContext", "presenceBeat", "submitBallot", "duplicateVote", "getEventSettings", "getCeremonyBundle", "getShowState", "getHostSummary", "getDiagnostics", "loadStatus", "getTestLink", "checkTestLink", "hostAction", "close_voting", "verify"] };
}