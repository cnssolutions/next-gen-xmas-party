/** Shared award / stage helpers used by Admin, the projector and the guest ballot. */

export function newId() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch {
    // fall through
  }
  return `id_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

/** Entity calls return either an array or a page; normalize both. */
export function rows(result) {
  return Array.isArray(result) ? result : result?.items || [];
}

export function sortAwards(list) {
  return rows(list)
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0));
}

export function sortResults(list) {
  return rows(list).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
}

/* ---------------------------------------------------------------- templates */

export const TEMPLATE_KEYS = ["question", "results"];

export const TEMPLATE_LABELS = {
  question: "Question + nominees",
  results: "Poll results",
};

/** Positions are percentages of the 16:9 stage, so they scale to any screen. */
export const DEFAULT_TEMPLATES = {
  question: {
    key: "question",
    font_family: "",
    art_asset_id: "",
    art_x: 4,
    art_y: 62,
    art_w: 15,
    text_x: 5,
    text_y: 11,
    text_w: 40,
    text_size: 54,
    sub_size: 40,
    support_size: 24,
    line_gap: 22,
    panel_opacity: 48,
    panel_pad: 42,
    text_align: "left",
    text_color: "#f7efdd",
    stocking_empty_id: "",
    stocking_full_id: "",
    stocking_x: 6,
    stocking_y: 46,
    stocking_w: 14,
    stocking_h: 26,
  },
  reveal: {
    key: "reveal",
    font_family: "",
    art_asset_id: "",
    art_x: 50,
    art_y: 18,
    art_w: 30,
    text_x: 6,
    text_y: 32,
    text_w: 40,
    text_size: 88,
    sub_size: 34,
    support_size: 22,
    line_gap: 18,
    panel_opacity: 42,
    panel_pad: 46,
    text_align: "left",
    text_color: "#f7efdd",
    stocking_empty_id: "",
    stocking_full_id: "",
    stocking_x: 6,
    stocking_y: 46,
    stocking_w: 14,
    stocking_h: 26,
  },
  results: {
    key: "results",
    font_family: "",
    art_asset_id: "",
    art_x: 3,
    art_y: 58,
    art_w: 13,
    text_x: 6,
    text_y: 10,
    text_w: 56,
    text_size: 56,
    sub_size: 40,
    support_size: 40,
    line_gap: 12,
    panel_opacity: 0,
    panel_pad: 0,
    text_align: "left",
    text_color: "#f7efdd",
    stocking_empty_id: "",
    stocking_full_id: "",
    stocking_x: 4,
    stocking_y: 44,
    stocking_w: 9.4,
    stocking_h: 23,
  },
};

const NUMERIC_KEYS = [
  "art_x",
  "art_y",
  "art_w",
  "text_x",
  "text_y",
  "text_w",
  "text_size",
  "sub_size",
  "support_size",
  "line_gap",
  "panel_opacity",
  "panel_pad",
  "stocking_x",
  "stocking_y",
  "stocking_w",
  "stocking_h",
];

export function normalizeTemplate(raw, key) {
  const base = DEFAULT_TEMPLATES[key] || DEFAULT_TEMPLATES.question;
  const merged = { ...base, ...(raw || {}), key };
  const out = { ...merged };
  for (const field of NUMERIC_KEYS) {
    const n = Number(merged[field]);
    out[field] = Number.isFinite(n) ? n : base[field];
  }
  out.text_align = ["left", "center", "right"].includes(merged.text_align)
    ? merged.text_align
    : base.text_align;
  out.text_color = merged.text_color || base.text_color;
  out.font_family = typeof merged.font_family === "string" ? merged.font_family : "";
  out.panel_opacity = Math.min(100, Math.max(0, out.panel_opacity));
  out.line_gap = Math.min(160, Math.max(0, out.line_gap));
  return out;
}

/** Template map with a normalized record for every key, saved or not. */
export function templateMap(list) {
  const map = {};
  for (const key of TEMPLATE_KEYS) map[key] = normalizeTemplate(null, key);
  for (const record of rows(list)) {
    if (TEMPLATE_KEYS.includes(record.key)) map[record.key] = normalizeTemplate(record, record.key);
  }
  return map;
}

/* ------------------------------------------------------------- tree overlay */

/** 23 lights climbing a tree, bottom row first. */
const TREE_ROWS = [6, 5, 4, 3, 2, 1, 1, 1];

export const TREE_LIGHTS = TREE_ROWS.flatMap((count, row) => {
  const t = row / (TREE_ROWS.length - 1);
  const y = 90 - t * 70;
  const span = 52 - t * 46;
  return Array.from({ length: count }, (_, i) => ({
    x: 50 + (count === 1 ? 0 : (i / (count - 1) - 0.5) * span),
    y,
  }));
});

export const TREE_STAR = { x: 50, y: 15 };

export const TREE_LIGHT_COUNT = TREE_LIGHTS.length;

/* ------------------------------------------------------------------ parsing */

function cleanLine(line) {
  return line
    .replace(/^\s*(?:[-–—•*·>]+|\d+[.)])\s*/, "")
    .replace(/\s+$/, "")
    .trim();
}

/**
 * One award per blank-line separated block: question on the first line,
 * one nominee per line after it. Numbering and bullets are optional.
 */
export function parseAwardList(input) {
  const text = String(input || "").replace(/\r/g, "");
  const blocks = text.split(/\n\s*\n/);
  const awards = [];
  const issues = [];
  let blockNumber = 0;

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map(cleanLine)
      .filter((line) => line.length > 0);
    if (!lines.length) continue;
    blockNumber += 1;

    const question = lines[0];
    const names = [];
    const seen = new Set();
    const duplicates = [];

    for (const raw of lines.slice(1)) {
      const name = raw.trim();
      if (!name) continue;
      const fingerprint = name.toLowerCase();
      if (seen.has(fingerprint)) {
        duplicates.push(name);
        continue;
      }
      seen.add(fingerprint);
      names.push(name);
    }

    if (names.length < 2) {
      issues.push({
        block: blockNumber,
        question,
        message: `Block ${blockNumber} needs at least two choices (found ${names.length}).`,
      });
    }
    if (duplicates.length) {
      issues.push({
        block: blockNumber,
        question,
        message: `Block ${blockNumber} repeats ${duplicates.join(", ")}.`,
      });
    }

    awards.push({
      uid: newId(),
      question,
      results_title: question.replace(/\?+\s*$/, "").slice(0, 70),
      nominees: names.map((name) => ({ id: newId(), name })),
    });
  }

  return { awards, issues, blocks: blockNumber };
}

/* -------------------------------------------------------------- rehearsal set */

/** Every rehearsal award carries exactly this many fake votes. */
export const REHEARSAL_VOTES = 20;

function hashSeed(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Spread the 25 rehearsal votes over the saved nominees, always with one winner. */
export function rehearsalVotes(nominees, seed = "rehearsal") {
  const count = nominees.length;
  if (!count) return [];

  const random = seeded(hashSeed(seed));
  const weights = nominees.map(() => 0.45 + random());
  const sum = weights.reduce((total, weight) => total + weight, 0);
  const exact = weights.map((weight) => (weight / sum) * REHEARSAL_VOTES);
  const votes = exact.map((value) => Math.floor(value));

  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);
  let left = REHEARSAL_VOTES - votes.reduce((total, value) => total + value, 0);
  for (let step = 0; left > 0; step += 1, left -= 1) {
    votes[order[step % order.length].index] += 1;
  }

  // A clear winner keeps the reveal honest: no accidental rehearsal tie.
  const max = Math.max(...votes);
  const top = votes.reduce((list, value, index) => (value === max ? [...list, index] : list), []);
  if (top.length > 1) {
    votes[top[0]] += 1;
    const donor = votes.findIndex((value, index) => value > 0 && !top.includes(index));
    votes[donor >= 0 ? donor : top[1]] -= 1;
  }
  return votes;
}

/**
 * Votes and percentages from one set of counts. Percentages use the largest
 * remainder, so they always add up to exactly 100 instead of 99 or 101.
 */
export function voteShares(nominees) {
  const list = (nominees || []).map((nominee) => ({
    ...nominee,
    votes: Math.max(0, Math.round(Number(nominee.votes) || 0)),
  }));
  const total = list.reduce((sum, nominee) => sum + nominee.votes, 0);
  if (!total) return list.map((nominee) => ({ ...nominee, percent: 0 }));

  const exact = list.map((nominee) => (nominee.votes / total) * 100);
  const percents = exact.map((value) => Math.floor(value));
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);
  let left = 100 - percents.reduce((sum, value) => sum + value, 0);
  for (let step = 0; left > 0; step += 1, left -= 1) {
    percents[order[step % order.length].index] += 1;
  }
  return list.map((nominee, index) => ({ ...nominee, percent: percents[index] }));
}

/**
 * Rehearsal runs the lineup saved in Admin, in show order, with a stable set of
 * fake votes. Nothing here touches ballots, saved results or live totals.
 */
export function buildRehearsal(awards, seed = "rehearsal", rounds = 0) {
  const ordered = sortAwards(rows(awards))
    .filter((award) => award.enabled !== false)
    .sort((a, b) => (a.is_bonus ? 1 : 0) - (b.is_bonus ? 1 : 0))
    // The demo shows a short run of the first questions; a full rehearsal keeps
    // every question saved in Admin.
    .slice(0, rounds > 0 ? rounds : undefined);

  const results = ordered.map((award, index) => {
    const names = award.nominees || [];
    const votes = rehearsalVotes(names, `${seed}-${award.uid}`);
    const nominees = voteShares(
      names.map((nominee, i) => ({ id: nominee.id, name: nominee.name, votes: votes[i] || 0 })),
    );
    const total = nominees.reduce((sum, nominee) => sum + nominee.votes, 0);
    const max = nominees.reduce((best, nominee) => Math.max(best, nominee.votes), 0);
    const tie = total > 0 && nominees.filter((nominee) => nominee.votes === max).length > 1;
    return {
      snapshot_id: "rehearsal",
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

  return { awards: ordered, results };
}