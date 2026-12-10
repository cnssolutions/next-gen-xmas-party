// Client-safe ceremony state; shared by the durable coordinator and every screen.
export const PHASE_QUESTION = "question";
export const PHASE_RESULTS = "results";
export const STATE_DEFAULTS = { key: "live", voting_status: "waiting", voting_mode: "live", joining_open: true, welcome_messages: true, show_kind: "", phase: "question", index: 0, current_award_uid: "", paused: false, phase_started_at: 0, phase_offset_ms: 0, music_muted: false, music_paused: false, music_stopped: false, music_paused_at: 0, music_shift_ms: 0, snapshot_id: "", bg_cue: "" };
export function showLineup(awards) {
  return [...(awards || [])].filter(a => a && a.enabled !== false).sort((a,b) => (a.is_bonus ? 1 : 0) - (b.is_bonus ? 1 : 0));
}
export function phaseElapsedMs(state, now) {
  const banked = Number(state?.phaseOffsetMs) || 0;
  return state?.paused || !state?.phaseStartedAt ? banked : Math.max(0, now - state.phaseStartedAt + banked);
}
export function toPublicState(record) {
  const s = { ...STATE_DEFAULTS, ...(record || {}) };
  return { votingStatus: ["waiting", "open", "closed"].includes(s.voting_status) ? s.voting_status : "waiting", votingMode: s.voting_mode === "pre" ? "pre" : "live", joiningOpen: s.joining_open !== false, welcomeMessages: s.welcome_messages !== false, showKind: s.show_kind === "live" ? "live" : "", phase: s.phase === "results" ? "results" : "question", index: Number(s.index) || 0, currentAwardUid: s.current_award_uid || "", paused: !!s.paused, phaseStartedAt: Number(s.phase_started_at) || 0, phaseOffsetMs: Number(s.phase_offset_ms) || 0, snapshotId: s.snapshot_id || "", bgCue: s.bg_cue || "", musicMuted: !!s.music_muted, musicPaused: !!s.music_paused, musicStopped: !!s.music_stopped, musicPausedAt: Number(s.music_paused_at) || 0, musicShiftMs: Number(s.music_shift_ms) || 0 };
}
export const EMPTY_STATE = toPublicState(null);
export function votingWindowMs(settings) { return Math.max(3, Number(settings?.t_nominees) || 7) * 1000; }
export function closesAtFor(state, ms) {
  if (!ms || !state || state.paused || state.votingStatus !== "open" || state.showKind !== "live" || state.phase !== "question" || !state.phaseStartedAt) return 0;
  return state.phaseStartedAt + ms - (Number(state.phaseOffsetMs) || 0);
}
export const MODE_LABEL = { live: "Live voting", pre: "Pre-voting" };
export const STATUS_LABEL = { waiting: "not open yet", open: "open", closed: "closed" };