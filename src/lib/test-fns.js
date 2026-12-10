import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import {
  applyHostAction,
  readBallotsCached,
  readPeopleCached,
  readPresence,
  readStateCached,
} from "@/lib/show-fns";
import { flushMetrics, forgetRun, peek } from "@/lib/metrics";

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
      readStateCached(base44, SIM),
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