import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { normalizeSettings, DEFAULT_SETTINGS } from "@/lib/eventSettings";
import { newId, rows, sortAwards, sortResults, voteShares } from "@/lib/awards";
import { phaseElapsedMs, showLineup } from "@/lib/showState";
import { REVEAL_FILL_MS } from "@/lib/reveal";

const STATE_KEY = "live";
const SETTINGS_KEY = "main";
const SIM = "sim";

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

async function readSettings(base44) {
  const list = await listAll(base44, "EventSettings", { config_key: SETTINGS_KEY }, 5);
  return list[0] ? normalizeSettings({ ...DEFAULT_SETTINGS, ...list[0] }) : DEFAULT_SETTINGS;
}

async function readState(base44) {
  // The row's id never changes, so it is worth remembering: every poll after the
  // first is then a point read instead of a query, which keeps the room inside
  // its query allowance and lets the show state stay fresh.
  if (stateIdCache) {
    try {
      const record = await base44.entities.ShowState.get(stateIdCache);
      if (record) return record;
    } catch (error) {
      if (error?.status !== 404) throw error;
      stateIdCache = "";
    }
  }
  const list = await listAll(base44, "ShowState", { key: STATE_KEY }, 5);
  stateIdCache = list[0]?.id || "";
  return list[0] || null;
}

let stateIdCache = "";

const STATE_DEFAULTS = {
  key: STATE_KEY,
  voting_status: "waiting",
  voting_mode: "live",
  joining_open: true,
  welcome_messages: true,
  show_kind: "",
  phase: "question",
  index: 0,
  current_award_uid: "",
  paused: false,
  phase_started_at: 0,
  phase_offset_ms: 0,
  music_muted: false,
  music_paused: false,
  music_stopped: false,
  music_paused_at: 0,
  music_shift_ms: 0,
  snapshot_id: "",
  bg_cue: "",
};

async function ensureState(base44) {
  const found = await readStateCached(base44);
  if (found) return found;
  return base44.entities.ShowState.create(STATE_DEFAULTS);
}

/** The show state as every screen sees it. No ballots, no names, no picks. */
function toPublicState(record) {
  const s = { ...STATE_DEFAULTS, ...(record || {}) };
  return {
    votingStatus: ["waiting", "open", "closed"].includes(s.voting_status) ? s.voting_status : "waiting",
    votingMode: s.voting_mode === "pre" ? "pre" : "live",
    joiningOpen: s.joining_open !== false,
    welcomeMessages: s.welcome_messages !== false,
    showKind: s.show_kind === "live" ? "live" : "",
    phase: s.phase === "results" ? "results" : "question",
    index: Number(s.index) || 0,
    currentAwardUid: s.current_award_uid || "",
    paused: !!s.paused,
    phaseStartedAt: Number(s.phase_started_at) || 0,
    phaseOffsetMs: Number(s.phase_offset_ms) || 0,
    snapshotId: s.snapshot_id || "",
    bgCue: s.bg_cue || "",
    musicMuted: !!s.music_muted,
    musicPaused: !!s.music_paused,
    musicStopped: !!s.music_stopped,
    musicPausedAt: Number(s.music_paused_at) || 0,
    musicShiftMs: Number(s.music_shift_ms) || 0,
  };
}

async function readAwards(base44) {
  return sortAwards(await listAll(base44, "Award", {}, 200));
}

async function readResults(base44) {
  return sortResults(await listAll(base44, "AwardResult", {}, 200));
}

const LIVE_QUERY = { namespace: { $ne: SIM } };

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
const PUBLIC_TTL = 1200;
const STATE_TTL = 800;
const PEOPLE_TTL = 5000;
const BALLOTS_TTL = 3500;
const AWARDS_TTL = 120000;
const BUNDLE_TTL = 2000;
const TEMPLATE_TTL = 120000;
const ASSET_TTL = 120000;
const VIDEOS_TTL = 120000;
const RESULTS_TTL = 4000;
const LINEUP_TTL = 60000;
const SETTINGS_TTL = 60000;
let publicCache = { at: 0, value: null };
let stateCache = { at: 0, value: null };
let lineupCache = { at: 0, value: null };
let settingsCache = { at: 0, value: null };
let ballotsCache = { at: 0, value: null };
let peopleCache = { at: 0, value: null };
let awardsCache = { at: 0, value: null };
let resultsCache = { at: 0, value: null };
let templateCache = { at: 0, value: null };
let assetCache = { at: 0, value: null };
let bundleCache = { at: 0, value: null };
let videosCache = { at: 0, value: null };

function forgetCaches() {
  publicCache = { at: 0, value: null };
  stateCache = { at: 0, value: null };
  lineupCache = { at: 0, value: null };
  ballotsCache = { at: 0, value: null };
  peopleCache = { at: 0, value: null };
  awardsCache = { at: 0, value: null };
  resultsCache = { at: 0, value: null };
  bundleCache = { at: 0, value: null };
}

/** The questions and the saved reveals barely ever change while the show runs. */
async function readAwardsCached(base44) {
  if (awardsCache.value && Date.now() - awardsCache.at < AWARDS_TTL) return awardsCache.value;
  const list = await readAwards(base44);
  awardsCache = { at: Date.now(), value: list };
  return list;
}

async function readResultsCached(base44) {
  if (resultsCache.value && Date.now() - resultsCache.at < RESULTS_TTL) return resultsCache.value;
  const list = await readResults(base44);
  resultsCache = { at: Date.now(), value: list };
  return list;
}

async function readStateCached(base44) {
  if (stateCache.value && Date.now() - stateCache.at < STATE_TTL) return stateCache.value;
  const record = await readState(base44);
  stateCache = { at: Date.now(), value: record };
  return record;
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

/** The room's ballots, read once and shared by every screen polling at once. */
async function readBallotsCached(base44) {
  if (ballotsCache.value && Date.now() - ballotsCache.at < BALLOTS_TTL) return ballotsCache.value;
  const list = await listAll(base44, "Ballot", LIVE_QUERY, 3000);
  ballotsCache = { at: Date.now(), value: list };
  return list;
}

/** The room's devices, same idea: one read serves the host, the screen and the guests. */
async function readPeopleCached(base44) {
  if (peopleCache.value && Date.now() - peopleCache.at < PEOPLE_TTL) return peopleCache.value;
  const list = await listAll(base44, "Participant", LIVE_QUERY, 500);
  peopleCache = { at: Date.now(), value: list };
  return list;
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
function votingWindowMs(settings) {
  return Math.max(3, Number(settings?.t_nominees) || 7) * 1000;
}

function closesAtFor(pub, settings) {
  if (!settings || settings.mode !== "timer") return 0;
  if (pub.paused) return 0;
  if (pub.votingStatus !== "open" || pub.showKind !== "live" || pub.phase !== "question") return 0;
  const started = Number(pub.phaseStartedAt) || 0;
  if (!started) return 0;
  return started + votingWindowMs(settings) - (Number(pub.phaseOffsetMs) || 0);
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
  const keys = [...beatKeys].slice(0, 400);
  keys.forEach((key) => beatKeys.delete(key));
  try {
    await base44.entities.Participant.updateMany(
      { namespace: "live", browser_key: { $in: keys } },
      { $set: { last_seen: new Date().toISOString() } },
    );
  } catch {
    keys.forEach((key) => beatKeys.add(key));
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
  const cached = publicCache.value;
  if (cached && Date.now() - publicCache.at < PUBLIC_TTL) {
    return { ...cached, serverNow: Date.now() };
  }

  const base44 = context.getBase44().asServiceRole;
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

  const value = {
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
  publicCache = { at: Date.now(), value };
  return { ...value, serverNow: Date.now() };
});

/* ---------------------------------------------------------------- guest side */

/** Everything one guest phone needs to draw its current screen. */
async function buildGuestContext(base44, browserKey, fresh = false) {
  // A change the phone was just pushed reads the state row directly, so the new
  // question can never be served from the short cache from just before it landed.
  const [state, settings] = await Promise.all([
    fresh ? readState(base44) : readStateCached(base44),
    readSettingsCached(base44),
  ]);
  const pub = effectiveState(toPublicState(state), settings);
  // The room's rows are read once for everyone, so a full room of phones does
  // not each cost a database read.
  const [people, ballots] = await Promise.all([
    readPeopleCached(base44),
    readBallotsCached(base44),
  ]);
  // The room's list is shared and a few seconds old, so a guest who has just
  // joined or just reloaded can be missing from it. Their own row is worth one
  // direct read: otherwise a guest who is still at the party is sent back to the
  // name form, which is what made a phone need a refresh and a re-join.
  let participant = browserKey
    ? people.find((row) => row.browser_key === browserKey) || null
    : null;
  if (!participant && browserKey) {
    const mine = await listAll(base44, "Participant", { ...LIVE_QUERY, browser_key: browserKey }, 3);
    participant = mine[0] || null;
  }
  const ballot = participant
    ? ballots.find((row) => row.browser_key === browserKey) || null
    : null;
  const picks = new Map((ballot?.picks || []).map((pick) => [pick.award_id, pick.nominee_id]));

  let currentAward = null;
  let awards = [];
  if (participant && pub.votingStatus === "open") {
    const lineup = await readLineup(base44);
    if (pub.votingMode === "live") {
      if (pub.phase === "question") {
        const award = lineup.find((item) => item.uid === pub.currentAwardUid) || lineup[pub.index];
        currentAward = award ? publicAward(award) : null;
      }
    } else {
      awards = lineup.map(publicAward);
    }
  }

  return {
    joined: !!participant,
    name: participant?.display_name || "",
    started: pub.showKind === "live",
    joiningOpen: pub.joiningOpen,
    votingStatus: pub.votingStatus,
    votingMode: pub.votingMode,
    phase: pub.phase,
    welcomeMessages: pub.welcomeMessages,
    currentAward,
    myPick: currentAward ? picks.get(currentAward.uid) || "" : "",
    awards,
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
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const pub = toPublicState(await readStateCached(base44));
    const found = await listAll(
      base44,
      "Participant",
      { ...LIVE_QUERY, browser_key: data.browser_key },
      5,
    );
    const now = new Date().toISOString();

    if (found.length) {
      const [keep, ...duplicates] = found;
      if (duplicates.length) {
        await Promise.all(duplicates.map((row) => base44.entities.Participant.delete(row.id)));
      }
      await base44.entities.Participant.update(keep.id, {
        display_name: data.display_name,
        last_seen: now,
      });
      peopleCache = { at: 0, value: null };
      publicCache = { at: 0, value: null };
      return {
        ok: true,
        returning: true,
        context: await buildGuestContext(base44, data.browser_key),
      };
    }

    if (!pub.joiningOpen) return { ok: false, reason: "closed" };

    await base44.entities.Participant.create({
      browser_key: data.browser_key,
      display_name: data.display_name,
      namespace: "live",
      joined_at: now,
      last_seen: now,
    });
    peopleCache = { at: 0, value: null };
    publicCache = { at: 0, value: null };
    return { ok: true, joined: true, context: await buildGuestContext(base44, data.browser_key) };
  });

/** A guest renaming themselves before the show: one record, never a second one. */
export const renameGuest = createServerFn({ method: "POST" })
  .validator(
    z.object({
      browser_key: z.string().min(6).max(80),
      display_name: z.string().min(1).max(40),
    }),
  )
  .handler(async ({ data, context }) => {
    const name = data.display_name.trim().slice(0, 40);
    if (!name) return { ok: false, reason: "empty" };
    const base44 = context.getBase44().asServiceRole;
    const rows = await listAll(base44, "Participant", { ...LIVE_QUERY, browser_key: data.browser_key }, 3);
    const row = rows[0];
    if (!row) return { ok: false, reason: "not_joined" };
    await base44.entities.Participant.update(row.id, {
      display_name: name,
      last_seen: new Date().toISOString(),
    });
    peopleCache = { at: 0, value: null };
    publicCache = { at: 0, value: null };
    return { ok: true, context: await buildGuestContext(base44, data.browser_key) };
  });

/** The guest's screen state. Called on changes and as a slow safety net. */
export const getGuestContext = createServerFn({ method: "GET" })
  .validator(z.object({ browser_key: z.string().max(80), fresh: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const result = await buildGuestContext(base44, data.browser_key, data.fresh === true);
    if (result.joined && data.browser_key) beatKeys.add(data.browser_key);
    await flushBeats(base44);
    return result;
  });

/** A heartbeat that never reads the table: the flush is shared by the room. */
export const presenceBeat = createServerFn({ method: "POST" })
  .validator(z.object({ browser_key: z.string().min(6).max(80) }))
  .handler(async ({ data, context }) => {
    beatKeys.add(data.browser_key);
    await flushBeats(context.getBase44().asServiceRole);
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
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    // A vote is the busiest call of the night, so it reads only what it must and
    // leans on the shared room caches for everything else: one query per vote.
    const [settings, people, ballots, lineup] = await Promise.all([
      readSettingsCached(base44),
      readPeopleCached(base44),
      readBallotsCached(base44),
      readLineup(base44),
    ]);
    const pub = effectiveState(toPublicState(await readState(base44)), settings);
    if (pub.votingStatus !== "open") return { ok: false, reason: "closed" };

    const participant = people.find((row) => row.browser_key === data.browser_key) || null;
    if (!participant) return { ok: false, reason: "join" };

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
    for (const pick of data.picks) {
      const nominees = allowed.get(pick.award_id);
      if (!nominees || !nominees.has(pick.nominee_id)) continue;
      if (pub.votingMode === "live") {
        if (pub.phase !== "question") continue;
        if (pick.award_id !== liveAwardUid) continue;
      }
      merged.set(pick.award_id, pick.nominee_id);
      accepted += 1;
    }

    if (!accepted && !ballot) return { ok: false, reason: "empty" };

    const picks = [...merged].map(([award_id, nominee_id]) => ({ award_id, nominee_id }));
    const status = pub.votingMode === "live" ? "submitted" : data.final ? "submitted" : "draft";
    const payload = {
      browser_key: data.browser_key,
      namespace: "live",
      mode: pub.votingMode,
      picks,
      status,
      submitted_at: new Date().toISOString(),
    };

    if (ballot) await base44.entities.Ballot.update(ballot.id, payload);
    else await base44.entities.Ballot.create(payload);
    // The screen's "12 / 50 voted" counts this vote on the next poll.
    ballotsCache = { at: 0, value: null };
    publicCache = { at: 0, value: null };

    return { ok: true, count: picks.length, status };
  });

/* -------------------------------------------------------------- tally logic */

async function countPicks(base44, onlySubmitted) {
  const ballots = await listAll(base44, "Ballot", LIVE_QUERY, 3000);
  const counts = new Map();
  for (const ballot of ballots) {
    if (onlySubmitted && ballot.status !== "submitted") continue;
    for (const pick of ballot.picks || []) {
      if (!pick?.award_id || !pick?.nominee_id) continue;
      const key = `${pick.award_id}::${pick.nominee_id}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return counts;
}

function resultRows(awards, counts, snapshotId) {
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
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    return applyHostAction(context.getBase44().asServiceRole, data.action, data.value);
  });

/**
 * The host's actions themselves, free of any auth so the exact same code can be
 * rehearsed and tested: the handler above only decides who may press the button.
 */
export const applyHostAction = (async (base44, action, value) => {
    const state = await ensureState(base44);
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
          const counts = await countPicks(base44, false);
          const snapshotId = newId();
          const rowsOut = resultRows([award], counts, snapshotId);
          await base44.entities.AwardResult.deleteMany({ award_id: award.uid });
          await base44.entities.AwardResult.bulkCreate(rowsOut);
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
          const counts = await countPicks(base44, true);
          const snapshotId = newId();
          const rowsOut = resultRows(lineup, counts, snapshotId);
          await base44.entities.AwardResult.deleteMany({ snapshot_id: { $exists: true } });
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
        const index = Math.max(0, Math.min(lineup.length - 1, current.index + step));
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
        await Promise.all([
          base44.entities.Ballot.deleteMany(LIVE_QUERY),
          base44.entities.AwardResult.deleteMany({ snapshot_id: { $exists: true } }),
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
        const found = await listAll(base44, "Participant", { ...LIVE_QUERY, id }, 1);
        const person = found[0];
        if (!person) return { ok: false, reason: "no_guest" };
        await base44.entities.Participant.delete(person.id);
        if (person.browser_key) {
          await base44.entities.Ballot.deleteMany({
            ...LIVE_QUERY,
            browser_key: person.browser_key,
          });
        }
        message = `${person.display_name || "That guest"} was removed.`;
        break;
      }
      case "clear_guests": {
        // The whole room is emptied: names and this run's votes, nothing else.
        await Promise.all([
          base44.entities.Participant.deleteMany(LIVE_QUERY),
          base44.entities.Ballot.deleteMany(LIVE_QUERY),
        ]);
        message = "Guest list cleared.";
        break;
      }
      case "clear_event": {
        await Promise.all([
          base44.entities.Ballot.deleteMany(LIVE_QUERY),
          base44.entities.Participant.deleteMany(LIVE_QUERY),
          base44.entities.AwardResult.deleteMany({ snapshot_id: { $exists: true } }),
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

    const updated = await base44.entities.ShowState.update(state.id, { ...patch, key: STATE_KEY });
    forgetCaches();
    return { ok: true, message, state: toPublicState(updated) };
  });

/* --------------------------------------------------------------- load test */

async function runBatches(items, size, worker, errors) {
  let done = 0;
  for (let start = 0; start < items.length; start += size) {
    const batch = items.slice(start, start + size);
    await Promise.all(
      batch.map(async (item, offset) => {
        try {
          await worker(item, start + offset);
          done += 1;
        } catch (error) {
          errors.push(String(error?.message || error || "failed"));
        }
      }),
    );
  }
  return done;
}

/**
 * 50 simulated guests against isolated test data. Every row is written with
 * namespace "sim", never counted by the event, and deleted again before the
 * call returns.
 */
export const runLoadTest = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ sessions: z.number().min(5).max(80).optional() }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const awards = showLineup(await readAwards(base44));
    if (!awards.length) return { ok: false, reason: "no_awards" };

    const total = Math.round(data.sessions || 50);
    const stamp = newId();
    const keys = Array.from({ length: total }, (_, index) => `sim-${stamp}-${index}`);
    const errors = [];
    const started = Date.now();

    const joined = await runBatches(
      keys,
      10,
      (key, index) =>
        base44.entities.Participant.create({
          browser_key: key,
          display_name: `Test guest ${index + 1}`,
          namespace: SIM,
          joined_at: new Date().toISOString(),
        }),
      errors,
    );

    const voted = await runBatches(
      keys,
      10,
      (key) => {
        const picks = awards
          .map((award) => ({
            award_id: award.uid,
            nominee_id: award.nominees?.[0]?.id || "",
          }))
          .filter((pick) => pick.nominee_id);
        return base44.entities.Ballot.create({
          browser_key: key,
          namespace: SIM,
          mode: "pre",
          status: "submitted",
          submitted_at: new Date().toISOString(),
          picks,
        });
      },
      errors,
    );

    const ms = Date.now() - started;

    await Promise.all([
      base44.entities.Ballot.deleteMany({ namespace: SIM }),
      base44.entities.Participant.deleteMany({ namespace: SIM }),
    ]);

    return {
      ok: true,
      sessions: total,
      joined,
      voted,
      errors: errors.length,
      firstError: errors[0] || "",
      ms,
      finishedAt: new Date().toISOString(),
    };
  });

/* ------------------------------------------------------------------ lineup */

const nomineeSchema = z.object({ id: z.string().max(80), name: z.string().max(120) });

const bgVideoSchema = z.object({
  moment: z.enum(["question", "results", "winner"]),
  video_id: z.string().max(80),
  start: z.enum(["moment", "delay", "manual"]),
  delay: z.number().min(0).max(120),
  loop: z.boolean(),
});

const awardSchema = z.object({
  uid: z.string().max(80),
  question: z.string().max(300),
  results_title: z.string().max(120),
  enabled: z.boolean(),
  is_bonus: z.boolean(),
  reveal_asset_id: z.string().max(80),
  nominees: z.array(nomineeSchema).max(40),
  bg_videos: z.array(bgVideoSchema).max(3),
});

export const getLineup = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44().asServiceRole;
    return { awards: await readAwards(base44) };
  });

export const saveAwards = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ awards: z.array(awardSchema).max(80) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const existing = await listAll(base44, "Award", {}, 200);
    const byUid = new Map(existing.map((record) => [record.uid, record]));

    const keep = new Set();
    const jobs = data.awards.map((award, index) => {
      keep.add(award.uid);
      const payload = {
        uid: award.uid,
        order: index,
        question: award.question,
        results_title: award.results_title,
        enabled: award.enabled,
        is_bonus: award.is_bonus,
        reveal_asset_id: award.reveal_asset_id,
        nominees: award.nominees,
        bg_videos: award.bg_videos,
      };
      const found = byUid.get(award.uid);
      return found
        ? base44.entities.Award.update(found.id, payload)
        : base44.entities.Award.create(payload);
    });

    const saved = await Promise.all(jobs);
    const removed = existing.filter((record) => !keep.has(record.uid));
    await Promise.all(removed.map((record) => base44.entities.Award.delete(record.id)));
    forgetCaches();

    return { awards: sortAwards(saved) };
  });

/** Admin changed the clip library: the next projector read sees it at once. */
export function forgetVideoCache() {
  videosCache = { at: 0, value: null };
  bundleCache = { at: 0, value: null };
}

/* ------------------------------------------------------- studio: templates */

const templateSchema = z.object({
  key: z.enum(["question", "reveal", "results"]),
  font_family: z.string().max(60),
  art_asset_id: z.string().max(80),
  art_x: z.number(),
  art_y: z.number(),
  art_w: z.number(),
  text_x: z.number(),
  text_y: z.number(),
  text_w: z.number(),
  text_size: z.number(),
  sub_size: z.number(),
  support_size: z.number(),
  line_gap: z.number(),
  panel_opacity: z.number(),
  panel_pad: z.number(),
  text_align: z.enum(["left", "center", "right"]),
  text_color: z.string().max(24),
  stocking_empty_id: z.string().max(80),
  stocking_full_id: z.string().max(80),
  stocking_x: z.number(),
  stocking_y: z.number(),
  stocking_w: z.number(),
  stocking_h: z.number(),
});

export const getStudio = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44().asServiceRole;
    const [templates, assets] = await Promise.all([
      listAll(base44, "StageTemplate", {}, 20),
      listAll(base44, "Asset", {}, 200),
    ]);
    return { templates, assets };
  });

export const saveTemplate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ template: templateSchema }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const existing = await listAll(base44, "StageTemplate", { key: data.template.key }, 5);
    const saved = existing[0]
      ? await base44.entities.StageTemplate.update(existing[0].id, data.template)
      : await base44.entities.StageTemplate.create(data.template);
    templateCache = { at: 0, value: null };
    bundleCache = { at: 0, value: null };
    return { template: saved };
  });

export const createAsset = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      name: z.string().max(120),
      kind: z.enum(["image", "video", "audio"]),
      url: z.string().max(1200),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const asset = await base44.entities.Asset.create(data);
    assetCache = { at: 0, value: null };
    bundleCache = { at: 0, value: null };
    return { asset };
  });

export const deleteAsset = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    await base44.entities.Asset.delete(data.id);
    assetCache = { at: 0, value: null };
    bundleCache = { at: 0, value: null };
    return { ok: true };
  });