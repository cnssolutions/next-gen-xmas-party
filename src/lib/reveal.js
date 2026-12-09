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
    // Every stocking keeps moving until the shared reveal moment: the last
    // burst always lands exactly on REVEAL_FILL_MS, so the grid settles
    // together and no lead is readable before then. Bursts start at staggered
    // times with pauses in between, so nothing fills in unison.
    const finalStart = REVEAL_FILL_MS - (700 + random() * 400);
    const starts = [];
    const bursts = 2 + Math.floor(random() * 3);
    let cursor = 520 + slot * 620 + random() * 260;
    for (let burst = 0; burst < bursts - 1; burst += 1) {
      if (cursor > finalStart - 500) break;
      starts.push(cursor);
      cursor += 380 + random() * 1100;
      cursor += 200 + random() * 700;
    }
    starts.push(finalStart);

    const ends = starts.map((start, i) =>
      i === starts.length - 1
        ? REVEAL_FILL_MS
        : Math.min(start + 320 + random() * 900, starts[i + 1] - 120),
    );

    const weights = starts.map(() => 0.4 + random() * 1.6);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let running = 0;
    return starts.map((start, i) => {
      running += weights[i];
      return {
        start: Math.round(start),
        end: Math.round(ends[i]),
        // The final burst is exactly 1, so the fill stops on the saved share.
        to: i === starts.length - 1 ? 1 : running / total,
      };
    });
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