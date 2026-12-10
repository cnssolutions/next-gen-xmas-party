import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { normalizeSettings, DEFAULT_SETTINGS } from "@/lib/eventSettings";
import { newId, rows, sortAwards, sortResults, voteShares } from "@/lib/awards";
import {
  STATE_DEFAULTS,
  closesAtFor as closesAtForState,
  phaseElapsedMs,
  showLineup,
  toPublicState,
  votingWindowMs,
} from "@/lib/showState";
import { REVEAL_FILL_MS } from "@/lib/reveal";
import { bump, flushMetrics, noteError, noteLimit, noteVote } from "@/lib/metrics";

const STATE_KEY = "live";
const SETTINGS_KEY = "main";
const SIM = "sim";

/**
 * Two events share this code: the real one, and an isolated test event that runs
 * the same join, vote and show logic on its own rows. Every reader takes the
 * namespace it serves; "live" is the default so nothing changes for the party.
 */
const nsOf = (event) => (event === "test" ? SIM : "live");

function assertAdmin(context) {
  if (context.user?.role !== "admin") {
    setResponseStatus(403);
    throw Object.assign(new Error("Only event admins can do that"), { status: 403 });
  }
}

async function listAll(base44, entity, query = {}, limit = 1000) {
  const result = await base44.entities[entity].filter(query, { limit });
  return rows(result);
}

/**
 * Every read and write goes through here. When the app's own per-minute
 * allowance refuses a call, the refusal is filed against what was being fetched,
 * so a load test can name the endpoint instead of only counting failures.
 */
async function track(ns, key, call) {
  try {
    return await call();
  } catch (error) {
    if (Number(error?.status) === 429) noteLimit(ns, key);
    throw error;
  }
}

async function readSettings(base44) {
  const list = await listAll(base44, "EventSettings", { config_key: SETTINGS_KEY }, 5);
  return list[0] ? normalizeSettings({ ...DEFAULT_SETTINGS, ...list[0] }) : DEFAULT_SETTINGS;
}

const stateIds = { live: "", sim: "" };
const stateKeyOf = (ns) => (ns === SIM ? "test" : STATE_KEY);

async function readState(base44, ns = "live") {
  // The row's id never changes, so it is worth remembering: every poll after the
  // first is then a point read instead of a query, which keeps the room inside
  // its query allowance and lets the show state stay fresh. The live show and
  // the isolated test event each keep their own row.
  const known = stateIds[ns];
  if (known) {
    try {
      const record = await track(ns, "state", () => base44.entities.ShowState.get(known));
      if (record) return record;
    } catch (error) {
      if (error?.status !== 404) throw error;
      stateIds[ns] = "";
    }
  }
  const list = await track(ns, "state", () =>
    listAll(base44, "ShowState", { key: stateKeyOf(ns) }, 5),
  );
  stateIds[ns] = list[0]?.id || "";
  return list[0] || null;
}

async function ensureState(base44, ns = "live") {
  // Straight from the row: a transition must never act on another instance's
  // few-seconds-old copy of the show.
  const found = await readState(base44, ns);
  if (found) return found;
  return base44.entities.ShowState.create({ ...STATE_DEFAULTS, key: stateKeyOf(ns) });
}

async function readAwards(base44) {
  return sortAwards(await listAll(base44, "Award", {}, 200));
}

async function readResults(base44, ns = "live") {
  // A test run saves its own reveals, so the real show never sees them.
  return sortResults(await listAll(base44, "AwardResult", scopeOf(ns), 200));
}

const LIVE_QUERY = { namespace: { $ne: SIM } };
const SIM_QUERY = { namespace: SIM };

/** The rows that belong to one event: the party's, or the test event's. */
function scopeOf(ns) {
  return ns === SIM ? SIM_QUERY : LIVE_QUERY;
}

/* --------------------------------------------------------------- presence */

/** A device stays counted for this long after its last heartbeat. */
const ACTIVE_MS = 75000;
/** A welcome message only lives this long after the guest actually joined. */
const RECENT_MS = 90000;
/**
 * Every screen's poll lands on these caches, so a room full of phones costs one
 * read, not one per phone. The workspace allows only a small number of entity
 * calls per minute for the whole app, so these windows are deliberately generous:
 * a host tap still lands instantly, because it clears the caches itself.
 */
// Screens now learn about a change from the live socket, so these windows only
// decide how often a screen that asks anyway costs a database call. Every one of
// them is shared by the whole room, which is what keeps a full party inside the
// app's per-minute allowance.
const PUBLIC_TTL = 4000;
const STATE_TTL = 4000;
const PEOPLE_TTL = 8000;
const BALLOTS_TTL = 10000;
const AWARDS_TTL = 120000;
const BUNDLE_TTL = 8000;
const TEMPLATE_TTL = 120000;
const ASSET_TTL = 120000;
const VIDEOS_TTL = 120000;
const RESULTS_TTL = 15000;
const LINEUP_TTL = 60000;
const SETTINGS_TTL = 60000;
let lineupCache = { at: 0, value: null };
let settingsCache = { at: 0, value: null };
let awardsCache = { at: 0, value: null };
let templateCache = { at: 0, value: null };
let assetCache = { at: 0, value: null };
let bundleCache = { at: 0, value: null };
let videosCache = { at: 0, value: null };

/**
 * Room caches are held per event, so the test run can never warm the party's
 * numbers and the party can never warm the test's.
 */
function slot(map, ns) {
  let held = map.get(ns);
  if (!held) {
    held = { at: 0, value: null, promise: null };
    map.set(ns, held);
  }
  return held;
}

const publicCaches = new Map();
const stateCaches = new Map();
const ballotsCaches = new Map();
const peopleCaches = new Map();
const resultsCaches = new Map();

/**
 * One read per burst.
 *
 * Fifty phones ask for the room at the same instant. Without this, fifty callers
 * missed the same empty cache and became fifty database queries — which is what
 * pushed the ballot list past the app's per-minute allowance during a load test.
 * A caller that arrives while a read is already in the air now joins that read
 * instead of starting a second one, so a burst costs one query however many
 * phones are in it.
 *
 * A refusal is still recorded where it happened. When a copy exists it is served
 * rather than failing the guest's request: a ballot list a few seconds old is
 * still the room's truth, and the next read is the one that refreshes it.
 */
async function shared(map, ns, ttl, loader) {
  const held = slot(map, ns);
  if (held.value && Date.now() - held.at < ttl) return held.value;
  if (held.promise) return held.promise;
  held.promise = (async () => {
    try {
      const value = await loader();
      held.value = value;
      held.at = Date.now();
      return value;
    } catch (error) {
      if (held.value) return held.value;
      throw error;
    } finally {
      held.promise = null;
    }
  })();
  return held.promise;
}

/**
 * A row this instance just wrote goes into the room's shared copy, so the copy
 * stays exact without another read and no cache is thrown away mid-burst.
 */
function mergePeople(ns, row) {
  if (!row) return;
  const held = peopleCaches.get(ns);
  if (!held?.value) return;
  const key = row.browser_key || row.id;
  held.value = [...held.value.filter((item) => (item.browser_key || item.id) !== key), row];
  held.at = Date.now();
}

function mergeBallots(ns, entries) {
  const held = ballotsCaches.get(ns);
  if (!held?.value) return;
  const byKey = new Map(held.value.map((row) => [row.browser_key || row.id, row]));
  for (const entry of entries) {
    byKey.set(entry.key, {
      ...(byKey.get(entry.key) || { browser_key: entry.key }),
      picks: [...entry.picks].map(([award_id, nominee_id]) => ({ award_id, nominee_id })),
      status: entry.status,
    });
  }
  held.value = [...byKey.values()];
  held.at = Date.now();
}

function forgetCaches() {
  publicCaches.clear();
  stateCaches.clear();
  ballotsCaches.clear();
  peopleCaches.clear();
  resultsCaches.clear();
  lineupCache = { at: 0, value: null };
  awardsCache = { at: 0, value: null };
  bundleCache = { at: 0, value: null };
}

/** The questions and the saved reveals barely ever change while the show runs. */
async function readAwardsCached(base44) {
  if (awardsCache.value && Date.now() - awardsCache.at < AWARDS_TTL) return awardsCache.value;
  const list = await readAwards(base44);
  awardsCache = { at: Date.now(), value: list };
  return list;
}

async function readResultsCached(base44, ns = "live") {
  const held = slot(resultsCaches, ns);
  if (held.value && Date.now() - held.at < RESULTS_TTL) return held.value;
  const list = await track(ns, "results", () => readResults(base44, ns));
  held.at = Date.now();
  held.value = list;
  return list;
}

async function readStateCached(base44, ns = "live") {
  return shared(stateCaches, ns, STATE_TTL, () => readState(base44, ns));
}

/**
 * A room of phones is served by more than one server instance, and each keeps its
 * own short copy of the show. A host tap clears only the copy of the instance that
 * handled it, so the others go on serving the show as it was a moment ago. That is
 * why a question could be closed on one instance while another still had it open:
 * anything that must not act on a stale show reads the row itself.
 */
function cacheState(ns, value) {
  if (!value) return;
  const held = slot(stateCaches, ns);
  held.value = value;
  held.at = Date.now();
}

async function readLineup(base44) {
  if (lineupCache.value && Date.now() - lineupCache.at < LINEUP_TTL) return lineupCache.value;
  const lineup = showLineup(await readAwardsCached(base44));
  lineupCache = { at: Date.now(), value: lineup };
  return lineup;
}

async function readSettingsCached(base44) {
  if (settingsCache.value && Date.now() - settingsCache.at < SETTINGS_TTL) return settingsCache.value;
  const settings = await readSettings(base44);
  settingsCache = { at: Date.now(), value: settings };
  return settings;
}

/**
 * The room's ballots, read once and shared by every screen polling at once.
 * One row per device: a double tap can never put two rows on the table, so a
 * guest's vote is counted once however many times it was sent.
 */
async function readBallotsCached(base44, ns = "live") {
  const list = await shared(ballotsCaches, ns, BALLOTS_TTL, async () => {
    const raw = await track(ns, "ballots", () => listAll(base44, "Ballot", scopeOf(ns), 3000));
    const byDevice = new Map();
    for (const row of raw) {
      const key = row.browser_key || row.id;
      if (row.browser_key && row.id) ballotIds.set(voteId(ns, row.browser_key), row.id);
      const seen = byDevice.get(key);
      if (!seen || String(row.updated_date || "") >= String(seen.updated_date || "")) {
        byDevice.set(key, row);
      }
    }
    return [...byDevice.values()];
  });

  // A vote accepted a moment ago is already this guest's vote and already counts:
  // what the phone sees and what the tally counts are the same list.
  const pending = bufferedFor(ns);
  if (!pending.length) return list;
  const byKey = new Map(list.map((row) => [row.browser_key || row.id, row]));
  for (const entry of pending) {
    const picks = [...entry.picks].map(([award_id, nominee_id]) => ({ award_id, nominee_id }));
    byKey.set(entry.key, {
      ...(byKey.get(entry.key) || { browser_key: entry.key }),
      picks,
      status: entry.status,
    });
  }
  return [...byKey.values()];
}

/** The room's devices, same idea: one read serves the host, the screen and the guests. */
async function readPeopleCached(base44, ns = "live") {
  return shared(peopleCaches, ns, PEOPLE_TTL, () =>
    track(ns, "people", () => listAll(base44, "Participant", scopeOf(ns), 500)),
  );
}

/** Stage artwork and templates are edited in Admin, never during a show. */
async function readTemplatesCached(base44) {
  if (templateCache.value && Date.now() - templateCache.at < TEMPLATE_TTL) return templateCache.value;
  const list = await listAll(base44, "StageTemplate", {}, 20);
  templateCache = { at: Date.now(), value: list };
  return list;
}

async function readAssetsCached(base44) {
  if (assetCache.value && Date.now() - assetCache.at < ASSET_TTL) return assetCache.value;
  const list = await listAll(base44, "Asset", {}, 200);
  assetCache = { at: Date.now(), value: list };
  return list;
}

/** Background clips are uploaded in Admin, never during a show. */
async function readVideosCached(base44) {
  if (videosCache.value && Date.now() - videosCache.at < VIDEOS_TTL) return videosCache.value;
  const list = await listAll(base44, "BackgroundVideo", {}, 200);
  videosCache = { at: Date.now(), value: list };
  return list;
}

/**
 * In auto mode the question's own timer closes voting, so the deadline lives on
 * the server and every screen flips at the same instant instead of waiting for
 * the host page to notice. Manual mode leaves it to the host.
 */
function windowFor(settings) {
  return settings?.mode === "timer" ? votingWindowMs(settings) : 0;
}

function closesAtFor(pub, settings) {
  return closesAtForState(pub, windowFor(settings));
}

function effectiveState(pub, settings, now = Date.now()) {
  const closesAt = closesAtFor(pub, settings);
  if (closesAt && now >= closesAt) return { ...pub, votingStatus: "closed" };
  return pub;
}

const seenMs = (row) => {
  const value = Date.parse(row.last_seen || row.joined_at || "");
  return Number.isFinite(value) ? value : 0;
};

const joinedMs = (row) => {
  const value = Date.parse(row.joined_at || row.last_seen || "");
  return Number.isFinite(value) ? value : 0;
};

/** Active devices and the names worth welcoming, from one read of the table. */
function readPresence(list) {
  const cutoff = Date.now() - ACTIVE_MS;
  const byDevice = new Map();
  for (const row of list) {
    const key = row.browser_key || row.id;
    const held = byDevice.get(key);
    if (!held || seenMs(row) > seenMs(held)) byDevice.set(key, row);
  }
  const all = [...byDevice.values()];
  // A phone that reloaded without storage leaves a stale ghost under the same
  // name. Hide the ghost, but never merge two guests who are both here.
  const activeNames = new Set(
    all
      .filter((row) => seenMs(row) >= cutoff)
      .map((row) => String(row.display_name || "").trim().toLowerCase())
      .filter(Boolean),
  );
  const devices = all.filter(
    (row) =>
      seenMs(row) >= cutoff ||
      !activeNames.has(String(row.display_name || "").trim().toLowerCase()),
  );
  const active = devices.filter((row) => seenMs(row) >= cutoff);
  // A welcome message belongs to a guest who is here right now: it appears with
  // their count, and it disappears the moment they leave or their presence expires.
  const recent = active
    .filter((row) => joinedMs(row) >= Date.now() - RECENT_MS)
    .sort((a, b) => joinedMs(b) - joinedMs(a))
    .slice(0, 3)
    .map((row) => ({
      id: row.id,
      name: row.display_name || "A guest",
      at: row.joined_at || "",
    }));
  return { active: active.length, total: devices.length, recent, devices };
}

/**
 * Heartbeats are batched: one write covers every device that beat since the
 * last flush, so a room full of phones cannot flood the table.
 */
const beatKeys = new Set();
let beatFlushAt = 0;

async function flushBeats(base44, force = false) {
  if (!beatKeys.size) return;
  const now = Date.now();
  // One write covers the whole room, and the active window is 75s, so a slower
  // flush costs nothing and keeps the app well inside its write budget.
  if (!force && now - beatFlushAt < 8000) return;
  beatFlushAt = now;
  const entries = [...beatKeys].slice(0, 400);
  entries.forEach((entry) => beatKeys.delete(entry));
  // One write per event covers every device that beat since the last flush.
  const groups = new Map();
  for (const entry of entries) {
    const cut = entry.indexOf(":");
    const ns = entry.slice(0, cut);
    const key = entry.slice(cut + 1);
    if (!groups.has(ns)) groups.set(ns, []);
    groups.get(ns).push(key);
  }
  try {
    await Promise.all(
      [...groups].map(([ns, list]) =>
        track(ns, "beat", () =>
          base44.entities.Participant.updateMany(
            { ...scopeOf(ns), browser_key: { $in: list } },
            { $set: { last_seen: new Date().toISOString() } },
          ),
        ),
      ),
    );
  } catch {
    entries.forEach((entry) => beatKeys.add(entry));
  }
}

/* ------------------------------------------------------------ vote buffer */

/**
 * Votes are written in batches.
 *
 * The app allows a fixed number of database writes per minute, and 75 phones
 * tapping in the same few seconds is more than that allowance: one write per tap
 * would mean guests being refused at exactly the moment they are voting. Each
 * burst is gathered for a few hundred milliseconds and written with one bulk
 * call, so the room's taps can never outrun the allowance — and the reply to each
 * tap waits for that write, so a vote is never reported as counted before it is
 * actually on the table.
 */
const voteBuffer = new Map();
const ballotIds = new Map();
// How long a burst of taps is gathered before it is written: long enough that a
// room voting together costs one bulk call, short enough that nobody waits.
const VOTE_COALESCE_MS = 300;
const VOTE_BATCH_MAX = 400;
let voteDrain = null;
let voteGatherAt = 0;

const voteId = (ns, key) => `${ns}:${key}`;

function bufferVote(ns, key, picks, status) {
  const id = voteId(ns, key);
  const held = voteBuffer.get(id) || { ns, key, picks: new Map(), status, waiters: [] };
  for (const pick of picks) held.picks.set(pick.award_id, pick.nominee_id);
  held.status = status;
  // Settles only when this vote has been written, so the caller can tell a saved
  // vote from one that is merely waiting.
  const saved = new Promise((resolve, reject) => held.waiters.push({ resolve, reject }));
  voteBuffer.set(id, held);
  return saved;
}

/** Votes accepted but not yet written, for the event being read. */
function bufferedFor(ns) {
  const out = [];
  for (const entry of voteBuffer.values()) if (entry.ns === ns) out.push(entry);
  return out;
}

function forgetVotes(ns) {
  for (const [id, entry] of [...voteBuffer]) {
    if (!ns || entry.ns === ns) {
      voteBuffer.delete(id);
      ballotIds.delete(id);
      // Anyone waiting on a vote that is being thrown away is told so, rather
      // than left waiting for a write that will never happen.
      entry.waiters.splice(0).forEach((waiter) => waiter.reject(new Error("Vote discarded")));
    }
  }
}

/**
 * Writes every vote waiting for the room with one bulk call per event. A failure
 * puts them back, so nothing a guest was told was saved is ever silently lost.
 */
async function flushVotes(base44, force = false) {
  // A drain already running is shared: its loop keeps taking whatever is waiting,
  // so a tap that lands while a write is in the air is written by the same drain.
  if (voteDrain) return voteDrain;
  if (!voteBuffer.size) return;
  // The first tap of a burst opens the gathering window; the rest of the room
  // lands inside it, so a question costs one write however many guests answer.
  const due = voteGatherAt || Date.now() + VOTE_COALESCE_MS;
  const wait = force ? 0 : Math.max(0, due - Date.now());
  voteGatherAt = Date.now() + VOTE_COALESCE_MS;
  voteDrain = (async () => {
    try {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      while (voteBuffer.size) {
        const batch = [...voteBuffer.entries()].slice(0, VOTE_BATCH_MAX);
        batch.forEach(([id]) => voteBuffer.delete(id));
        await writeVotes(base44, batch);
      }
    } finally {
      voteDrain = null;
    }
  })();
  return voteDrain;
}

/** One bulk call per event. A failure puts the votes back and fails their callers. */
async function writeVotes(base44, batch) {
  const groups = new Map();
  for (const [, entry] of batch) {
    if (!groups.has(entry.ns)) groups.set(entry.ns, []);
    groups.get(entry.ns).push(entry);
  }

  try {
    for (const [ns, entries] of groups) {
      const creates = [];
      const updates = [];
      for (const entry of entries) {
        const payload = {
          browser_key: entry.key,
          namespace: ns,
          picks: [...entry.picks].map(([award_id, nominee_id]) => ({ award_id, nominee_id })),
          status: entry.status,
          submitted_at: new Date().toISOString(),
        };
        const known = ballotIds.get(voteId(ns, entry.key));
        if (known) updates.push({ id: known, ...payload });
        else creates.push(payload);
      }

      if (creates.length) {
        const made = await track(ns, "vote", () => base44.entities.Ballot.bulkCreate(creates));
        for (const row of rows(made)) {
          if (row?.browser_key) ballotIds.set(voteId(ns, row.browser_key), row.id);
        }
      }

      if (updates.length) {
        try {
          await track(ns, "vote", () => base44.entities.Ballot.bulkUpdate(updates));
        } catch (error) {
          if (Number(error?.status) === 429) throw error;
          // The row this instance remembered is gone (the room was cleared):
          // write these as new instead of retrying an id that no longer exists.
          const fresh = updates.map(({ id, ...rest }) => rest);
          const made = await track(ns, "vote", () => base44.entities.Ballot.bulkCreate(fresh));
          for (const row of rows(made)) {
            if (row?.browser_key) ballotIds.set(voteId(ns, row.browser_key), row.id);
          }
        }
      }

      // The room's shared copy now holds these votes, so no re-read is needed.
      mergeBallots(ns, entries);
    }
  } catch (error) {
    for (const [, entry] of batch) {
      const id = voteId(entry.ns, entry.key);
      if (!voteBuffer.has(id)) voteBuffer.set(id, entry);
      entry.waiters.splice(0).forEach((waiter) => waiter.reject(error));
    }
    throw error;
  }

  for (const [, entry] of batch) {
    entry.waiters.splice(0).forEach((waiter) => waiter.resolve(entry.status));
  }
}

const publicAward = (award) => ({
  uid: award.uid,
  question: award.question,
  nominees: (award.nominees || []).map((nominee) => ({ id: nominee.id, name: nominee.name })),
});

/* ------------------------------------------------------------ public bundle */

/** Everything the projector and the guest page need, in one round trip. */
export const getCeremonyBundle = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  // The projector re-reads this every time the show moves on, and each read used
  // to be six database queries. A two-second copy costs nothing and keeps a host
  // tapping through the ceremony well inside the room's query budget.
  if (bundleCache.value && Date.now() - bundleCache.at < BUNDLE_TTL) return bundleCache.value;

  const base44 = context.getBase44().asServiceRole;
  const [settings, awards, templates, assets, results, state, videos] = await Promise.all([
    readSettingsCached(base44),
    readAwardsCached(base44),
    readTemplatesCached(base44),
    readAssetsCached(base44),
    readResultsCached(base44),
    readStateCached(base44),
    readVideosCached(base44),
  ]);
  const value = {
    settings,
    awards: showLineup(awards),
    templates,
    assets,
    results,
    videos,
    state: toPublicState(state),
  };
  bundleCache = { at: Date.now(), value };
  return value;
});

/**
 * The light poll every screen runs: show state plus who is in the room right
 * now. One cached read serves every screen, and the clock is always fresh so
 * the music stays in sync.
 */
export const getShowState = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  const base44 = context.getBase44().asServiceRole;
  const value = await shared(publicCaches, "live", PUBLIC_TTL, async () => {
    const [record, people, settings] = await Promise.all([
      readStateCached(base44),
      readPeopleCached(base44),
      readSettingsCached(base44),
    ]);
    const pub = effectiveState(toPublicState(record), settings);
    const presence = readPresence(people);

    // How the room is doing on the question on air, so the big screen can show
    // "12 / 50 voted" instead of nothing at all.
    let votes = 0;
    if (pub.votingStatus !== "waiting") {
      const ballots = await readBallotsCached(base44);
      votes =
        pub.votingMode === "pre"
          ? ballots.filter((ballot) => ballot.status === "submitted").length
          : ballots.filter((ballot) =>
              (ballot.picks || []).some((pick) => pick.award_id === pub.currentAwardUid),
            ).length;
    }

    return {
      state: pub,
      presence: {
        active: presence.active,
        total: presence.total,
        recent: pub.welcomeMessages ? presence.recent : [],
      },
      participants: presence.active,
      recentJoins: pub.welcomeMessages ? presence.recent : [],
      votes,
      voters: presence.active,
      votingClosesAt: closesAtFor(pub, settings),
    };
  });
  return { ...value, serverNow: Date.now() };
});

/* ---------------------------------------------------------------- guest side */

/** A phone that joined here stays remembered, so a second tap costs no query. */
const joinMemo = new Map();
const JOIN_MEMO_MS = 15 * 60 * 1000;

function rememberJoin(row, ns) {
  if (!row?.browser_key) return;
  if (joinMemo.size > 800) joinMemo.clear();
  joinMemo.set(row.browser_key, { row, ns, at: Date.now() });
}

/**
 * Who this phone is, cheapest source first: the room's shared list, then what
 * this server instance just wrote, and only then one direct read — and only for
 * a phone that says it has already joined. A phone still on the join screen
 * therefore costs no query at all, however long the room takes to fill.
 */
async function findParticipant(base44, browserKey, ns, hint) {
  if (!browserKey) return null;
  const people = await readPeopleCached(base44, ns);
  const found = people.find((row) => row.browser_key === browserKey);
  if (found) return found;
  // A phone that says it has not joined is taken at its word: a guest who tapped
  // Leave is never pulled back in by what this instance remembers writing.
  if (!hint) return null;
  const memo = joinMemo.get(browserKey);
  if (memo && memo.ns === ns && Date.now() - memo.at < JOIN_MEMO_MS) return memo.row;
  const mine = await track(ns, "people", () =>
    listAll(base44, "Participant", { ...scopeOf(ns), browser_key: browserKey }, 3),
  );
  if (mine[0]) rememberJoin(mine[0], ns);
  return mine[0] || null;
}

/** Everything one guest phone needs to draw its current screen. */
async function buildGuestContext(base44, browserKey, ns = "live", fresh = false, hint = false) {
  // A change the phone was just pushed reads the state row directly, so the new
  // question can never be served from the short cache from just before it landed.
  const [state, settings] = await Promise.all([
    fresh ? readState(base44, ns) : readStateCached(base44, ns),
    readSettingsCached(base44),
  ]);
  const pub = effectiveState(toPublicState(state), settings);
  const base = {
    event: ns === SIM ? "test" : "live",
    started: pub.showKind === "live",
    joiningOpen: pub.joiningOpen,
    votingStatus: pub.votingStatus,
    votingMode: pub.votingMode,
    phase: pub.phase,
    welcomeMessages: pub.welcomeMessages,
    // The phone closes voting on its own clock when the question's timer runs out,
    // exactly as the server would, so the screen never waits for a poll.
    votingClosesAt: closesAtFor(pub, settings),
    // The phone keeps its own deadline from this window, so a question that
    // arrives over the socket is timed without asking the server.
    windowMs: windowFor(settings),
    serverNow: Date.now(),
  };

  const participant = await findParticipant(base44, browserKey, ns, hint);
  if (!participant) {
    // A phone on the join screen needs nothing else: no ballots, no questions.
    return {
      ...base,
      joined: false,
      name: "",
      currentAward: null,
      myPick: "",
      awards: [],
      lineup: [],
      myPicks: {},
      ballotStatus: "none",
    };
  }

  const ballots = await readBallotsCached(base44, ns);
  const ballot = ballots.find((row) => row.browser_key === browserKey) || null;
  const picks = new Map((ballot?.picks || []).map((pick) => [pick.award_id, pick.nominee_id]));

  // The lineup travels once, with the join. After that the phone draws every new
  // question from the show state it is already receiving, so a question change
  // costs no request at all.
  const lineup = (await readLineup(base44)).map(publicAward);

  let currentAward = null;
  let awards = [];
  if (pub.votingStatus === "open") {
    if (pub.votingMode === "live") {
      if (pub.phase === "question") {
        currentAward =
          lineup.find((item) => item.uid === pub.currentAwardUid) || lineup[pub.index] || null;
      }
    } else {
      awards = lineup;
    }
  }

  return {
    ...base,
    joined: true,
    name: participant.display_name || "",
    currentAward,
    myPick: currentAward ? picks.get(currentAward.uid) || "" : "",
    awards,
    lineup,
    myPicks: Object.fromEntries(picks),
    ballotStatus: ballot?.status || "none",
  };
}

/**
 * One join per device. Tapping twice, refreshing or reconnecting only refreshes
 * the name and the heartbeat, and the reply already carries the next screen so
 * a guest never sees an error after a join that worked.
 */
export const joinEvent = createServerFn({ method: "POST" })
  .validator(
    z.object({
      browser_key: z.string().min(6).max(80),
      display_name: z.string().trim().min(2).max(24),
      event: z.enum(["live", "test"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const ns = nsOf(data.event);
    try {
      const now = new Date().toISOString();
      const memo = joinMemo.get(data.browser_key);

      // A phone that taps twice, or retries a join that worked, updates the row
      // this server instance already wrote: no lookup, no second guest.
      if (memo && memo.ns === ns && Date.now() - memo.at < JOIN_MEMO_MS) {
        const updated = await base44.entities.Participant.update(memo.row.id, {
          display_name: data.display_name,
          last_seen: now,
        }).catch(() => null);
        const merged = { ...memo.row, ...(updated || {}), display_name: data.display_name };
        rememberJoin(merged, ns);
        mergePeople(ns, merged);
        bump(ns, "joins");
        return {
          ok: true,
          returning: true,
          context: await buildGuestContext(base44, data.browser_key, ns, true, true),
        };
      }

      const pub = toPublicState(await readStateCached(base44, ns));
      if (!pub.joiningOpen) {
        bump(ns, "join_fail");
        return { ok: false, reason: "closed" };
      }

      const created = await track(ns, "join", () =>
        base44.entities.Participant.create({
          browser_key: data.browser_key,
          display_name: data.display_name,
          namespace: ns,
          joined_at: now,
          last_seen: now,
        }),
      );
      rememberJoin(created, ns);
      mergePeople(ns, created);
      bump(ns, "joins");
      return {
        ok: true,
        joined: true,
        context: await buildGuestContext(base44, data.browser_key, ns, true, true),
      };
    } catch (error) {
      noteError(ns, error);
      throw error;
    }
  });

/** A guest renaming themselves before the show: one record, never a second one. */
export const renameGuest = createServerFn({ method: "POST" })
  .validator(
    z.object({
      browser_key: z.string().min(6).max(80),
      display_name: z.string().min(1).max(40),
      event: z.enum(["live", "test"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const name = data.display_name.trim().slice(0, 40);
    if (!name) return { ok: false, reason: "empty" };
    const base44 = context.getBase44().asServiceRole;
    const ns = nsOf(data.event);
    const row = await findParticipant(base44, data.browser_key, ns, true);
    if (!row) return { ok: false, reason: "not_joined" };
    await base44.entities.Participant.update(row.id, {
      display_name: name,
      last_seen: new Date().toISOString(),
    });
    const renamed = { ...row, display_name: name };
    rememberJoin(renamed, ns);
    mergePeople(ns, renamed);
    return { ok: true, context: await buildGuestContext(base44, data.browser_key, ns, true, true) };
  });

/** The guest's screen state. Called on changes and as a slow safety net. */
export const getGuestContext = createServerFn({ method: "GET" })
  .validator(
    z.object({
      browser_key: z.string().max(80),
      fresh: z.boolean().optional(),
      hint: z.boolean().optional(),
      event: z.enum(["live", "test"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const ns = nsOf(data.event);
    try {
      const result = await buildGuestContext(
        base44,
        data.browser_key,
        ns,
        data.fresh === true,
        data.hint === true,
      );
      if (result.joined && data.browser_key) beatKeys.add(`${ns}:${data.browser_key}`);
      await flushBeats(base44);
      // A vote still waiting for its batch lands on this pass, so a quiet room
      // never holds one in memory.
      await flushVotes(base44).catch(() => {});
      bump(ns, "polls");
      await flushMetrics(base44);
      return result;
    } catch (error) {
      noteError(ns, error);
      bump(ns, "poll_fail");
      throw error;
    }
  });

/** A heartbeat that never reads the table: the flush is shared by the room. */
export const presenceBeat = createServerFn({ method: "POST" })
  .validator(z.object({ browser_key: z.string().min(6).max(80), event: z.enum(["live", "test"]).optional() }))
  .handler(async ({ data, context }) => {
    beatKeys.add(`${nsOf(data.event)}:${data.browser_key}`);
    await flushBeats(context.getBase44().asServiceRole);
    return { ok: true };
  });

/**
 * A phone that lost the connection says so once. It touches nothing but the
 * test event's counters, so the diagnostics can tell a slow vote from a phone
 * that never reached the server at all.
 */
export const reportGuestIssue = createServerFn({ method: "POST" })
  .validator(z.object({ event: z.enum(["live", "test"]).optional() }))
  .handler(async ({ data }) => {
    bump(nsOf(data.event), "conn_fail");
    return { ok: true };
  });

export const submitBallot = createServerFn({ method: "POST" })
  .validator(
    z.object({
      browser_key: z.string().min(6).max(80),
      picks: z
        .array(z.object({ award_id: z.string().max(80), nominee_id: z.string().max(80) }))
        .max(80),
      final: z.boolean().optional(),
      event: z.enum(["live", "test"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const ns = nsOf(data.event);
    const startedAt = Date.now();
    // Every attempt is counted, whether it lands or not, so the panel can tell
    // how many taps the room made apart from how many votes were counted.
    bump(ns, "attempts");
    try {
    // A vote is the busiest call of the night, so it reads only what it must and
    // leans on the shared room caches for everything else: one query per vote.
    const [settings, lineup] = await Promise.all([
      readSettingsCached(base44),
      readLineup(base44),
    ]);
    // The shared copy, not a fresh read: a host tap clears it, so a closed vote is
    // seen at once, while a room of 75 voting costs no extra read per tap.
    let pub = effectiveState(toPublicState(await readStateCached(base44, ns)), settings);
    if (pub.votingStatus !== "open") {
      // The tap that opened this question may have landed on another server
      // instance, whose copy this one has not heard about yet. A guest is only
      // told "closed" once the row itself says so.
      const direct = await readState(base44, ns);
      cacheState(ns, direct);
      pub = effectiveState(toPublicState(direct), settings);
      if (pub.votingStatus !== "open") {
        noteVote(ns, Date.now() - startedAt, false);
        return { ok: false, reason: "closed" };
      }
    }

    const participant = await findParticipant(base44, data.browser_key, ns, true);
    if (!participant) {
      noteVote(ns, Date.now() - startedAt, false);
      return { ok: false, reason: "join" };
    }

    const ballots = await readBallotsCached(base44, ns);
    const allowed = new Map(
      lineup.map((award) => [
        award.uid,
        new Set((award.nominees || []).map((nominee) => nominee.id)),
      ]),
    );

    const ballot = ballots.find((row) => row.browser_key === data.browser_key) || null;
    const merged = new Map((ballot?.picks || []).map((pick) => [pick.award_id, pick.nominee_id]));
    const liveAwardUid =
      pub.currentAwardUid || lineup[pub.index]?.uid || "";

    let accepted = 0;
    let repeats = 0;
    for (const pick of data.picks) {
      const nominees = allowed.get(pick.award_id);
      if (!nominees || !nominees.has(pick.nominee_id)) continue;
      if (pub.votingMode === "live") {
        if (pub.phase !== "question") continue;
        if (pick.award_id !== liveAwardUid) continue;
      }
      if (merged.has(pick.award_id)) repeats += 1;
      merged.set(pick.award_id, pick.nominee_id);
      accepted += 1;
    }
    // A second tap for a question this device already answered is merged, never
    // counted twice. The count is what duplicate detection reads.
    if (repeats) bump(ns, "dup_attempts", repeats);

    if (!accepted && !ballot) {
      noteVote(ns, Date.now() - startedAt, false);
      return { ok: false, reason: "empty" };
    }

    const picks = [...merged].map(([award_id, nominee_id]) => ({ award_id, nominee_id }));
    const status = pub.votingMode === "live" ? "submitted" : data.final ? "submitted" : "draft";

    // The tap joins the room's next batch, and this reply waits for that write:
    // "confirmed" therefore means the vote is on the table, not in memory.
    const saved = bufferVote(ns, data.browser_key, picks, status);
    // Marked as handled before the write is attempted: a failed write rejects the
    // vote, and the catch below turns that into a plain answer for the guest.
    saved.catch(() => {});
    await flushVotes(base44);
    await saved;

    noteVote(ns, Date.now() - startedAt, true);
    return { ok: true, count: picks.length, status, saved: true };
    } catch (error) {
      noteError(ns, error);
      noteVote(ns, Date.now() - startedAt, false);
      // The guest is told what actually happened, with the status the server saw,
      // instead of an opaque failure the panel could only count.
      return {
        ok: false,
        reason: Number(error?.status) === 429 ? "busy" : "server",
        status: Number(error?.status) || 0,
      };
    }
  });

/* -------------------------------------------------------------- tally logic */

/**
 * The tally for one question. A device counts once per question however many
 * times it tapped, and a duplicate row left by a double submit cannot inflate
 * a result: the vote is idempotent at the point where it is counted.
 */
async function countPicks(base44, onlySubmitted, ns = "live") {
  const ballots = await readBallotsCached(base44, ns);
  const counts = new Map();
  const counted = new Set();
  for (const ballot of ballots) {
    if (onlySubmitted && ballot.status !== "submitted") continue;
    const who = ballot.browser_key || ballot.id;
    for (const pick of ballot.picks || []) {
      if (!pick?.award_id || !pick?.nominee_id) continue;
      const oneVote = `${who}::${pick.award_id}`;
      if (counted.has(oneVote)) continue;
      counted.add(oneVote);
      const key = `${pick.award_id}::${pick.nominee_id}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return counts;
}

function resultRows(awards, counts, snapshotId, ns = "live") {
  return awards.map((award, index) => {
    const nominees = voteShares(
      (award.nominees || []).map((nominee) => ({
        id: nominee.id,
        name: nominee.name,
        votes: counts.get(`${award.uid}::${nominee.id}`) || 0,
      })),
    );
    const total = nominees.reduce((sum, nominee) => sum + nominee.votes, 0);
    const max = nominees.reduce((best, nominee) => Math.max(best, nominee.votes), 0);
    const tie = total > 0 && nominees.filter((nominee) => nominee.votes === max).length > 1;
    return {
      namespace: ns,
      snapshot_id: snapshotId,
      award_id: award.uid,
      order: index,
      question: award.question,
      results_title: award.results_title || award.question,
      is_bonus: !!award.is_bonus,
      total_votes: total,
      tie,
      nominees,
    };
  });
}

/* ---------------------------------------------------------------- host side */

export const getHostSummary = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const [record, participants, ballots, awards, results, settings] = await Promise.all([
      // Every host action clears these caches, so the summary still reflects a
      // tap at once while a room full of screens costs one read.
      readStateCached(base44),
      readPeopleCached(base44),
      readBallotsCached(base44),
      readAwardsCached(base44),
      readResultsCached(base44),
      readSettingsCached(base44),
    ]);
    const pub = effectiveState(toPublicState(record), settings);
    const lineup = showLineup(awards);
    const currentUid = pub.currentAwardUid || lineup[pub.index]?.uid || "";
    const byKey = new Map(ballots.map((ballot) => [ballot.browser_key, ballot]));
    const presence = readPresence(participants);
    const cutoff = Date.now() - ACTIVE_MS;

    return {
      state: pub,
      serverNow: Date.now(),
      votingClosesAt: closesAtFor(pub, settings),
      presence,
      counts: {
        active: presence.active,
        joined: presence.total,
        complete: ballots.filter((ballot) => ballot.status === "submitted").length,
        current: ballots.filter((ballot) =>
          (ballot.picks || []).some((pick) => pick.award_id === currentUid),
        ).length,
      },
      participants: presence.devices
        .slice()
        .sort((a, b) => seenMs(b) - seenMs(a))
        .map((person) => ({
          id: person.id,
          name: person.display_name || "Guest",
          joinedAt: person.joined_at || "",
          active: seenMs(person) >= cutoff,
          status: byKey.get(person.browser_key)?.status || "not_started",
        })),
      lineup: lineup.map((award) => ({
        uid: award.uid,
        question: award.question,
        revealed: results.some((row) => row.award_id === award.uid),
      })),
      hasResults: results.length > 0,
    };
  });

export const hostAction = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      action: z.enum([
        "start_live",
        "open_voting",
        "close_voting",
        "reveal",
        "next",
        "back",
        "pause",
        "resume",
        "end",
        "restart",
        "set_joining",
        "set_voting_mode",
        "set_welcome_messages",
        "set_music_muted",
        "set_music_paused",
        "set_music_playing",
        "set_music_stopped",
        "remove_guest",
        "clear_guests",
        "clear_event",
        "play_egg",
      ]),
      value: z.union([z.boolean(), z.string(), z.number()]).optional(),
      event: z.enum(["live", "test"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    return applyHostAction(
      context.getBase44().asServiceRole,
      data.action,
      data.value,
      nsOf(data.event),
    );
  });

/**
 * The host's actions themselves, free of any auth so the exact same code can be
 * rehearsed and tested: the handler above only decides who may press the button.
 */
/**
 * Two taps can never be in flight at once for the same event: each action waits
 * for the one before it, so a transition can never interleave with another and
 * skip or repeat a question.
 */
const actionChains = new Map();

function serialize(ns, work) {
  const previous = actionChains.get(ns) || Promise.resolve();
  const next = previous.then(work, work);
  actionChains.set(
    ns,
    next.catch(() => {}),
  );
  return next;
}

const applyHostActionNow = (async (base44, action, value, ns = "live") => {
    const state = await ensureState(base44, ns);
    const current = toPublicState(state);
    const now = Date.now();
    const elapsed = phaseElapsedMs(current, now);
    // A host tap reads the questions from the shared cache: the action itself is
    // then a single write, so it cannot lose a race against the room's polls.
    const awards = await readAwardsCached(base44);
    const lineup = showLineup(awards);
    const patch = {};
    let message = "";

    switch (action) {
      case "start_live": {
        if (!lineup.length) return { ok: false, reason: "no_awards" };
        Object.assign(patch, {
          show_kind: "live",
          index: 0,
          phase: "question",
          paused: false,
          phase_started_at: now,
          phase_offset_ms: 0,
          current_award_uid: lineup[0]?.uid || "",
          // Starting the show opens the first question straight away.
          voting_status: current.votingMode === "pre" ? "closed" : "open",
        });
        message =
          current.votingMode === "pre"
            ? "Live ceremony started."
            : "Live ceremony started. Voting is open.";
        break;
      }
      case "open_voting": {
        if (!lineup.length) return { ok: false, reason: "no_awards" };
        if (current.votingMode === "live") {
          const award = lineup[Math.min(current.index, lineup.length - 1)];
          Object.assign(patch, {
            voting_status: "open",
            current_award_uid: award.uid,
            phase: "question",
            paused: false,
            phase_started_at: now,
            phase_offset_ms: 0,
          });
        } else {
          Object.assign(patch, { voting_status: "open" });
        }
        message = "Voting is open.";
        break;
      }
      case "close_voting": {
        if (current.votingMode === "live") {
          const award = lineup.find((item) => item.uid === current.currentAwardUid) || lineup[current.index];
          if (!award) return { ok: false, reason: "no_awards" };
          // Closing the same question twice must never tally it twice.
          if (
            current.votingStatus === "closed" &&
            current.currentAwardUid === award.uid &&
            current.snapshotId
          ) {
            return { ok: true, message: "Voting is already closed.", state: current };
          }
          // Every tap the room made is written before it is counted. If that write
          // still fails the votes stay in the buffer, and the tally below reads the
          // buffer too — so closing never discards a valid submission.
          await flushVotes(base44, true).catch((error) => noteError(ns, error));
          const counts = await countPicks(base44, false, ns);
          const snapshotId = newId();
          const rowsOut = resultRows([award], counts, snapshotId, ns);
          await base44.entities.AwardResult.deleteMany({ ...scopeOf(ns), award_id: award.uid });
          await base44.entities.AwardResult.bulkCreate(rowsOut);
          await flushVotes(base44, true).catch((error) => noteError(ns, error));
          Object.assign(patch, {
            voting_status: "closed",
            phase: "results",
            paused: false,
            phase_started_at: now,
            phase_offset_ms: 0,
            current_award_uid: award.uid,
            snapshot_id: snapshotId,
            closed_at: new Date().toISOString(),
          });
          message = "Voting closed. Results are revealing.";
        } else {
          await flushVotes(base44, true).catch((error) => noteError(ns, error));
          const counts = await countPicks(base44, true, ns);
          const snapshotId = newId();
          const rowsOut = resultRows(lineup, counts, snapshotId, ns);
          await base44.entities.AwardResult.deleteMany({
            ...scopeOf(ns),
            snapshot_id: { $exists: true },
          });
          if (rowsOut.length) await base44.entities.AwardResult.bulkCreate(rowsOut);
          Object.assign(patch, {
            voting_status: "closed",
            snapshot_id: snapshotId,
            closed_at: new Date().toISOString(),
            phase: "question",
          });
          message = `Pre-voting closed. ${rowsOut.length} results saved.`;
        }
        break;
      }
      case "reveal": {
        const award = lineup.find((item) => item.uid === current.currentAwardUid) || lineup[current.index];
        if (!award) return { ok: false, reason: "no_awards" };
        Object.assign(patch, {
          phase: "results",
          paused: false,
          phase_started_at: now,
          phase_offset_ms: 0,
          current_award_uid: award.uid,
        });
        message = "Revealing results.";
        break;
      }
      case "next":
      case "back": {
        if (!lineup.length) return { ok: false, reason: "no_awards" };
        const step = action === "next" ? 1 : -1;
        // The question on air decides where the show goes. A remembered index can
        // be a step behind after a slow tap, and stepping from it would skip or
        // repeat a question.
        const onAir = lineup.findIndex((item) => item.uid === current.currentAwardUid);
        const from = onAir >= 0 ? onAir : Math.min(current.index, lineup.length - 1);
        const index = Math.max(0, Math.min(lineup.length - 1, from + step));
        const award = lineup[index];
        Object.assign(patch, {
          index,
          phase: "question",
          paused: false,
          phase_started_at: now,
          phase_offset_ms: 0,
          current_award_uid: award?.uid || "",
          // A new question is immediately votable, so the room never waits on
          // a second tap and auto mode keeps moving.
          voting_status: current.votingMode === "live" ? "open" : "closed",
        });
        message =
          current.votingMode === "live"
            ? `Question ${index + 1} of ${lineup.length}. Voting is open.`
            : `Question ${index + 1} of ${lineup.length}.`;
        break;
      }
      case "pause": {
        Object.assign(patch, { paused: true, phase_offset_ms: elapsed });
        message = "Paused.";
        break;
      }
      case "resume": {
        Object.assign(patch, { paused: false, phase_started_at: now });
        message = "Running again.";
        break;
      }
      case "end": {
        Object.assign(patch, {
          show_kind: "",
          phase: "question",
          paused: false,
          phase_started_at: 0,
          phase_offset_ms: 0,
          index: 0,
          current_award_uid: "",
        });
        message = "Show ended.";
        break;
      }
      case "restart": {
        // Back to the beginning of the run: this run's votes and reveals go,
        // the room stays joined and ready to go again.
        forgetVotes(ns);
        await Promise.all([
          base44.entities.Ballot.deleteMany(scopeOf(ns)),
          base44.entities.AwardResult.deleteMany({ ...scopeOf(ns), snapshot_id: { $exists: true } }),
        ]);
        Object.assign(patch, {
          voting_status: "waiting",
          show_kind: "",
          phase: "question",
          paused: false,
          phase_started_at: 0,
          phase_offset_ms: 0,
          index: 0,
          current_award_uid: "",
          snapshot_id: "",
          closed_at: "",
        });
        message = "Game restarted. Guests are still in. Press Start when you’re ready.";
        break;
      }
      case "set_joining": {
        patch.joining_open = value === true;
        message = patch.joining_open ? "New guests can join." : "New joining is closed.";
        break;
      }
      case "set_voting_mode": {
        patch.voting_mode = value === "pre" ? "pre" : "live";
        patch.voting_status = "waiting";
        message = patch.voting_mode === "pre" ? "Pre-voting selected." : "Live voting selected.";
        break;
      }
      case "set_welcome_messages": {
        patch.welcome_messages = value === true;
        message = patch.welcome_messages ? "Welcome messages on." : "Welcome messages off.";
        break;
      }
      case "set_music_muted": {
        patch.music_muted = value === true;
        message = patch.music_muted ? "Music muted." : "Music unmuted.";
        break;
      }
      case "set_music_paused": {
        // Pause freezes the shared music clock, so every screen stops on the
        // same second and resumes from it, however long the pause lasts.
        if (value === true) {
          patch.music_stopped = false;
          if (!state.music_paused) {
            patch.music_paused = true;
            patch.music_paused_at = now;
          }
          message = "Music paused for everyone.";
        } else {
          if (state.music_paused) {
            const held = Math.max(0, now - (Number(state.music_paused_at) || now));
            patch.music_paused = false;
            patch.music_paused_at = 0;
            patch.music_shift_ms = (Number(state.music_shift_ms) || 0) + held;
          }
          message = "Music resumed for everyone.";
        }
        break;
      }
      case "set_music_playing": {
        // Play resumes from wherever the room left off, and clears a stop.
        if (state.music_paused) {
          const held = Math.max(0, now - (Number(state.music_paused_at) || now));
          patch.music_shift_ms = (Number(state.music_shift_ms) || 0) + held;
        }
        patch.music_paused = false;
        patch.music_paused_at = 0;
        patch.music_stopped = false;
        message = "Music playing for everyone.";
        break;
      }
      case "set_music_stopped": {
        // Stop is saved like pause, but the room stays silent until it is played.
        patch.music_stopped = value === true;
        if (value === true) {
          patch.music_paused = false;
          patch.music_paused_at = 0;
        }
        message = value === true ? "Music stopped for everyone." : "Music playing for everyone.";
        break;
      }
      case "remove_guest": {
        // One guest leaves: their name goes and the votes they cast in this run
        // go with it, so the room's totals never count someone who is not here.
        const id = typeof value === "string" ? value : "";
        if (!id) return { ok: false, reason: "no_guest" };
        const found = await listAll(base44, "Participant", { ...scopeOf(ns), id }, 1);
        const person = found[0];
        if (!person) return { ok: false, reason: "no_guest" };
        await base44.entities.Participant.delete(person.id);
        if (person.browser_key) {
          await base44.entities.Ballot.deleteMany({
            ...scopeOf(ns),
            browser_key: person.browser_key,
          });
        }
        message = `${person.display_name || "That guest"} was removed.`;
        break;
      }
      case "clear_guests": {
        // The whole room is emptied: names and this run's votes, nothing else.
        forgetVotes(ns);
        await Promise.all([
          base44.entities.Participant.deleteMany(scopeOf(ns)),
          base44.entities.Ballot.deleteMany(scopeOf(ns)),
        ]);
        message = "Guest list cleared.";
        break;
      }
      case "clear_event": {
        forgetVotes(ns);
        await Promise.all([
          base44.entities.Ballot.deleteMany(scopeOf(ns)),
          base44.entities.Participant.deleteMany(scopeOf(ns)),
          base44.entities.AwardResult.deleteMany({ ...scopeOf(ns), snapshot_id: { $exists: true } }),
        ]);
        Object.assign(patch, {
          voting_status: "waiting",
          show_kind: "",
          phase: "question",
          paused: false,
          phase_started_at: 0,
          phase_offset_ms: 0,
          index: 0,
          current_award_uid: "",
          snapshot_id: "",
          closed_at: "",
        });
        message = "Event data cleared.";
        break;
      }
      case "play_egg": {
        // A clip saved as "when I trigger it" plays for the moment the host is
        // on right now, and for no other question or moment.
        const award = lineup.find((item) => item.uid === current.currentAwardUid) || lineup[current.index];
        if (!award) return { ok: false, reason: "no_awards" };
        const onResults = current.phase === "results";
        const moment = onResults
          ? elapsed >= REVEAL_FILL_MS
            ? "winner"
            : "results"
          : "question";
        const assigned = (award.bg_videos || []).find(
          (entry) => entry.moment === moment && entry.video_id && entry.start === "manual",
        );
        if (!assigned) return { ok: false, reason: "no_egg" };
        patch.bg_cue = `${award.uid}|${moment}|${now}`;
        message = "Easter egg playing on the projector.";
        break;
      }
      default:
        break;
    }

    // A host-triggered clip belongs to the moment it was pressed in, so moving
    // to another question or phase clears it instead of replaying it later.
    if (patch.bg_cue === undefined && ("index" in patch || "phase" in patch || "show_kind" in patch)) {
      patch.bg_cue = "";
    }

    const updated = await base44.entities.ShowState.update(state.id, {
      ...patch,
      key: stateKeyOf(ns),
    });
    forgetCaches();
    // This instance now serves the show it just wrote, instead of waiting for the
    // next read to notice it.
    cacheState(ns, updated);
    return { ok: true, message, state: toPublicState(updated) };
  });

/** Every host action, one at a time per event. */
export const applyHostAction = (base44, action, value, ns = "live") =>
  serialize(ns, () => applyHostActionNow(base44, action, value, ns));

/* ------------------------------------------------------------------- media */

/** Admin changed the clip library: the next projector read sees it at once. */
export function forgetVideoCache() {
  videosCache = { at: 0, value: null };
  bundleCache = { at: 0, value: null };
}

/** Admin changed stage artwork or a template: the stage reads the new one. */
export function forgetMediaCaches() {
  templateCache = { at: 0, value: null };
  assetCache = { at: 0, value: null };
  bundleCache = { at: 0, value: null };
}

/** The studio, lineup and test-event screens share these readers and caches. */
export {
  forgetCaches,
  listAll,
  readAwards,
  readAwardsCached,
  readBallotsCached,
  readPeopleCached,
  readPresence,
  readState,
  readStateCached,
};