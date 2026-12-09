/**
 * The poll results fill plan. Every nominee gets its own list of bursts and
 * pauses, generated from a seed so the same award always animates the same way
 * (also after a projector refresh). The last burst ends exactly on the saved
 * share, and nothing here ever reads or writes vote data.
 */

export const REVEAL_FILL_MS = 8000;
export const REVEAL_HOLD_MS = 5000;
export const REVEAL_TOTAL_MS = REVEAL_FILL_MS + REVEAL_HOLD_MS;

function hashSeed(seed) {
  const text = String(seed || "reveal");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One segment list per nominee, covering 0 → 1 between 0 and REVEAL_FILL_MS. */
export function buildRevealPlan(count, seed) {
  const random = mulberry32(hashSeed(seed));
  const order = Array.from({ length: count }, (_, index) => index);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  return Array.from({ length: count }, (_, index) => {
    const slot = order.indexOf(index);
    let cursor = 700 + slot * 420 + random() * 380;
    const pieces = 2 + Math.floor(random() * 3);
    const weights = Array.from({ length: pieces }, () => 0.4 + random() * 1.6);
    const total = weights.reduce((sum, weight) => sum + weight, 0);

    const segments = [];
    let fraction = 0;
    for (let piece = 0; piece < pieces; piece += 1) {
      const end = Math.min(REVEAL_FILL_MS, cursor + 320 + random() * 900);
      if (end <= cursor) break;
      fraction = Math.min(1, fraction + weights[piece] / total);
      segments.push({ start: cursor, end, to: fraction });
      if (fraction >= 1) break;
      cursor = end + 160 + random() * 620;
      if (cursor >= REVEAL_FILL_MS) break;
    }

    if (fraction < 1) {
      segments.push({
        start: Math.min(cursor, REVEAL_FILL_MS - 1),
        end: REVEAL_FILL_MS,
        to: 1,
      });
    }

    // Stretch or squeeze the bursts so the fill lands between 5.2s and 8s,
    // spread across the nominees, keeping the uneven rhythm intact.
    const reached = segments[segments.length - 1].end;
    const spread = count > 1 ? slot / (count - 1) : 1;
    const target = Math.min(REVEAL_FILL_MS, 5200 + spread * 2400 + random() * 380);
    const factor = reached > 0 ? target / reached : 1;
    return segments.map((segment) => ({
      start: Math.round(segment.start * factor),
      end: Math.round(Math.min(REVEAL_FILL_MS, segment.end * factor)),
      to: segment.to,
    }));
  });
}

/** How full one stocking is at a moment: 0 → 1 of its own final share. */
export function fillAt(segments, ms) {
  if (!segments?.length) return 0;
  if (ms >= REVEAL_FILL_MS) return 1;

  let previous = 0;
  for (const segment of segments) {
    if (ms >= segment.end) {
      previous = segment.to;
      continue;
    }
    if (ms <= segment.start) return previous;
    const span = segment.end - segment.start;
    if (span <= 0) return segment.to;
    return previous + (segment.to - previous) * ((ms - segment.start) / span);
  }
  return previous;
}