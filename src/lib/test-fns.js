import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import {
  applyHostAction,
  listAll,
  readAwardsCached,
  readBallotsCached,
  readPeopleCached,
  readPresence,
  readState,
} from "@/lib/show-fns";
import { showLineup, toPublicState } from "@/lib/showState";
import { flushMetrics, forgetRun, peek, resetMetrics, zeroCounters } from "@/lib/metrics";

const SIM = "sim";

function assertAdmin(context) {
  if (context.user?.role !== "admin") {
    setResponseStatus(403);
    throw Object.assign(new Error("Only event admins can do that"), { status: 403 });
  }
}

let runId = "";
let runAt = 0;

async function findRun(base44) {
  // The panel reads this every few seconds, so the row is remembered and read
  // by id instead of querying the table each time.
  if (runId && Date.now() - runAt < 10000) {
    try {
      return await base44.entities.TestRun.get(runId);
    } catch {
      runId = "";
    }
  }
  const result = await base44.entities.TestRun.filter({ run_key: "test" }, { limit: 5 });
  const list = Array.isArray(result) ? result : result?.items || [];
  runId = list[0]?.id || "";
  runAt = Date.now();
  return list[0] || null;
}

const ZERO = {
  joins: 0,
  join_fail: 0,
  votes_ok: 0,
  votes_fail: 0,
  errors: 0,
  rate_limited: 0,
  conn_fail: 0,
  polls: 0,
  poll_fail: 0,
  vote_ms: 0,
  vote_max_ms: 0,
};

/**
 * Wipes the test event and starts a fresh run: the same show logic as the party,
 * on its own state row and its own guest, ballot and result rows. Nothing here
 * can read or write a real guest, ballot or result.
 */
export const startTestEvent = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;

    await applyHostAction(base44, "clear_event", undefined, SIM);
    await applyHostAction(base44, "set_voting_mode", "live", SIM);
    await applyHostAction(base44, "set_joining", true, SIM);

    const now = new Date().toISOString();
    const payload = {
      run_key: "test",
      status: "running",
      started_at: now,
      ended_at: "",
      ...ZERO,
      updated_at: now,
    };
    const existing = await findRun(base44);
    const saved = existing
      ? await base44.entities.TestRun.update(existing.id, payload)
      : await base44.entities.TestRun.create(payload);
    forgetRun();

    return { ok: true, run: saved };
  });

/** Empties the test event again and marks the run finished. */
export const resetTestEvent = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;

    await applyHostAction(base44, "clear_event", undefined, SIM);
    await applyHostAction(base44, "end", undefined, SIM);

    const now = new Date().toISOString();
    const existing = await findRun(base44);
    if (existing) {
      await base44.entities.TestRun.update(existing.id, {
        status: "idle",
        ended_at: now,
        updated_at: now,
      });
    }
    forgetRun();
    return { ok: true };
  });

/** The host's own controls, pointed at the test event. */
export const testAction = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      action: z.enum([
        "start_live",
        "open_voting",
        "close_voting",
        "next",
        "restart",
        "end",
        "set_joining",
      ]),
      value: z.union([z.boolean(), z.string(), z.number()]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    return applyHostAction(
      context.getBase44().asServiceRole,
      data.action,
      data.value,
      SIM,
    );
  });

/**
 * The test event's own numbers. Counters live in each server instance and are
 * folded into the run row a few times a minute, so the panel shows one total
 * even when the load is spread over several instances.
 */
/** The panel's own numbers, remembered briefly so watching them costs nothing. */
const DIAG_TTL = 4000;
let diagCache = { at: 0, value: null };

/** What a rate-limit error is filed under, named the way the panel shows it. */
const LIMIT_LABELS = [
  ["lim_state", "Show state"],
  ["lim_people", "Participants"],
  ["lim_ballots", "Ballots"],
  ["lim_results", "Results"],
  ["lim_awards", "Lineup"],
  ["lim_settings", "Settings"],
  ["lim_media", "Stage media"],
  ["lim_join", "Joining"],
  ["lim_vote", "Votes"],
  ["lim_beat", "Heartbeats"],
  ["lim_run", "Diagnostics"],
];

export const getDiagnostics = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    // Reading the panel must never be part of the load it is measuring.
    if (diagCache.value && Date.now() - diagCache.at < DIAG_TTL) return diagCache.value;
    const base44 = context.getBase44().asServiceRole;

    await flushMetrics(base44);

    const [run, people, state, ballots] = await Promise.all([
      findRun(base44),
      readPeopleCached(base44, SIM),
      readState(base44, SIM),
      readBallotsCached(base44, SIM),
    ]);
    const presence = readPresence(people);
    const pending = peek();
    const row = run || {};
    const sum = (key) => (Number(row[key]) || 0) + (Number(pending[key]) || 0);
    const votesOk = sum("votes_ok");
    const voteMs = sum("vote_ms");

    // Counted the way the tally counts: one vote per device per question. A double
    // tap shows up in the attempts and never in the counted votes.
    const counted = new Set();
    const currentUid = state?.current_award_uid || "";
    let currentVotes = 0;
    for (const ballot of ballots) {
      const who = ballot.browser_key || ballot.id;
      for (const pick of ballot.picks || []) {
        if (!pick?.award_id) continue;
        const oneVote = `${who}::${pick.award_id}`;
        if (counted.has(oneVote)) continue;
        counted.add(oneVote);
        if (currentUid && pick.award_id === currentUid) currentVotes += 1;
      }
    }

    const value = {
      run: {
        status: row.status || "idle",
        startedAt: row.started_at || "",
        endedAt: row.ended_at || "",
        joins: sum("joins"),
        joinFail: sum("join_fail"),
        attempts: sum("attempts"),
        votesOk,
        votesFail: sum("votes_fail"),
        errors: sum("errors"),
        rateLimited: sum("rate_limited"),
        connFail: sum("conn_fail"),
        polls: sum("polls"),
        pollFail: sum("poll_fail"),
        avgMs: votesOk ? Math.round(voteMs / votesOk) : 0,
        maxMs: Math.max(Number(row.vote_max_ms) || 0, Number(pending.vote_max_ms) || 0),
        duplicates: sum("dup_attempts"),
      },
      // Which endpoint was refused, so a run can name the cause and not just count it.
      limits: LIMIT_LABELS.map(([key, label]) => ({ key, label, count: sum(key) })).filter(
        (item) => item.count > 0,
      ),
      active: presence.active,
      joined: presence.total,
      uniqueVotes: counted.size,
      currentVotes,
      state: {
        showKind: state?.show_kind === "live" ? "live" : "",
        votingStatus: state?.voting_status || "waiting",
        phase: state?.phase === "results" ? "results" : "question",
        index: Number(state?.index) || 0,
      },
    };
    diagCache = { at: Date.now(), value };
    return value;
  });

/* ------------------------------------------------------- browser load test */

/**
 * The virtual-guest harness runs in a browser, never on the server: it drives
 * the same public guest calls a phone makes, against the test namespace. These
 * endpoints only open the door (an admin toggle and a shareable token) and hand
 * the runner the test event's own state. No guest row is ever seeded here.
 */
const LOAD_ACTIONS = [
  "start_live",
  "open_voting",
  "close_voting",
  "next",
  "end",
  "restart",
  "clear_event",
  "set_joining",
];

const LOAD_ENUM = ["status", "verify", ...LOAD_ACTIONS];

/** A 36-character random secret for the tester link. */
function newToken() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

let runFreshAt = 0;
let runFreshValue = null;

/** The gate has to react to a Stop quickly, so this row is not read from the memo. */
async function readRunFresh(base44) {
  // A switched-off row is never served from the memo: switching the simulation on
  // has to be seen at once, and only a running test is worth caching.
  if (runFreshValue?.sim_enabled && Date.now() - runFreshAt < 3000) return runFreshValue;
  const result = await base44.entities.TestRun.filter({ run_key: "test" }, { limit: 5 });
  const list = Array.isArray(result) ? result : result?.items || [];
  runFreshValue = list[0] || null;
  runFreshAt = Date.now();
  return runFreshValue;
}

async function ensureRun(base44) {
  const existing = await readRunFresh(base44);
  if (existing) return existing;
  const now = new Date().toISOString();
  const created = await base44.entities.TestRun.create({
    run_key: "test",
    status: "idle",
    sim_enabled: false,
    updated_at: now,
  });
  runFreshValue = created;
  runFreshAt = Date.now();
  return created;
}

/**
 * Everything the virtual guests need: the test show, and the question on air.
 *
 * The show is read straight from its row. A short copy here is what let the runner
 * vote into a question it thought was still the last one, and stop two questions
 * into a 23-question show.
 */
async function loadStatus(base44) {
  const run = await readRunFresh(base44);
  const [state, awards, people] = await Promise.all([
    readState(base44, SIM),
    readAwardsCached(base44),
    readPeopleCached(base44, SIM),
  ]);
  const pub = toPublicState(state);
  const lineup = showLineup(awards);
  const award = lineup.find((item) => item.uid === pub.currentAwardUid) || lineup[pub.index] || null;

  const value = {
    ok: true,
    enabled: !!run?.sim_enabled,
    show: pub.showKind === "live",
    phase: pub.phase,
    index: pub.index,
    votingStatus: pub.votingStatus,
    total: lineup.length,
    award: award
      ? {
          uid: award.uid,
          nominees: (award.nominees || []).map((nominee) => ({
            id: nominee.id,
            name: nominee.name,
          })),
        }
      : null,
    active: readPresence(people).active,
  };
  return value;
}

/** Every counter back to zero, so a run reports only what that run did. */
async function resetRunCounters(base44, id) {
  resetMetrics();
  await base44.entities.TestRun.update(id, {
    ...zeroCounters(),
    vote_max_ms: 0,
    status: "running",
    started_at: new Date().toISOString(),
    ended_at: "",
    updated_at: new Date().toISOString(),
  });
  runFreshAt = 0;
  diagCache = { at: 0, value: null };
}

/**
 * The run checked against the table itself.
 *
 * The counters say what the server was asked to do. This reads the saved ballots
 * straight from the table — no cache, no buffer — and compares them with the
 * guests who are actually in the room, so a run cannot be reported as successful
 * while votes are missing or were only ever held in memory.
 */
async function verifyTest(base44) {
  // This instance's own counters go in first, so the row is the whole story.
  await flushMetrics(base44, true);
  const runRows = await base44.entities.TestRun.filter({ run_key: "test" }, { limit: 5 });
  const run = (Array.isArray(runRows) ? runRows : runRows?.items || [])[0] || null;

  // Read straight from the table: who is eligible is the question this check
  // answers, so a copy a few seconds old would misreport the room.
  const [people, awards] = await Promise.all([
    listAll(base44, "Participant", { namespace: SIM }, 1000),
    readAwardsCached(base44),
  ]);
  const raw = await base44.entities.Ballot.filter({ namespace: SIM }, { limit: 3000 });
  const ballots = Array.isArray(raw) ? raw : raw?.items || [];

  const voters = new Map();
  for (const ballot of ballots) {
    if (ballot.status !== "submitted") continue;
    const who = ballot.browser_key || ballot.id;
    for (const pick of ballot.picks || []) {
      if (!pick?.award_id) continue;
      if (!voters.has(pick.award_id)) voters.set(pick.award_id, new Set());
      voters.get(pick.award_id).add(who);
    }
  }

  const questions = showLineup(awards)
    .filter((award) => voters.has(award.uid))
    .map((award) => ({
      uid: award.uid,
      question: award.question,
      voters: voters.get(award.uid).size,
    }));

  const expected = new Set(people.map((row) => row.browser_key).filter(Boolean)).size;
  const complete = questions.filter((item) => item.voters === expected).length;
  const row = run || {};
  const failed = Number(row.votes_fail) || 0;
  const rateLimited = Number(row.rate_limited) || 0;

  return {
    ok: true,
    expected,
    questions,
    answered: questions.length,
    complete,
    ballots: ballots.length,
    savedVotes: questions.reduce((sum, item) => sum + item.voters, 0),
    server: {
      attempts: Number(row.attempts) || 0,
      votesOk: Number(row.votes_ok) || 0,
      votesFail: failed,
      rateLimited,
      errors: Number(row.errors) || 0,
      duplicates: Number(row.dup_attempts) || 0,
    },
    limits: LIMIT_LABELS.map(([key, label]) => ({
      key,
      label,
      count: Number(row[key]) || 0,
    })).filter((item) => item.count > 0),
    // Passed only when every question the room answered holds a saved ballot from
    // every guest, and nothing was refused or failed along the way.
    pass: questions.length > 0 && complete === questions.length && failed === 0 && rateLimited === 0,
  };
}

async function runLoadAction(base44, action) {
  if (action === "status") return loadStatus(base44);
  if (action === "verify") return verifyTest(base44);
  if (!LOAD_ACTIONS.includes(action)) return { ok: false, reason: "bad_action" };
  // The gate is checked on the server, so a page left open cannot keep running
  // once the host has switched the simulation off.
  const run = await readRunFresh(base44);
  if (!run?.sim_enabled) return { ok: false, reason: "disabled" };
  // A run's numbers belong to that run, so starting one clears the row first.
  if (action === "start_live") await resetRunCounters(base44, run.id);
  const result = await applyHostAction(
    base44,
    action,
    action === "set_joining" ? true : undefined,
    SIM,
  );
  diagCache = { at: 0, value: null };
  return result;
}

/** The admin page's own read: is the simulation allowed, and is there a link? */
export const getTestLink = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    const run = await readRunFresh(context.getBase44().asServiceRole);
    return {
      enabled: !!run?.sim_enabled,
      token: run?.link_token || "",
      expiresAt: run?.link_expires_at || "",
    };
  });

/** The one switch that lets any virtual guest run. Stopping also ends the test show. */
export const setSimEnabled = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ enabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const run = await ensureRun(base44);
    if (!data.enabled) await applyHostAction(base44, "end", undefined, SIM);
    const saved = await base44.entities.TestRun.update(run.id, {
      sim_enabled: data.enabled,
      updated_at: new Date().toISOString(),
    });
    runFreshAt = 0;
    return { ok: true, enabled: !!saved.sim_enabled };
  });

/** A fresh token, valid for twelve hours, replaced whenever one is asked for. */
export const createTestLink = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const run = await ensureRun(base44);
    const token = newToken();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    await base44.entities.TestRun.update(run.id, {
      link_token: token,
      link_expires_at: expiresAt,
      updated_at: new Date().toISOString(),
    });
    runFreshAt = 0;
    return { ok: true, token, expiresAt };
  });

/** The admin's own runner: drive the test show from this page. */
export const loadTestAction = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ action: z.enum(LOAD_ENUM) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    return runLoadAction(context.getBase44().asServiceRole, data.action);
  });

/** The shared tester's runner: same actions, opened by the link's token only. */
export const linkLoadTestAction = createServerFn({ method: "POST" })
  .validator(
    z.object({ token: z.string().min(8).max(120), action: z.enum(LOAD_ENUM) }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const run = await readRunFresh(base44);
    const valid =
      !!run &&
      run.link_token === data.token &&
      Date.parse(run.link_expires_at || "") > Date.now();
    if (!valid) return { ok: false, reason: "link" };
    return runLoadAction(base44, data.action);
  });

/** What the tester's page asks before it draws anything. */
export const checkTestLink = createServerFn({ method: "GET" })
  .validator(z.object({ token: z.string().min(8).max(120) }))
  .handler(async ({ data, context }) => {
    const run = await readRunFresh(context.getBase44().asServiceRole);
    const valid =
      !!run &&
      run.link_token === data.token &&
      Date.parse(run.link_expires_at || "") > Date.now();
    return {
      valid,
      enabled: valid && !!run?.sim_enabled,
      expiresAt: valid ? run?.link_expires_at || "" : "",
    };
  });