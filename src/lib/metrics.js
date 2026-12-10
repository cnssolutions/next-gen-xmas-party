/**
 * Counters for the isolated test event.
 *
 * The numbers live in the server instance that served the request and are folded
 * into one TestRun row every few seconds, so a room spread over several server
 * instances still adds up to one honest total. Nothing here touches event data.
 *
 * Every database call that comes back refused because the app hit its own
 * per-minute allowance is recorded against the thing that was being fetched, so
 * a load test can name the endpoint instead of only counting failures.
 */

const SIM = "sim";

/** The buckets a rate-limit error is filed under, one per kind of database call. */
const LIMIT_FIELDS = {
  state: "lim_state",
  people: "lim_people",
  ballots: "lim_ballots",
  results: "lim_results",
  awards: "lim_awards",
  settings: "lim_settings",
  media: "lim_media",
  join: "lim_join",
  vote: "lim_vote",
  beat: "lim_beat",
  run: "lim_run",
};

const LIMIT_KEYS = Object.keys(LIMIT_FIELDS);

const blank = () => ({
  joins: 0,
  join_fail: 0,
  attempts: 0,
  votes_ok: 0,
  votes_fail: 0,
  dup_attempts: 0,
  errors: 0,
  rate_limited: 0,
  conn_fail: 0,
  polls: 0,
  poll_fail: 0,
  vote_ms: 0,
  ...Object.fromEntries(LIMIT_KEYS.map((key) => [LIMIT_FIELDS[key], 0])),
});

const INC = Object.keys(blank());

/** Every counter at zero, so a run can start a count that is only its own. */
export function zeroCounters() {
  return blank();
}

/**
 * A new run starts its own count. Counters are deltas held by this instance and
 * added into the row, so anything left over from an earlier run would otherwise
 * be reported as part of the next one — which is how a run of 50 guests could
 * show more vote attempts than it ever sent.
 */
export function resetMetrics() {
  bucket = blank();
  maxMs = 0;
  flushAt = 0;
  runId = "";
}

let bucket = blank();
let maxMs = 0;
let flushAt = 0;
let runId = "";

/** Test traffic only: the live event is never counted here. */
const isTest = (ns) => ns === SIM;

export function bump(ns, field, by = 1) {
  if (!isTest(ns)) return;
  if (field in bucket) bucket[field] += by;
}

/**
 * One database call came back as a 429. The label says what was being fetched,
 * so the panel can point at the endpoint instead of a bare total.
 */
export function noteLimit(ns, key) {
  if (!isTest(ns)) return;
  bucket.rate_limited += 1;
  bucket[LIMIT_FIELDS[key] || LIMIT_FIELDS.run] += 1;
}

export function noteVote(ns, ms, ok) {
  if (!isTest(ns)) return;
  if (ok) {
    bucket.votes_ok += 1;
    bucket.vote_ms += ms;
    maxMs = Math.max(maxMs, ms);
  } else {
    bucket.votes_fail += 1;
  }
}

/**
 * A failed request. A 429 is filed by noteLimit at the call that was refused, so
 * it is not counted twice here.
 */
export function noteError(ns, error) {
  if (!isTest(ns)) return;
  if (Number(error?.status) === 429) return;
  bucket.errors += 1;
}

/** What this instance is holding that has not reached the row yet. */
export function peek() {
  return { ...bucket, vote_max_ms: maxMs };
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
  // One write carries every counter, so this stays well inside the app's write
  // allowance however many phones are on the page.
  if (!force && now - flushAt < 10000) return;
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
  const pendingMax = maxMs;
  maxMs = 0;
  const inc = {};
  for (const key of INC) if (pending[key]) inc[key] = pending[key];

  try {
    await base44.entities.TestRun.updateMany(
      { id },
      {
        $inc: inc,
        $max: { vote_max_ms: pendingMax },
        $set: { updated_at: new Date().toISOString() },
      },
    );
  } catch {
    // Nothing is lost: the counters go back and the next flush tries again.
    for (const key of INC) bucket[key] += pending[key];
    maxMs = Math.max(maxMs, pendingMax);
    flushAt = 0;
  }
}