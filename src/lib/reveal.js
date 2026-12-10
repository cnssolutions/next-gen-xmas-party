/**
 * The poll results fill.
 *
 * Every stocking rises on the same smooth ramp, so the whole grid fills in
 * parallel and settles together. The old reveal gave each nominee its own
 * random bursts and pauses, which read as a stuttering, uneven animation; one
 * shared ramp is seamless and lets a small share simply stop low.
 */

export const REVEAL_FILL_MS = 8000;
export const REVEAL_HOLD_MS = 5000;
export const REVEAL_TOTAL_MS = REVEAL_FILL_MS + REVEAL_HOLD_MS;

/**
 * How far every stocking is filled at a moment: 0 → 1 of its own final share.
 * It moves from the very first frame (no dead second before anything happens),
 * holds an even pace through the middle and lands softly on the saved share, so
 * two frames never differ by a visible step.
 */
export function fillAt(ms) {
  const t = Math.min(1, Math.max(0, (Number(ms) || 0) / REVEAL_FILL_MS));
  return 1 - Math.pow(1 - t, 1.3);
}