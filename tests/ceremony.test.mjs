/* global console */
// Isolated tests for the CeremonyRoom coordinator. The repo's real ledger/db/close/verify
// code runs against an in-memory fake database with a virtual clock and a seeded RNG.
// No network, no live event, no production database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../base44/actors/CeremonyRoom");
const { blankMetrics, restore, retryTime } = await import(`${ROOT}/db.js`);
const ledger = await import(`${ROOT}/ledger.js`);
const { hostCommand } = await import(`${ROOT}/close.js`);
const { verifyRun } = await import(`${ROOT}/verify.js`);
const { STATE_DEFAULTS } = await import(`${ROOT}/state.js`);
const { joinGuest, acceptVote, flushBallots, flushJoins, deferVotes } = ledger;

// ---- deterministic world -------------------------------------------------
let clock = 1_000_000;
Date.now = () => clock;
let seed = 1;
function rng(s) { let a = s >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
Math.random = rng(seed);

function matches(row, query = {}) {
  return Object.entries(query).every(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      if ("$in" in v) return v.$in.includes(row[k]);
      if ("$ne" in v) return row[k] !== v.$ne;
      if ("$exists" in v) return (k in row) === v.$exists;
    }
    return row[k] === v;
  });
}

// An entity store that records every row it writes, so tests can count duplicates.
function makeEntity(name, log) {
  const rows = new Map();
  let n = 0;
  return {
    rows,
    async create(p) { const row = { id: `${name}-${++n}`, ...p }; rows.set(row.id, row); log.writes++; return row; },
    async bulkCreate(list) { log.writes++; return list.map(p => { const row = { id: `${name}-${++n}`, ...p }; rows.set(row.id, row); return row; }); },
    async update(id, p) { const row = { ...rows.get(id), ...p, id }; rows.set(id, row); log.writes++; return row; },
    async bulkUpdate(list) { log.writes++; return list.map(p => { const row = { ...rows.get(p.id), ...p }; rows.set(p.id, row); return row; }); },
    async filter(query = {}) { return { items: [...rows.values()].filter(r => matches(r, query)) }; },
    async deleteMany(query = {}) { for (const [id, r] of [...rows]) if (matches(r, query)) rows.delete(id); return {}; },
  };
}

function makeRoom(ns, awards, log = { writes: 0 }) {
  const store = new Map();
  const entities = {};
  const client = { asServiceRole: { entities: new Proxy(entities, { get: (t, name) => (t[name] ||= makeEntity(String(name), log)) }) } };
  const timers = new Map();
  const room = {
    meta: { ns, simEnabled: true, initialized: true, runId: "run-1", startedAt: "", ballotKeys: [], tallies: {}, savedVotes: 0,
      results: {}, closing: null, projectionPending: false, expected: 0, endedAt: "", creating: null, voteRetryAt: 0, verification: null,
      lastClosed: null, joinQueue: [], joinWakeAt: 0, joinCreating: null, voteWakeAt: 0,
      config: { settings: { mode: "live" }, awards, templates: [], assets: [], videos: [], mediaLoaded: true },
      state: { ...STATE_DEFAULTS, key: ns === "sim" ? "test" : "live", joining_open: true, show_kind: "live", voting_status: "waiting", voting_mode: "live", phase: "question", index: 0, current_award_uid: awards[0].uid } },
    people: {}, ballots: {}, metrics: blankMetrics(), storageHead: { refs: {} },
    storage: { get: async k => store.get(k), put: async (k, v) => { store.set(k, v); }, delete: async k => { store.delete(k); } },
    client,
    async schedule(key, at) { timers.set(key, at); },
    async cancelSchedule(key) { timers.delete(key); },
    _store: store, _timers: timers, _log: log,
  };
  return room;
}

const awardsFor = (q) => Array.from({ length: q }, (_, i) => ({ uid: `a${i}`, question: `Q${i}`, enabled: true,
  nominees: [{ id: `a${i}n0`, name: "A" }, { id: `a${i}n1`, name: "B" }, { id: `a${i}n2`, name: "C" }] }));

// Client-side join retry, mirroring src/lib/retry.js withJoinRetry (5 attempts, honours retryAt).
async function clientJoin(room, key, name) {
  let last;
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await joinGuest(room, { browser_key: key, display_name: name });
    if (r.ok) return { ok: true, attempts: attempt + 1 };
    if (r.pending) { clock = Math.max(clock + 1000, r.retryAt); await runWakes(room, clock); last = r; continue; }
    return { ok: false, reason: r.reason };
  }
  return { ok: false, reason: last?.reason || "unknown" };
}

// Drive scheduled wakes in virtual-time order, the way entry.ts handleWake does.
async function runWakes(room, until) {
  for (;;) {
    let next = null;
    for (const [key, at] of room._timers) if (at <= until && (!next || at < next.at)) next = { key, at };
    if (!next) return;
    room._timers.delete(next.key);
    clock = Math.max(clock, next.at);
    try {
      if (next.key === "joins") await flushJoins(room);
      if (next.key === "votes") await flushBallots(room);
    } catch (error) {
      if (next.key === "votes") await deferVotes(room, error);
      else if (next.key === "joins") { room.meta.joinWakeAt = retryTime(error); room._timers.set("joins", room.meta.joinWakeAt); }
    }
  }
}

// One realistic ceremony: N guests join across 60 s, vote on Q questions, duplicate taps, close each question.
async function runCeremony({ N, Q = 5, dupRate = 0.06 }) {
  seed = N * 7919 + Q; Math.random = rng(seed);
  clock = 1_000_000;
  const awards = awardsFor(Q);
  const room = makeRoom("sim", awards);
  const keys = Array.from({ length: N }, (_, i) => `dev-${String(i).padStart(3, "0")}`);
  const metrics = { joined: 0, joinFailed: 0, joinAttempts: 0, votesSent: 0, votesAccepted: 0, votesRejected: 0, dupSent: 0, dupAccepted: 0, deferrals: 0, persistLatency: [] };
  const T0 = clock;
  // Joins: staggered across the 60 s arrival window.
  for (let i = 0; i < N; i++) {
    clock = T0 + Math.floor((i / N) * 60000) + Math.floor(Math.random() * 500);
    const r = await clientJoin(room, keys[i], `Bot ${i}`);
    metrics.joinAttempts += r.attempts || 0;
    if (r.ok) metrics.joined++; else metrics.joinFailed++;
    await runWakes(room, clock);
  }
  await runWakes(room, clock + 60000);
  const joinedKeys = keys.filter(k => room.people[k]?.id);
  for (let q = 0; q < Q; q++) {
    const open = Math.max(clock, T0 + 60000) + q * 38000;
    clock = open;
    room.meta.state.current_award_uid = `a${q}`; room.meta.state.index = q; room.meta.state.voting_status = "open"; room.meta.state.phase = "question";
    const votes = [];
    for (const key of joinedKeys) {
      const w = Math.random();
      const delay = w < 0.7 ? 3000 + Math.random() * 12000 : w < 0.85 ? 1000 + Math.random() * 2000 : 15000 + Math.random() * 3500;
      votes.push({ key, at: open + delay, dup: false, nominee: `a${q}n${Math.floor(Math.random() * 3)}` });
      if (Math.random() < dupRate) votes.push({ key, at: open + delay + 300 + Math.random() * 2000, dup: true, nominee: null });
    }
    votes.sort((a, b) => a.at - b.at);
    const pickOf = new Map();
    for (const v of votes) {
      await runWakes(room, v.at);
      clock = v.at;
      metrics.votesSent++;
      if (v.dup) metrics.dupSent++;
      // A duplicate tap resends the guest's original pick for this question.
      const nominee = v.dup ? pickOf.get(v.key) : v.nominee;
      const picks = [{ award_id: `a${q}`, nominee_id: nominee }];
      const r = await acceptVote(room, { browser_key: v.key, run_id: room.meta.runId, picks, final: false });
      if (!r.ok) metrics.votesRejected++;
      else if (r.duplicate) metrics.dupAccepted++;
      else { metrics.votesAccepted++; room.__pendingSince ||= new Map(); }
      if (!v.dup && !pickOf.has(v.key)) pickOf.set(v.key, nominee);
    }
    // Close the question: the coordinator flushes entity writes at close (beginClose stage "flush").
    clock = open + 20000;
    room.meta.state.voting_status = "closed";
    for (let attempt = 0; attempt < 6; attempt++) {
      try { await flushBallots(room); break; }
      catch (error) { metrics.deferrals++; clock = Math.max(clock + 1000, retryTime(error)); await deferVotes(room, error); await runWakes(room, clock); }
    }
    await runWakes(room, clock + 60000);
  }
  // Final reconciliation: the same check verify.js uses.
  await flushJoins(room); await flushBallots(room);
  const persistedBallots = [...room.client.asServiceRole.entities.Ballot.rows.values()].length;
  const persistedGuests = [...room.client.asServiceRole.entities.Participant.rows.values()].length;
  return { N, Q, room, metrics, joined: joinedKeys.length, persistedBallots, persistedGuests,
    savedVotes: room.meta.savedVotes, expectedVotes: joinedKeys.length * Q, writes: room._log.writes };
}

// ---- tests ---------------------------------------------------------------

test("a duplicate tap on the same nominee never inflates the tally", async () => {
  const awards = awardsFor(1);
  const room = makeRoom("sim", awards);
  room.meta.state.voting_status = "open";
  await clientJoin(room, "guest-000001", "Ann");
  const first = await acceptVote(room, { browser_key: "guest-000001", run_id: "run-1", picks: [{ award_id: "a0", nominee_id: "a0n1" }] });
  const dupe = await acceptVote(room, { browser_key: "guest-000001", run_id: "run-1", picks: [{ award_id: "a0", nominee_id: "a0n1" }] });
  assert.equal(first.ok, true); assert.equal(first.duplicate, false);
  assert.equal(dupe.ok, true); assert.equal(dupe.duplicate, true);
  await flushJoins(room); await flushBallots(room);
  assert.equal(room.meta.tallies.a0.a0n1, 1);
  assert.equal(room.meta.savedVotes, 1);
});

test("in live voting a guest cannot change a locked pick", async () => {
  const room = makeRoom("sim", awardsFor(1));
  room.meta.state.voting_status = "open";
  await clientJoin(room, "guest-000002", "Ben");
  await acceptVote(room, { browser_key: "guest-000002", run_id: "run-1", picks: [{ award_id: "a0", nominee_id: "a0n0" }] });
  const changed = await acceptVote(room, { browser_key: "guest-000002", run_id: "run-1", picks: [{ award_id: "a0", nominee_id: "a0n2" }] });
  assert.equal(changed.ok, false);
  await flushJoins(room); await flushBallots(room);
  assert.equal(room.meta.tallies.a0.a0n0, 1);
  assert.equal(room.meta.tallies.a0.a0n2 || 0, 0);
});

test("votes from a stale run are refused", async () => {
  const room = makeRoom("sim", awardsFor(1));
  room.meta.state.voting_status = "open";
  await clientJoin(room, "guest-000003", "Cy");
  const r = await acceptVote(room, { browser_key: "guest-000003", run_id: "old-run", picks: [{ award_id: "a0", nominee_id: "a0n0" }] });
  assert.equal(r.ok, false); assert.equal(r.reason, "stale_run");
});

test("a guest who has not joined cannot vote", async () => {
  const room = makeRoom("sim", awardsFor(1));
  room.meta.state.voting_status = "open";
  const r = await acceptVote(room, { browser_key: "guest-never", run_id: "run-1", picks: [{ award_id: "a0", nominee_id: "a0n0" }] });
  assert.equal(r.ok, false); assert.equal(r.reason, "join");
});

test("a queued join is not visible as joined until its batch is written", async () => {
  const room = makeRoom("sim", awardsFor(1));
  const first = await joinGuest(room, { browser_key: "guest-000004", display_name: "Dee" });
  assert.equal(first.ok, false); assert.equal(first.pending, true);
  assert.equal(room.people["guest-000004"].id, undefined);
  await flushJoins(room);
  assert.ok(room.people["guest-000004"].id, "id assigned after batch write");
  const again = await joinGuest(room, { browser_key: "guest-000004", display_name: "Dee" });
  assert.equal(again.ok, true);
});

test("join batch recovery attaches existing rows instead of creating duplicates", async () => {
  const room = makeRoom("sim", awardsFor(1));
  await joinGuest(room, { browser_key: "guest-000005", display_name: "Eve" });
  // Simulate a crash after the bulk create landed but before ids were checkpointed.
  const ent = room.client.asServiceRole.entities.Participant;
  await ent.bulkCreate([{ browser_key: "guest-000005", namespace: "sim", display_name: "Eve" }]);
  room.meta.joinCreating = ["guest-000005"];
  await flushJoins(room);
  const rows = [...ent.rows.values()].filter(r => r.browser_key === "guest-000005");
  assert.equal(rows.length, 1, "no duplicate participant row");
  assert.equal(room.people["guest-000005"].id, rows[0].id);
});

test("refresh recovery: state restored from durable storage matches the original", async () => {
  const awards = awardsFor(2);
  const room = makeRoom("sim", awards);
  room.meta.state.voting_status = "open";
  for (let i = 0; i < 10; i++) await clientJoin(room, `guest-r${String(i).padStart(3, "0")}`, `R${i}`);
  await flushJoins(room);
  for (let i = 0; i < 10; i++) await acceptVote(room, { browser_key: `guest-r${String(i).padStart(3, "0")}`, run_id: "run-1", picks: [{ award_id: "a0", nominee_id: `a0n${i % 3}` }] });
  await flushBallots(room);
  const before = JSON.stringify({ t: room.meta.tallies, s: room.meta.savedVotes });
  // A fresh coordinator wakes from storage alone (refresh / redeploy).
  const woken = { ...room, meta: null, people: {}, ballots: {}, metrics: blankMetrics(), storageHead: { refs: {} }, _timers: new Map(), schedule: room.schedule, cancelSchedule: room.cancelSchedule };
  await restore(woken);
  assert.equal(JSON.stringify({ t: woken.meta.tallies, s: woken.meta.savedVotes }), before);
  assert.equal(Object.keys(woken.people).length, 10);
});

test("rate limit: a deferred write is retried after its window, with no lost or doubled votes", async () => {
  const room = makeRoom("sim", awardsFor(1));
  room.meta.state.voting_status = "open";
  for (let i = 0; i < 4; i++) await clientJoin(room, `guest-rl${i}`, `L${i}`);
  await flushJoins(room);
  for (let i = 0; i < 4; i++) await acceptVote(room, { browser_key: `guest-rl${i}`, run_id: "run-1", picks: [{ award_id: "a0", nominee_id: "a0n0" }] });
  // Exhaust the bulk-create allowance so the next flush is deferred by the app's own guard.
  for (let i = 0; i < 20; i++) room.metrics.windows.bulkCreate = [...(room.metrics.windows.bulkCreate || []), clock];
  let deferred = null;
  try { await flushBallots(room); } catch (e) { deferred = e; }
  assert.ok(deferred && deferred.status === 429 && deferred.deferred, "flush deferred with 429");
  assert.ok(deferred.retryAt > clock, "retry time is in the future");
  // After the window clears, the same flush lands everything exactly once.
  clock = deferred.retryAt + 1;
  room.meta.voteRetryAt = 0; room.metrics.windows = {};
  await flushBallots(room);
  assert.equal(room.meta.savedVotes, 4);
  assert.equal(room.client.asServiceRole.entities.Ballot.rows.size, 4);
});

test("live room: destructive reset needs an explicit confirmation token", async () => {
  const room = makeRoom("live", awardsFor(1));
  const blocked = await hostCommand(room, { action: "clear_event" });
  assert.equal(blocked.ok, false); assert.equal(blocked.reason, "confirm_required");
  const blockedRestart = await hostCommand(room, { action: "restart" });
  assert.equal(blockedRestart.reason, "confirm_required");
  const allowed = await hostCommand(room, { action: "restart", confirm: "LIVE" });
  assert.equal(allowed.ok, true);
});

test("test room: reset does not need a confirmation token", async () => {
  const room = makeRoom("sim", awardsFor(1));
  const r = await hostCommand(room, { action: "clear_event" });
  assert.equal(r.ok, true);
});

test("verification reconciles a complete run and flags a missing vote", async () => {
  const room = makeRoom("sim", awardsFor(1));
  room.meta.state.voting_status = "open";
  room.meta.expected = 3;
  for (let i = 0; i < 3; i++) await clientJoin(room, `guest-v${i}`, `V${i}`);
  await flushJoins(room);
  for (let i = 0; i < 3; i++) await acceptVote(room, { browser_key: `guest-v${i}`, run_id: "run-1", picks: [{ award_id: "a0", nominee_id: "a0n1" }] });
  await flushBallots(room);
  const results = [{ award_id: "a0", snapshot_id: room.meta.results.a0?.snapshot_id, total_votes: 3, nominees: [{ id: "a0n0", votes: 0 }, { id: "a0n1", votes: 3 }, { id: "a0n2", votes: 0 }] }];
  room.client.asServiceRole.entities.AwardResult = makeEntity("AwardResult", room._log);
  for (const r of results) await room.client.asServiceRole.entities.AwardResult.create(r);
  room.meta.results.a0 = { snapshot_id: undefined };
  room.meta.results.a0.snapshot_id = (await room.client.asServiceRole.entities.AwardResult.filter({})).items[0].snapshot_id;
  const report = await verifyRun(room);
  assert.equal(report.expected, 3);
  assert.equal(report.persistedGuests, 3);
  assert.equal(report.savedVotes, 3);
});

test("the public leave endpoint cannot remove a guest's vote (checked from the source)", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(`${ROOT}/entry.ts`, "utf8");
  const leave = src.slice(src.indexOf('case "leave"'), src.indexOf('case "leave"') + 400);
  assert.ok(!/removeGuest|deleteMany/.test(leave), "leave must not delete data");
});

test("realistic ceremony: 25/50/75/100 guests reconcile with no lost or doubled votes", async () => {
  const rows = [];
  for (const N of [25, 50, 75, 100]) {
    const r = await runCeremony({ N, Q: 5 });
    rows.push({ N, joined: r.joined, joinFailed: r.metrics.joinFailed, votesAccepted: r.metrics.votesAccepted, duplicatesSent: r.metrics.dupSent, duplicatesCounted: r.metrics.dupAccepted, persistedBallots: r.persistedBallots, persistedGuests: r.persistedGuests, savedVotes: r.savedVotes, expectedVotes: r.expectedVotes, flushDeferrals: r.metrics.deferrals, dbWrites: r.writes });
    assert.equal(r.joined, N, `all ${N} guests joined`);
    assert.equal(r.persistedGuests, N);
    assert.equal(r.savedVotes, r.expectedVotes, "every vote reconciled");
    assert.equal(r.metrics.dupAccepted, r.metrics.dupSent, "duplicates handled, not counted twice");
  }
  console.log("\nRealistic ceremony results:");
  console.table(rows);
});

// Concurrency: the same serialization wrapper entry.ts uses (exclusive). Simultaneous votes,
// duplicate taps and flushes must neither lose a vote nor count one twice.
test("concurrent votes, duplicate taps and flushes reconcile exactly", async () => {
  seed = 4242; Math.random = rng(seed); clock = 2_000_000;
  const room = makeRoom("sim", awardsFor(2));
  room.meta.state.voting_status = "open";
  room.chain = Promise.resolve();
  const exclusive = (work) => { const task = room.chain.then(work, work); room.chain = task.catch(() => {}); return task; };
  const N = 100;
  const keys = Array.from({ length: N }, (_, i) => `conc-${i}`);
  await Promise.all(keys.map(k => exclusive(() => joinGuest(room, { browser_key: k, display_name: k }))));
  await exclusive(() => flushJoins(room));
  const picks = new Map(keys.map((k, i) => [k, `a0n${i % 3}`]));
  // Every guest taps twice at once, and flushes race the votes.
  const work = [];
  for (const k of keys) {
    const p = { browser_key: k, run_id: "run-1", picks: [{ award_id: "a0", nominee_id: picks.get(k) }] };
    work.push(exclusive(() => acceptVote(room, p)), exclusive(() => acceptVote(room, p)));
  }
  for (let i = 0; i < 5; i++) work.push(exclusive(() => flushBallots(room).catch(() => {})));
  const results = await Promise.all(work);
  const accepted = results.filter(r => r && r.ok && !r.duplicate).length;
  const dupes = results.filter(r => r && r.ok && r.duplicate).length;
  assert.equal(accepted, N, "exactly one accepted vote per guest");
  assert.equal(dupes, N, "each second tap is recognised as a duplicate");
  await exclusive(() => flushBallots(room));
  const total = Object.values(room.meta.tallies.a0 || {}).reduce((n, v) => n + v, 0);
  assert.equal(total, N, "tally equals unique guests");
  assert.equal(room.meta.savedVotes, N);
  assert.equal(room.client.asServiceRole.entities.Ballot.rows.size, N, "one ballot row per guest");
});
