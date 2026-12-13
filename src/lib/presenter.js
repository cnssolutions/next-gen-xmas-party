/**
 * Small helpers shared by the two places a presenter can drive the show: the
 * host console on a phone and the panel hidden on the projector computer.
 *
 * Both send the same command through the same server function, so a tap made on
 * either device is one command with one identity — never a second control system.
 */

/** A fresh id per tap, so a redelivered command is applied at most once. */
export function newCommandId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * The stage a tap is aimed at. The room drops the command when the show has
 * already left that stage, so a delayed tap never lands on a different question.
 */
export function stageOf(state) {
  if (!state) return undefined;
  return {
    index: Number(state.index) || 0,
    phase: state.phase === "results" ? "results" : "question",
  };
}

/** Fullscreen for the projector window, from the panel or the F key. */
export function toggleFullscreen() {
  if (typeof document === "undefined") return;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}