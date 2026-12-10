/** Shared, client-safe helpers for the server-driven show state. */

export const PHASE_QUESTION = "question";
export const PHASE_RESULTS = "results";

/** The lineup in show order: enabled awards, bonus question always last. */
export function showLineup(awards) {
  return [...(awards || [])]
    .filter((award) => award && award.enabled !== false)
    .sort((a, b) => (a.is_bonus ? 1 : 0) - (b.is_bonus ? 1 : 0));
}

/** How long the current phase has been running, from the server's own timestamps. */
export function phaseElapsedMs(state, now) {
  if (!state) return 0;
  const banked = Number(state.phaseOffsetMs) || 0;
  if (state.paused) return banked;
  const started = Number(state.phaseStartedAt) || 0;
  if (!started) return banked;
  return Math.max(0, now - started + banked);
}

export const EMPTY_STATE = {
  votingStatus: "waiting",
  votingMode: "live",
  joiningOpen: true,
  welcomeMessages: true,
  showKind: "",
  phase: PHASE_QUESTION,
  index: 0,
  currentAwardUid: "",
  paused: false,
  phaseStartedAt: 0,
  phaseOffsetMs: 0,
  snapshotId: "",
  musicMuted: false,
};

/** The stored row's own shape, so a brand new show starts in a known state. */
export const STATE_DEFAULTS = {
  key: "live",
  voting_status: "waiting",
  voting_mode: "live",
  joining_open: true,
  welcome_messages: true,
  show_kind: "",
  phase: PHASE_QUESTION,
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

/**
 * The show state as every screen sees it: no ballots, no names, no picks.
 * Shared by the server and by the screens themselves, so a live update pushed
 * over the socket is read exactly the way the server would have read it.
 */
export function toPublicState(record) {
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

/**
 * How long a question stays open when the show runs on its own clock. The phone
 * and the server use this one number, so a vote window shuts at the same instant
 * on every screen.
 */
export function votingWindowMs(settings) {
  return Math.max(3, Number(settings?.t_nominees) || 7) * 1000;
}

/** When the open question's vote window shuts, or 0 when nothing is timing it. */
export function closesAtFor(state, windowMs) {
  const ms = Number(windowMs) || 0;
  if (!ms) return 0;
  if (!state || state.paused) return 0;
  if (state.votingStatus !== "open" || state.showKind !== "live" || state.phase !== "question") {
    return 0;
  }
  const started = Number(state.phaseStartedAt) || 0;
  if (!started) return 0;
  return started + ms - (Number(state.phaseOffsetMs) || 0);
}

export const MODE_LABEL = { live: "Live voting", pre: "Pre-voting" };
export const STATUS_LABEL = { waiting: "not open yet", open: "open", closed: "closed" };