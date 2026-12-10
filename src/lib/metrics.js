/**
 * Counters for the isolated test event.
 *
 * The numbers live in the server instance that served the request and are folded
 * into one TestRun row every few seconds, so a room spread over several server
 * instances still adds up to one honest total. Nothing here touches event data.
 */

const SIM = "sim";

const blank = () => ({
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
});

const INC = [
  "joins",
  "join_fail",
  "votes_ok",
  "votes_fail",
  "errors",
  "rate_limited",
  "conn_fail",
  "polls",
  "poll_fail",
  "vote_ms",
];

let bucket = blank();
let flushAt = 0;
let runId = "";

/** Test traffic only: the live event is never counted here. */
const isTest = (ns) => ns === SIM;

export function bump(ns, field, by = 1) {
  if (!isTest(ns)) return;
  if (field in bucket) bucket[field] += by;
}

export function noteVote(ns, ms, ok) {
  if (!isTest(ns)) return;
  if (ok) {
    bucket.votes_ok += 1;
    bucket.vote_ms += ms;
    bucket.vote_max_ms = Math.max(bucket.vote_max_ms, ms);
  } else {
    bucket.votes_fail += 1;
  }
}

export function noteError(ns, error) {
  if (!isTest(ns)) return;
  if (Number(error?.status) === 429) bucket.rate_limited += 1;
  else bucket.errors += 1;
}

/** What this instance is holding that has not reached the row yet. */
export function peek() {
  return { ...bucket };
}

async function findRunId(base44) {
  if (runId) return runId;
  const rows = await base44.entities.TestRun.filter({ run_key: "test" }, { limit: 5 });
  const list = Array.isArray(rows) ? rows : rows?.items || [];
  runId = list[0]?.id || "";
  return runId;
}

export function forgetRun() {
  runId = "";
}

/**
 * Folds this instance's counters into the run row. Called from the guest path
 * itself, so an instance that is busy flushes even when nobody has the admin
 * page open.
 */
export async function flushMetrics(base44, force = false) {
  const now = Date.now();
  if (!force && now - flushAt < 6000) return;
  const pending = bucket;
  if (!INC.some((key) => pending[key])) return;
  flushAt = now;

  const id = await findRunId(base44);
  if (!id) {
    // No run row yet: keep the counters and try again on a later pass, never on
    // every guest request.
    return;
  }

  bucket = blank();
  const inc = {};
  for (const key of INC) if (pending[key]) inc[key] = pending[key];

  try {
    await base44.entities.TestRun.updateMany(
      { id },
      {
        $inc: inc,
        $max: { vote_max_ms: pending.vote_max_ms },
        $set: { updated_at: new Date().toISOString() },
      },
    );
  } catch {
    // Nothing is lost: the counters go back and the next flush tries again.
    for (const key of INC) bucket[key] += pending[key];
    bucket.vote_max_ms = Math.max(bucket.vote_max_ms, pending.vote_max_ms);
    flushAt = 0;
  }
}