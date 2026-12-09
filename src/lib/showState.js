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

export const MODE_LABEL = { live: "Live voting", pre: "Pre-voting" };
export const STATUS_LABEL = { waiting: "not open yet", open: "open", closed: "closed" };