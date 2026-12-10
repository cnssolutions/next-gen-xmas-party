/**
 * One synced background-music stream for every screen.
 *
 * The playlist position is derived from the wall clock, so the projector, the
 * welcome page, the join page and every guest phone play the same track at the
 * same second. Each device keeps one <audio> element and a timer nudges it back
 * onto the shared clock, so nothing ever restarts or drifts apart.
 */

/** The shared loop is measured from this fixed moment, so all devices agree. */
const SYNC_EPOCH = Date.UTC(2026, 0, 1, 0, 0, 0);
const TICK_MS = 900;
const DRIFT_LIMIT = 0.8;
const FALLBACK_SECONDS = 180;
/** A song shorter than this is a bad reading of a partially loaded file. */
const MIN_PLAUSIBLE = 3;

const durations = new Map();

/** The saved playlist, falling back to the single legacy track if there is one. */
export function musicTracks(settings) {
  const list = Array.isArray(settings?.playlist) ? settings.playlist : [];
  const cleaned = list
    .filter((track) => track && typeof track.url === "string" && track.url.trim())
    .map((track, i) => ({
      id: track.id || `track-${i}`,
      title: (track.title || "").trim() || `Track ${i + 1}`,
      url: track.url.trim(),
      duration: Number(track.duration) > MIN_PLAUSIBLE ? Number(track.duration) : 0,
    }));
  if (cleaned.length) return cleaned;
  const legacy = (settings?.bgm_url || "").trim();
  return legacy ? [{ id: "legacy", title: "Show music", url: legacy }] : [];
}

/**
 * A song's length, read from the file. A partial read reports a tiny number at
 * first, so the value is watched until it stops changing before it is trusted.
 */
function probeDuration(url) {
  if (durations.has(url)) return Promise.resolve(durations.get(url));
  return new Promise((resolve) => {
    const audio = new Audio();
    let best = 0;
    let settled = false;
    let quiet = null;
    let cap = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(quiet);
      clearTimeout(cap);
      audio.onloadedmetadata = null;
      audio.ondurationchange = null;
      audio.oncanplaythrough = null;
      audio.onerror = null;
      try {
        audio.pause();
        audio.removeAttribute("src");
      } catch {
        // nothing to release
      }
      const value = best > MIN_PLAUSIBLE ? best : FALLBACK_SECONDS;
      durations.set(url, value);
      resolve(value);
    };

    const note = () => {
      const seconds = audio.duration;
      if (Number.isFinite(seconds) && seconds > best) best = seconds;
      clearTimeout(quiet);
      quiet = setTimeout(finish, 900);
    };

    audio.preload = "auto";
    audio.onloadedmetadata = note;
    audio.ondurationchange = note;
    audio.oncanplaythrough = note;
    audio.onerror = finish;
    cap = setTimeout(finish, 8000);
    audio.src = url;
  });
}

/** Lengths for a playlist: saved ones are trusted, the rest are read once. */
export function measureDurations(list) {
  return Promise.all(
    list.map((track) =>
      track.duration > MIN_PLAUSIBLE ? Promise.resolve(track.duration) : probeDuration(track.url),
    ),
  );
}

function measure(list) {
  return measureDurations(list);
}

function seedOf(list) {
  let hash = 2166136261;
  for (const track of list) {
    for (let i = 0; i < track.url.length; i += 1) {
      hash ^= track.url.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  }
  return hash >>> 0;
}

/** Same order on every device, so a shuffled playlist still stays in step. */
function orderFor(count, seed) {
  const order = Array.from({ length: count }, (_, i) => i);
  let state = seed || 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function buildSchedule(list, lengths, shuffle) {
  const order = shuffle ? orderFor(list.length, seedOf(list)) : list.map((_, i) => i);
  let at = 0;
  const items = order.map((index) => {
    const start = at;
    at += Math.max(1, lengths[index] || FALLBACK_SECONDS);
    return { index, start, end: at };
  });
  return { items, total: at };
}

function positionAt(now) {
  if (!schedule || !schedule.items.length) return null;
  // The schedule holds seconds, so the clock is read in seconds too.
  const elapsed = (now - SYNC_EPOCH) / 1000;
  const at = ((elapsed % schedule.total) + schedule.total) % schedule.total;
  const item = schedule.items.find((entry) => at >= entry.start && at < entry.end);
  const hit = item || schedule.items[schedule.items.length - 1];
  return { index: hit.index, offset: at - hit.start };
}

let el = null;
let tracks = [];
let schedule = null;
let volume = 0.35;
let muted = false;
let localMuted = false;
let playing = false;
let blocked = false;
let activeIndex = -1;
let configKey = "";
let timer = null;
let failed = new Set();
let clockOffset = 0;
/** The host's room-wide pause: it freezes the shared clock, not this device. */
let roomPaused = false;
/** The room's stop: silence until the host plays again. */
let roomStopped = false;
let pauseAt = 0;
let shiftMs = 0;

/** This device's own mute, remembered so a page change never turns it back on. */
const LOCAL_MUTE_KEY = "xmas:music-muted";

/** Aligns the shared clock with the server so device clocks cannot drift. */
export function setClockOffset(ms) {
  clockOffset = Number.isFinite(ms) ? ms : 0;
}

/**
 * The shared music clock. While the host has paused the room it stands still on
 * the second it stopped, so every device holds the same position and resumes
 * from there, no matter how long the pause lasted.
 */
function sharedNow() {
  const serverNow = Date.now() + clockOffset;
  return roomPaused ? Math.max(0, pauseAt - shiftMs) : serverNow - shiftMs;
}

const listeners = new Set();

function snapshot() {
  return {
    ready: !!schedule,
    playing,
    blocked,
    muted,
    localMuted,
    roomPaused,
    stopped: roomStopped,
    index: activeIndex,
    title: tracks[activeIndex]?.title || "",
    total: tracks.length,
  };
}

function emit() {
  const state = snapshot();
  listeners.forEach((fn) => fn(state));
}

export function subscribe(fn) {
  listeners.add(fn);
  fn(snapshot());
  return () => {
    listeners.delete(fn);
  };
}

export function getState() {
  return snapshot();
}

function level() {
  return muted || localMuted ? 0 : Math.max(0, Math.min(1, volume));
}

/** This device's own mute, separate from the host's room-wide mute. */
export function setLocalMuted(value) {
  localMuted = !!value;
  try {
    window.localStorage.setItem(LOCAL_MUTE_KEY, localMuted ? "1" : "0");
  } catch {
    // a blocked store only costs the memory of this choice
  }
  if (el) el.volume = level();
  emit();
}

/** Reads this device's saved mute, so a reload or a page change keeps it. */
export function restoreLocalMuted() {
  try {
    localMuted = window.localStorage.getItem(LOCAL_MUTE_KEY) === "1";
    if (el) el.volume = level();
    emit();
  } catch {
    // no stored choice to read
  }
}

function ensureNode() {
  if (el) return el;
  el = new Audio();
  el.preload = "auto";
  el.addEventListener("error", () => {
    // Only a real media failure skips ahead; a stray event must not.
    if (!el.error) return;
    if (activeIndex >= 0) failed.add(activeIndex);
    activeIndex = -1;
    if (!tracks.length || failed.size >= tracks.length) {
      playing = false;
      emit();
      return;
    }
    tick(true);
  });
  return el;
}

/** A broken file is skipped rather than retried, so the loop keeps moving. */
function resolveTarget(pos) {
  if (!failed.has(pos.index)) return pos;
  const items = schedule.items;
  const startAt = Math.max(
    0,
    items.findIndex((entry) => entry.index === pos.index),
  );
  for (let step = 1; step <= items.length; step += 1) {
    const item = items[(startAt + step) % items.length];
    if (!failed.has(item.index)) return { index: item.index, offset: 0 };
  }
  return pos;
}

function startTrack(index, offset, autoplay = true) {
  const track = tracks[index];
  if (!track) return;
  const audio = ensureNode();
  activeIndex = index;
  audio.src = track.url;
  audio.volume = level();
  try {
    audio.currentTime = Math.max(0, offset);
  } catch {
    // the next tick lines it up once metadata is in
  }
  if (!autoplay) {
    audio.pause();
    emit();
    return;
  }
  const attempt = audio.play();
  if (attempt?.catch) {
    attempt.catch((error) => {
      if (error?.name === "NotAllowedError") {
        blocked = true;
        playing = false;
        emit();
      }
    });
  }
  emit();
}

function tick(force) {
  if (!schedule || !tracks.length || roomStopped) return;
  if (!playing && !roomPaused) return;
  const pos = positionAt(sharedNow());
  if (!pos) return;
  const target = resolveTarget(pos);
  const audio = ensureNode();
  if (target.index !== activeIndex || force) {
    startTrack(target.index, target.offset, !roomPaused);
    return;
  }
  if (Math.abs((audio.currentTime || 0) - target.offset) > DRIFT_LIMIT) {
    try {
      audio.currentTime = target.offset;
    } catch {
      // ignore a seek that lands before the file is ready
    }
  }
  if (roomPaused && !audio.paused) audio.pause();
}

/**
 * The host's room-wide pause. It freezes the shared clock instead of stopping
 * this player, so every screen holds the same second and picks it up again on
 * resume, and a track change while paused stays paused.
 */
export function setRoomPause(paused, pausedAtMs, shift) {
  const nextPaused = !!paused;
  const nextAt = Number(pausedAtMs) || 0;
  const nextShift = Math.max(0, Number(shift) || 0);
  if (nextPaused === roomPaused && nextAt === pauseAt && nextShift === shiftMs) return;
  roomPaused = nextPaused;
  pauseAt = nextAt;
  shiftMs = nextShift;
  if (roomPaused) {
    el?.pause();
    if (activeIndex >= 0) tick(true);
  } else if (playing) {
    tick(true);
  }
  emit();
}

/**
 * The room's stop, saved with the event like the pause: every screen goes quiet
 * and stays quiet, and the next Play starts the loop again where it is now.
 */
export function setRoomStopped(value) {
  const next = !!value;
  if (next === roomStopped) return;
  roomStopped = next;
  if (next) stop();
  else emit();
}

export async function configure(next, shuffle) {
  const list = Array.isArray(next) ? next : [];
  const key = `${list.map((track) => `${track.url}:${track.duration || 0}`).join("|")}${
    shuffle ? "|shuffle" : ""
  }`;
  if (key === configKey) return;
  configKey = key;
  tracks = list;
  failed = new Set();
  activeIndex = -1;
  schedule = null;

  if (!list.length) {
    stop();
    return;
  }

  const lengths = await measure(list);
  if (configKey !== key) return; // a newer playlist won
  schedule = buildSchedule(list, lengths, !!shuffle);
  if (playing) tick(true);
  emit();
}

export function play() {
  if (!tracks.length || roomStopped) return;
  const audio = ensureNode();
  blocked = false;
  playing = true;
  if (!timer) timer = window.setInterval(() => tick(false), TICK_MS);
  // A running track is only nudged back into place; a stopped one reopens at
  // the position the shared clock is on right now.
  tick(audio.paused);
  emit();
}

export function pause() {
  playing = false;
  el?.pause();
  emit();
}

export function stop() {
  playing = false;
  activeIndex = -1;
  if (el) {
    el.pause();
    try {
      el.currentTime = 0;
    } catch {
      // ignore
    }
  }
  emit();
}

/** Leaving the projector stops its music and drops the player entirely. */
export function release() {
  playing = false;
  blocked = false;
  activeIndex = -1;
  configKey = "";
  schedule = null;
  tracks = [];
  if (timer) {
    window.clearInterval(timer);
    timer = null;
  }
  if (el) {
    try {
      el.pause();
      el.removeAttribute("src");
      el.load();
    } catch {
      // nothing to release
    }
    el = null;
  }
  emit();
}

export function setVolume(value) {
  volume = Math.max(0, Math.min(1, Number(value) || 0));
  if (el) el.volume = level();
  emit();
}

export function setMuted(value) {
  muted = !!value;
  if (el) el.volume = level();
  emit();
}