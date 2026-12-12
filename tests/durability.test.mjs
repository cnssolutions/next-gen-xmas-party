// Durability tests for the CeremonyRoom coordinator on the current Base44 code path.
// Every storage write and entity write is an injectable fault point:
//   - crash before an operation (nothing written), crash after it (written, never acknowledged)
//   - transient 500 before or after the write (lost acknowledgement)
// A crash makes the simulated process dead: every later I/O fails, so swallowed errors cannot
// write anything. The coordinator is then rebuilt from durable storage only, as on restart.
/* global console */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../base44/actors/CeremonyRoom");
const { blankMetrics, checkpoint, restore, retryTime } = await import(`${ROOT}/db.js`);
const { joinGuest, acceptVote, flushBallots, flushJoins, deferVotes } = await import(`${ROOT}/ledger.js`);
const { beginClose, resumeClose } = await import(`${ROOT}/close.js`);
const { STATE_DEFAULTS } = await import(`${ROOT}/state.js`);
const { currentVotes, guestView, hostView } = await import(`${ROOT}/views.js`);

let clock = 1_000_000;
Date.now = () => clock;
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const awardsFor = q => Array.from({ length: q }, (_, i) => ({ uid: `a${i}`, question: `Q${i}`, enabled: true, nominees: [{ id: `a${i}n0`, name: "A" }, { id: `a${i}n1`, name: "B" }, { id: `a${i}n2`, name: "C" }] }));
const CRASH = Object.assign(new Error("simulated process crash"), { crash: true });
const transient = () => Object.assign(new Error("transient 500"), { status: 500 });

function matches(row, query = {}) {
  return Object.entries(query).every(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      if ("$in" in v) return v.$in.includes(row[k]);
      if ("$ne" in v) return row[k] !== v.$ne;
    }
    return row[k] === v;
  });
}

// ---- the world: durable data survives crashes; everything else is process memory --------------
function newWorld({ crashes = new Map(), p = 0, seed = 1, failWhen = null } = {}) {
  return { store: new Map(), tables: {}, ops: 0, crashes, p, rand: rng(seed), dead: false, failWhen, calls: {} };
}
// Decide what happens to one I/O operation. Returns "ok", "crash_before", "crash_after",
// "fail_before" or "fail_after".
function tick(world, kind, name = "", op = "") {
  if (world.dead) return "crash_before";
  world.ops += 1;
  if (world.crashes.has(world.ops)) return world.crashes.get(world.ops);
  if (world.failWhen) { const f = world.failWhen(name, op, world); if (f) return f; }
  if (world.p > 0 && kind !== "read" && world.rand() < world.p) return world.rand() < 0.5 ? "fail_before" : "fail_after";
  return "ok";
}
async function guarded(world, kind, name, op, apply) {
  const act = tick(world, kind, name, op);
  if (act === "crash_before") { world.dead = true; throw CRASH; }
  if (act === "fail_before") throw transient();
  const result = await apply();
  if (act === "crash_after") { world.dead = true; throw CRASH; }
  if (act === "fail_after") throw transient();
  return result;
}
function table(world, name) { return (world.tables[name] ||= { rows: new Map(), n: 0 }); }
function makeEntity(world, name) {
  const t = table(world, name);
  const mk = p => ({ id: `${name}-${++t.n}`, ...p });
  return {
    rows: t.rows,
    create: p => guarded(world, "write", name, "create", () => { const r = mk(p); t.rows.set(r.id, r); return r; }),
    bulkCreate: list => guarded(world, "write", name, "bulkCreate", () => list.map(p => { const r = mk(p); t.rows.set(r.id, r); return r; })),
    update: (id, p) => guarded(world, "write", name, "update", () => { const r = { ...t.rows.get(id), ...p, id }; t.rows.set(id, r); return r; }),
    bulkUpdate: list => guarded(world, "write", name, "bulkUpdate", () => list.map(p => { const r = { ...t.rows.get(p.id), ...p }; t.rows.set(p.id, r); return r; })),
    filter: (query = {}) => guarded(world, "read", name, "filter", () => ({ items: [...t.rows.values()].filter(r => matches(r, query)) })),
    deleteMany: (query = {}) => guarded(world, "write", name, "deleteMany", () => { for (const [id, r] of [...t.rows]) if (matches(r, query)) t.rows.delete(id); return {}; }),
  };
}
function makeRoom(world) {
  const timers = new Map();
  const entities = new Proxy({}, { get: (_, name) => makeEntity(world, String(name)) });
  const storage = {
    get: async k => world.store.get(k),                         // reads are not fault points
    put: (k, v) => guarded(world, "write", "storage", `put:${k}`, () => { world.store.set(k, v); }),
    delete: k => guarded(world, "write", "storage", "delete", () => { world.store.delete(k); }),
  };
  const room = { people: {}, ballots: {}, metrics: blankMetrics(), storageHead: { refs: {} }, storage, client: { asServiceRole: { entities } }, schedule: async (k, at) => { timers.set(k, at); }, cancelSchedule: async k => { timers.delete(k); }, _timers: timers, meta: null, chain: Promise.resolve() };
  // Same serialization as the production actor's exclusive(): every wake, vote and command runs one at a time.
  room.exclusive = work => { const task = room.chain.then(work, work); room.chain = task.catch(() => {}); return task; };
  return room;
}
const freshMeta = (awards) => ({ ns: "live", initialized: true, runId: "run-" + Math.random().toString(36).slice(2, 8), startedAt: "", ballotKeys: [], tallies: {}, savedVotes: 0, results: {}, closing: null, projectionPending: false, expected: 0, endedAt: "", creating: null, voteRetryAt: 0, verification: null, lastClosed: null, joinQueue: [], joinWakeAt: 0, joinCreating: null, voteWakeAt: 0, config: { settings: { mode: "live" }, awards, templates: [], assets: [], videos: [], mediaLoaded: true }, state: { ...STATE_DEFAULTS, key: "live", joining_open: true, show_kind: "live", voting_status: "waiting", voting_mode: "live", phase: "question", index: 0, current_award_uid: awards[0].uid } });

// Mirrors entry.ts handleStart: rebuild from storage, then re-arm whatever work was pending.
async function startup(room, awards) {
  await restore(room);
  if (!room.meta) { room.meta = freshMeta(awards); await checkpoint(room); }
  if (room.meta.closing) room._timers.set("close", clock);
  if (room.meta.ballotKeys.some(k => room.ballots[k]?.version > room.ballots[k]?.savedVersion)) room._timers.set("votes", clock);
  if (room.meta.joinQueue?.length) room._timers.set("joins", clock);
}
async function reboot(W) {
  for (let attempt = 0; attempt < 50; attempt++) {
    W.world.dead = false;
    W.room = makeRoom(W.world);
    try { await startup(W.room, W.awards); return; }
    catch (error) { if (!W.world.dead && !error?.crash && error?.status !== 500) throw error; }
  }
  throw new Error("could not restart");
}
// Change coordinator state and make it durable, as the host controls do.
async function setState(room, patch) { Object.assign(room.meta.state, patch); await checkpoint(room); }
// Run one coordinator call. A crash, or any I/O that fails after a crash, means the reply is lost.
async function call(W, fn) {
  try {
    const value = await W.room.exclusive(() => fn(W.room));
    if (W.world.dead) { await reboot(W); return { crashed: true }; }
    return { value };
  } catch (error) {
    if (W.world.dead || error?.crash) { await reboot(W); return { crashed: true }; }
    return { error };
  }
}
// Fire due wakes in order, as entry.ts handleWake does. A crash reboots and keeps going.
async function drain(W, until) {
  for (let guard = 0; guard < 5000; guard++) {
    let next = null;
    for (const [k, at] of W.room._timers) if (at <= until && (!next || at < next.at)) next = { k, at };
    if (!next) return;
    W.room._timers.delete(next.k);
    clock = Math.max(clock, next.at);
    try {
      await W.room.exclusive(() => {
        if (next.k === "joins") return flushJoins(W.room);
        if (next.k === "votes") return flushBallots(W.room);
        if (next.k === "close") return resumeClose(W.room);
      });
    } catch (error) {
      if (W.world.dead || error?.crash) { await reboot(W); continue; }
      try {
        if (next.k === "votes") await deferVotes(W.room, error);
        else W.room._timers.set(next.k, retryTime(error));
      } catch (inner) {
        if (W.world.dead || inner?.crash) { await reboot(W); continue; }
        W.room._timers.set(next.k, clock + 5000);
      }
    }
    if (W.world.dead) await reboot(W);
  }
}

// The host retries a question opening until it is durable.
async function openQuestion(W, q) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = await call(W, async room => { Object.assign(room.meta.state, { voting_status: "open", current_award_uid: `a${q}`, index: q, phase: "question", show_kind: "live" }); await checkpoint(room); });
    if (!r.crashed && !r.error && W.room.meta.state.current_award_uid === `a${q}`) return;
    clock += 1000; await drain(W, clock);
  }
  throw new Error("could not open question");
}

// ---- one ceremony, with optional faults --------------------------------------------------------
async function runCeremony({ N, Q, world, seed }) {
  Math.random = rng(seed);
  clock = 1_000_000;
  const awards = awardsFor(Q);
  const W = { world, awards, room: null, confirmed: new Map(), attempted: new Map(), sent: 0 };
  await reboot(W);
  const keys = Array.from({ length: N }, (_, i) => `guest-${String(i).padStart(3, "0")}`);
  for (const key of keys) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const r = await call(W, room => joinGuest(room, { browser_key: key, display_name: key }));
      if (r.value?.ok) break;
      if (r.value?.pending || r.crashed || r.error) { clock += 600; await drain(W, clock); continue; }
      break;
    }
    await drain(W, clock);
  }
  for (let i = 0; i < 40; i++) { const r = await call(W, room => flushJoins(room)); if (!r.crashed && !r.error) break; clock += 1000; await drain(W, clock); }
  for (let q = 0; q < Q; q++) {
    await openQuestion(W, q);
    const order = keys.map(key => ({ key, nominee: `a${q}n${Math.floor(Math.random() * 3)}`, dup: Math.random() < 0.2 })).sort(() => Math.random() - 0.5);
    for (const { key, nominee, dup } of order) {
      clock += Math.floor(Math.random() * 300);
      await drain(W, clock);
      const id = `${key}|a${q}`;
      if (!W.attempted.has(id)) W.attempted.set(id, new Set());
      W.attempted.get(id).add(nominee);
      for (let attempt = 0; attempt < 6; attempt++) {
        W.sent += 1;
        const r = await call(W, room => acceptVote(room, { browser_key: key, run_id: W.room.meta.runId, picks: [{ award_id: `a${q}`, nominee_id: nominee }], final: false }));
        if (r.value?.ok) { W.confirmed.set(id, nominee); break; }
        if (r.value && r.value.reason === "closed") break;
        clock += 400; await drain(W, clock);
      }
      if (dup && W.confirmed.has(id)) { const r = await call(W, room => acceptVote(room, { browser_key: key, run_id: W.room.meta.runId, picks: [{ award_id: `a${q}`, nominee_id: nominee }], final: false })); if (!r.crashed && !r.error) assert.ok(r.value?.ok === true || r.value?.reason === "closed"); }
    }
    for (let attempt = 0; attempt < 30; attempt++) {
      const r = await call(W, room => beginClose(room, `a${q}`));
      if (r.crashed || r.error) { clock += 1000; await drain(W, clock); continue; }
      if (r.value?.pending) { clock = Math.max(clock + 1000, r.value.retryAt || 0); await drain(W, clock); continue; }
      break;
    }
    await drain(W, clock + 30000);
  }
  // Heal: no more faults or crashes; finish everything that is pending.
  world.p = 0; world.failWhen = null; world.crashes.clear();
  for (let i = 0; i < 20; i++) { const r = await call(W, room => resumeClose(room)); if (!W.room.meta.closing && !r.crashed) break; clock += 1000; await drain(W, clock); }
  for (let i = 0; i < 20; i++) { const r = await call(W, room => flushJoins(room)); if (!r.crashed && !r.error) break; }
  for (let i = 0; i < 20; i++) { const r = await call(W, room => flushBallots(room)); if (!r.crashed && !r.error) break; clock += 1000; await drain(W, clock); }
  await reboot(W); // judge only what is durable: a fresh coordinator built from storage alone
  return W;
}

// ---- invariants -------------------------------------------------------------------------------
function invariants(W, N, Q, { closed = true } = {}) {
  const room = W.room, out = [];
  const ballots = Object.entries(room.ballots);
  // 1. No confirmed vote is lost or changed.
  for (const [id, nominee] of W.confirmed) {
    const [key, award] = id.split("|");
    const got = room.ballots[key]?.picks[award];
    if (got !== nominee) out.push(`confirmed vote lost or changed: ${id} sent ${nominee} got ${got}`);
  }
  // 2. Every stored pick is a nominee the guest actually chose (never an invented or swapped pick).
  for (const [key, b] of ballots) for (const [award, nominee] of Object.entries(b.picks)) {
    if (!W.attempted.get(`${key}|${award}`)?.has(nominee)) out.push(`unexpected pick ${key} ${award} ${nominee}`);
  }
  // 3. Everything accepted is durable and written to the event records.
  for (const [key, b] of ballots) {
    if (b.savedVersion !== b.version) out.push(`unsaved revision for ${key}`);
    if (JSON.stringify(b.picks) !== JSON.stringify(b.savedPicks)) out.push(`picks not saved for ${key}`);
  }
  // 4. One event record per guest, carrying exactly the coordinator's picks (no duplicate rows).
  const ballotRows = [...(W.world.tables.Ballot?.rows.values() || [])];
  const byKey = new Map();
  for (const row of ballotRows) { if (byKey.has(row.ledger_key)) out.push(`duplicate ballot row ${row.ledger_key}`); byKey.set(row.ledger_key, row); }
  const withPicks = ballots.filter(([, b]) => Object.keys(b.picks).length);
  if (byKey.size !== withPicks.length) out.push(`ballot rows ${byKey.size} != guests with picks ${withPicks.length}`);
  for (const [key, b] of withPicks) {
    const row = byKey.get(`${room.meta.runId}:${key}`);
    if (!row) { out.push(`no ballot row for ${key}`); continue; }
    const rowPicks = Object.fromEntries((row.picks || []).map(p => [p.award_id, p.nominee_id]));
    if (JSON.stringify(rowPicks) !== JSON.stringify(b.picks)) out.push(`row picks differ for ${key}`);
  }
  // 5. Tallies, saved vote count and every closed result agree with the ballots.
  let total = 0;
  for (let q = 0; q < Q; q++) {
    const uid = `a${q}`;
    const expect = {};
    for (const [, b] of ballots) if (b.picks[uid]) expect[b.picks[uid]] = (expect[b.picks[uid]] || 0) + 1;
    for (const n of [`${uid}n0`, `${uid}n1`, `${uid}n2`]) if ((room.meta.tallies[uid]?.[n] || 0) !== (expect[n] || 0)) out.push(`tally ${uid} ${n} ${room.meta.tallies[uid]?.[n] || 0} != ${expect[n] || 0}`);
    total += Object.values(expect).reduce((s, v) => s + v, 0);
    if (room.meta.closing) out.push(`close not finished for ${uid}`);
    if (!closed) continue;
    const result = room.meta.results[uid];
    if (!result) { out.push(`no result for ${uid}`); continue; }
    const resultRows = [...(W.world.tables.AwardResult?.rows.values() || [])].filter(r => r.award_id === uid && r.snapshot_id === result.snapshot_id);
    if (resultRows.length !== 1) out.push(`${resultRows.length} result rows for ${uid}`);
    const sum = Object.values(expect).reduce((s, v) => s + v, 0);
    if (result.total_votes !== sum) out.push(`result total ${result.total_votes} != ${sum} for ${uid}`);
    for (const n of result.nominees) if (n.votes !== (expect[n.id] || 0)) out.push(`result ${n.id} ${n.votes} != ${expect[n.id] || 0}`);
  }
  if (room.meta.savedVotes !== total) out.push(`savedVotes ${room.meta.savedVotes} != ${total}`);
  // 6. Exactly one participant record per guest.
  const people = [...(W.world.tables.Participant?.rows.values() || [])];
  if (new Set(people.map(p => p.browser_key)).size !== people.length) out.push("duplicate participant rows");
  if (people.length !== N) out.push(`participants ${people.length} != ${N}`);
  return out;
}

function countOps(N, Q, seed) {
  const world = newWorld({ seed });
  return runCeremony({ N, Q, world, seed }).then(() => world.ops);
}

// ---- tests ------------------------------------------------------------------------------------

test("no faults: a full ceremony reconciles from durable storage alone", async () => {
  const world = newWorld({ seed: 7 });
  const W = await runCeremony({ N: 12, Q: 3, world, seed: 7 });
  assert.deepEqual(invariants(W, 12, 3), []);
  assert.equal(Object.keys(W.room.meta.results).length, 3);
});

test("crash sweep: a crash at every single I/O point (before and after) keeps every confirmed vote", async () => {
  const N = 6, Q = 2, seed = 11;
  const total = await countOps(N, Q, seed);
  let runs = 0, failures = [];
  for (let k = 1; k <= total; k++) {
    for (const mode of ["crash_before", "crash_after"]) {
      runs++;
      const world = newWorld({ crashes: new Map([[k, mode]]), seed });
      const W = await runCeremony({ N, Q, world, seed });
      const problems = invariants(W, N, Q);
      if (problems.length) failures.push({ k, mode, problems: problems.slice(0, 3) });
    }
  }
  console.log(`\ncrash sweep: ${runs} crash points over ${total} I/O operations, ${failures.length} failures`);
  assert.deepEqual(failures.slice(0, 3), [], "every crash point recovers cleanly");
});

test("transient write failures (lost and unacknowledged) at random points still reconcile", async () => {
  let failures = [];
  for (let seed = 100; seed < 140; seed++) {
    const world = newWorld({ p: 0.04, seed });
    const W = await runCeremony({ N: 20, Q: 3, world, seed });
    const problems = invariants(W, 20, 3);
    if (problems.length) failures.push({ seed, problems: problems.slice(0, 2) });
  }
  assert.deepEqual(failures, [], "no lost, duplicated or wrong vote in 40 seeded runs");
});

test("random crashes plus transient failures together (fuzz)", async () => {
  let failures = [], crashes = 0;
  for (let seed = 500; seed < 560; seed++) {
    const probe = await countOps(16, 2, seed);
    const r = rng(seed * 31);
    const crashMap = new Map();
    for (let i = 0; i < 3; i++) crashMap.set(1 + Math.floor(r() * probe), r() < 0.5 ? "crash_before" : "crash_after");
    crashes += crashMap.size;
    const world = newWorld({ crashes: crashMap, p: 0.03, seed });
    const W = await runCeremony({ N: 16, Q: 2, world, seed });
    const problems = invariants(W, 16, 2);
    if (problems.length) failures.push({ seed, problems: problems.slice(0, 2) });
  }
  console.log(`\nfuzz: 60 runs, ${crashes} scheduled crashes, ${failures.length} failing runs`);
  assert.deepEqual(failures, [], "fuzzed runs reconcile");
});

test("rate limit: a deferred batch waits for its window and lands exactly once", async () => {
  const world = newWorld({ seed: 3 });
  const W = { world, awards: awardsFor(1), room: null };
  clock = 2_000_000;
  await reboot(W);
  const room = W.room;
  await setState(room, { voting_status: "open" });
  for (let i = 0; i < 60; i++) await joinGuest(room, { browser_key: `rl-${i}`, display_name: "x" });
  await flushJoins(room);
  for (let i = 0; i < 60; i++) await acceptVote(room, { browser_key: `rl-${i}`, run_id: room.meta.runId, picks: [{ award_id: "a0", nominee_id: "a0n0" }], final: false });
  room.metrics.windows.bulkCreate = Array(20).fill(clock); // allowance used up
  await assert.rejects(flushBallots(room), e => e.status === 429 && e.deferred);
  assert.equal(room.meta.savedVotes, 0, "nothing committed while deferred");
  clock += 70000; room.metrics.windows = {}; room.meta.voteRetryAt = 0;
  await flushBallots(room);
  assert.equal(room.meta.savedVotes, 60);
  assert.equal(world.tables.Ballot.rows.size, 60, "exactly one row per guest");
});

test("chunk failure part-way: committed chunks stay, the failed chunk is retried, nothing is written twice", async () => {
  const world = newWorld({ seed: 4 });
  const W = { world, awards: awardsFor(1), room: null };
  clock = 3_000_000;
  await reboot(W);
  const room = W.room;
  await setState(room, { voting_status: "open" });
  for (let i = 0; i < 60; i++) await joinGuest(room, { browser_key: `cf-${i}`, display_name: "x" });
  await flushJoins(room);
  for (let i = 0; i < 60; i++) await acceptVote(room, { browser_key: `cf-${i}`, run_id: room.meta.runId, picks: [{ award_id: "a0", nominee_id: "a0n1" }], final: false });
  // Fail every attempt on the second bulk create (chunk 2 of 3), then let it recover.
  let bulkCalls = 0;
  world.failWhen = (name, op) => { if (name === "Ballot" && op === "bulkCreate") { bulkCalls += 1; return bulkCalls >= 2 && bulkCalls <= 4 ? "fail_after" : null; } return null; };
  await flushBallots(room); // chunk 2's acknowledgements are lost, but the retry adopts the rows that landed
  assert.ok(bulkCalls >= 2, "the failing chunk was attempted");
  world.failWhen = null;
  assert.equal(room.meta.savedVotes, 60);
  assert.equal(world.tables.Ballot.rows.size, 60, "no duplicate rows from the lost-acknowledgement retries");
  assert.deepEqual(invariants({ room, world, confirmed: new Map(), attempted: new Map([...Array(60)].map((_, i) => [`cf-${i}|a0`, new Set(["a0n1"])])) }, 60, 1, { closed: false }), []);
});

test("votes confirmed before a crash are still there after restart, and counted once", async () => {
  const world = newWorld({ seed: 9 });
  const W = { world, awards: awardsFor(1), room: null };
  clock = 4_000_000;
  await reboot(W);
  const room = W.room;
  await setState(room, { voting_status: "open" });
  for (let i = 0; i < 5; i++) await joinGuest(room, { browser_key: `cr-${i}`, display_name: "x" });
  await flushJoins(room);
  for (let i = 0; i < 5; i++) await acceptVote(room, { browser_key: `cr-${i}`, run_id: room.meta.runId, picks: [{ award_id: "a0", nominee_id: "a0n2" }], final: false });
  world.dead = true; // the process dies with votes confirmed but nothing flushed
  await reboot(W);
  assert.equal(currentVotes(W.room), 5, "confirmed votes survive the restart");
  await flushBallots(W.room);
  assert.equal(W.room.meta.tallies.a0.a0n2, 5);
  assert.equal(world.tables.Ballot.rows.size, 5);
});

test("a vote whose reply was lost is retried as a duplicate, not counted again", async () => {
  const world = newWorld({ seed: 10 });
  const W = { world, awards: awardsFor(1), room: null };
  clock = 5_000_000;
  await reboot(W);
  const room = W.room;
  await setState(room, { voting_status: "open" });
  await joinGuest(room, { browser_key: "lost-1", display_name: "x" });
  await flushJoins(room);
  // The durable write succeeds but its acknowledgement fails.
  world.failWhen = (name, op) => (name === "storage" && op === "put:head" ? "fail_after" : null);
  const first = await acceptVote(room, { browser_key: "lost-1", run_id: room.meta.runId, picks: [{ award_id: "a0", nominee_id: "a0n0" }], final: false }).catch(e => ({ error: e }));
  assert.ok(first.error, "the reply failed");
  world.failWhen = null;
  await reboot(W);
  const retry = await acceptVote(W.room, { browser_key: "lost-1", run_id: W.room.meta.runId, picks: [{ award_id: "a0", nominee_id: "a0n0" }], final: false });
  assert.equal(retry.ok, true);
  assert.equal(retry.duplicate, true, "the retry recognises the vote already stored");
  await flushBallots(W.room);
  assert.equal(W.room.meta.tallies.a0.a0n0, 1);
});

test("a question close interrupted at any stage finishes with one result per award", async () => {
  // Crash at every point inside one question close, with nothing else going on.
  const awards = awardsFor(1);
  const baseline = newWorld({ seed: 21 });
  const BW = { world: baseline, awards, room: null };
  clock = 6_000_000;
  await reboot(BW);
  await setState(BW.room, { voting_status: "open" });
  for (let i = 0; i < 8; i++) await joinGuest(BW.room, { browser_key: `cl-${i}`, display_name: "x" });
  await flushJoins(BW.room);
  for (let i = 0; i < 8; i++) await acceptVote(BW.room, { browser_key: `cl-${i}`, run_id: BW.room.meta.runId, picks: [{ award_id: "a0", nominee_id: `a0n${i % 3}` }], final: false });
  const before = baseline.ops;
  await beginClose(BW.room, "a0");
  const closeOps = baseline.ops - before;
  const failures = [];
  for (let k = 1; k <= closeOps + 2; k++) {
    for (const mode of ["crash_before", "crash_after"]) {
      const world = newWorld({ seed: 21 });
      const W = { world, awards, room: null, confirmed: new Map(), attempted: new Map() };
      clock = 6_000_000;
      await reboot(W);
      await setState(W.room, { voting_status: "open" });
      for (let i = 0; i < 8; i++) await joinGuest(W.room, { browser_key: `cl-${i}`, display_name: "x" });
      await flushJoins(W.room);
      for (let i = 0; i < 8; i++) await acceptVote(W.room, { browser_key: `cl-${i}`, run_id: W.room.meta.runId, picks: [{ award_id: "a0", nominee_id: `a0n${i % 3}` }], final: false });
      const at = world.ops + k;
      world.crashes.set(at, mode);
      for (let i = 0; i < 12 && !W.room.meta.results.a0; i++) {
        await call(W, room => beginClose(room, "a0"));
        await drain(W, clock + 120000);
        if (!W.room.meta.results.a0 && !W.room.meta.closing) await call(W, room => beginClose(room, "a0"));
      }
      await reboot(W);
      W.world.crashes.clear();
      for (let i = 0; i < 10 && W.room.meta.closing; i++) { await call(W, room => resumeClose(room)); }
      await reboot(W);
      const problems = invariants({ ...W, confirmed: new Map([...Array(8)].map((_, i) => [`cl-${i}|a0`, `a0n${i % 3}`])), attempted: new Map([...Array(8)].map((_, i) => [`cl-${i}|a0`, new Set([`a0n${i % 3}`])])) }, 8, 1);
      if (problems.length) failures.push({ k, mode, problems: problems.slice(0, 2) });
    }
  }
  console.log(`\nclose sweep: ${closeOps} I/O operations inside one close, ${failures.length} failures`);
  assert.deepEqual(failures, []);
});

test("live display: a guest's own pick and the host's count update the moment a vote is confirmed", async () => {
  const world = newWorld({ seed: 30 });
  const W = { world, awards: awardsFor(2), room: null };
  clock = 7_000_000;
  await reboot(W);
  const room = W.room;
  await setState(room, { voting_status: "open" });
  room.meta.state.current_award_uid = "a0";
  await joinGuest(room, { browser_key: "view-1", display_name: "Ana" });
  await joinGuest(room, { browser_key: "view-2", display_name: "Bo" });
  await flushJoins(room);
  assert.equal(guestView(room, "view-1").myPick, "", "no pick yet");
  assert.equal(currentVotes(room), 0);
  await acceptVote(room, { browser_key: "view-1", run_id: room.meta.runId, picks: [{ award_id: "a0", nominee_id: "a0n1" }], final: false });
  // Not yet written to the event records, but the guest's screen and the host count see it at once.
  assert.equal(guestView(room, "view-1").myPick, "a0n1", "guest keeps their pick after a poll");
  assert.equal(currentVotes(room), 1, "host and projector count the vote");
  assert.equal(hostView(room).counts.current, 1);
  assert.equal(hostView(room).participants.find(p => p.name === "Ana").status, "submitted");
  // A poll after a restart still shows the same pick.
  await reboot(W);
  assert.equal(guestView(W.room, "view-1").myPick, "a0n1");
});

test("joins: a full room of 100 guests joins with no failures and no database rate-limit errors", async () => {
  const world = newWorld({ seed: 40 });
  const W = await runCeremony({ N: 100, Q: 1, world, seed: 40 });
  assert.deepEqual(invariants(W, 100, 1), []);
  assert.equal(world.tables.Participant.rows.size, 100);
});

test("votes: 200 guests vote at once, with duplicates, and every vote is counted once", async () => {
  const world = newWorld({ seed: 50 });
  const W = await runCeremony({ N: 200, Q: 2, world, seed: 50 });
  assert.deepEqual(invariants(W, 200, 2), []);
  assert.equal(W.room.meta.savedVotes, 400);
});
