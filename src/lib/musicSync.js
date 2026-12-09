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
    }));
  if (cleaned.length) return cleaned;
  const legacy = (settings?.bgm_url || "").trim();
  return legacy ? [{ id: "legacy", title: "Show music", url: legacy }] : [];
}

function probeDuration(url) {
  if (durations.has(url)) return Promise.resolve(durations.get(url));
  return new Promise((resolve) => {
    const audio = new Audio();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      audio.onloadedmetadata = null;
      audio.onerror = null;
      durations.set(url, value);
      resolve(value);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const seconds = audio.duration;
      finish(Number.isFinite(seconds) && seconds > 1 ? seconds : FALLBACK_SECONDS);
    };
    audio.onerror = () => finish(FALLBACK_SECONDS);
    window.setTimeout(() => finish(FALLBACK_SECONDS), 8000);
    audio.src = url;
  });
}

function measure(list) {
  return Promise.all(list.map((track) => probeDuration(track.url)));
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
  const elapsed = now - SYNC_EPOCH;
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
let playing = false;
let blocked = false;
let activeIndex = -1;
let configKey = "";
let timer = null;
let failed = new Set();
let clockOffset = 0;

/** Aligns the shared clock with the server so device clocks cannot drift. */
export function setClockOffset(ms) {
  clockOffset = Number.isFinite(ms) ? ms : 0;
}

const listeners = new Set();

function snapshot() {
  return {
    ready: !!schedule,
    playing,
    blocked,
    muted,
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
  return muted ? 0 : Math.max(0, Math.min(1, volume));
}

function ensureNode() {
  if (el) return el;
  el = new Audio();
  el.preload = "auto";
  el.addEventListener("error", () => {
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

function startTrack(index, offset) {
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
  if (!playing || !schedule || !tracks.length) return;
  const pos = positionAt(Date.now() + clockOffset);
  if (!pos) return;
  const target = resolveTarget(pos);
  const audio = ensureNode();
  if (target.index !== activeIndex || force) {
    startTrack(target.index, target.offset);
    return;
  }
  if (Math.abs((audio.currentTime || 0) - target.offset) > DRIFT_LIMIT) {
    try {
      audio.currentTime = target.offset;
    } catch {
      // ignore a seek that lands before the file is ready
    }
  }
}

export async function configure(next, shuffle) {
  const list = Array.isArray(next) ? next : [];
  const key = `${list.map((track) => track.url).join("|")}${shuffle ? "|shuffle" : ""}`;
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
  if (!tracks.length) return;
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