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

export const TEMPLATE_KEYS = ["question", "reveal", "results"];

export const TEMPLATE_LABELS = {
  question: "Question + nominees",
  reveal: "Winner reveal",
  results: "Poll results",
};

/** Positions are percentages of the 16:9 stage, so they scale to any screen. */
export const DEFAULT_TEMPLATES = {
  question: {
    key: "question",
    art_asset_id: "",
    art_x: 4,
    art_y: 62,
    art_w: 15,
    text_x: 7,
    text_y: 13,
    text_w: 40,
    text_size: 44,
    sub_size: 27,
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
    art_asset_id: "",
    art_x: 5,
    art_y: 38,
    art_w: 24,
    text_x: 33,
    text_y: 44,
    text_w: 45,
    text_size: 74,
    sub_size: 28,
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
    art_asset_id: "",
    art_x: 3,
    art_y: 58,
    art_w: 13,
    text_x: 6,
    text_y: 10,
    text_w: 56,
    text_size: 56,
    sub_size: 40,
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

const SAMPLE_BLOCKS = [
  {
    uid: "sample-coffee",
    question: "Most likely to show up with a coffee in their hand?",
    results_title: "Coffee in hand",
    nominees: [
      { id: "sample-coffee-1", name: "Steffi", votes: 8 },
      { id: "sample-coffee-2", name: "Asher", votes: 6 },
      { id: "sample-coffee-3", name: "Georgie", votes: 4 },
      { id: "sample-coffee-4", name: "Rachel", votes: 2 },
    ],
  },
  {
    uid: "sample-snacks",
    question: "Most likely to bring the best snacks to the party?",
    results_title: "Best snacks",
    nominees: [
      { id: "sample-snacks-1", name: "Marcus", votes: 7 },
      { id: "sample-snacks-2", name: "Priya", votes: 5 },
      { id: "sample-snacks-3", name: "Jonah", votes: 3 },
    ],
  },
  {
    uid: "sample-prayer",
    question: "Most likely to pray the longest prayer?",
    results_title: "Longest prayer",
    nominees: [
      { id: "sample-prayer-1", name: "Steffi & Rachel", votes: 6 },
      { id: "sample-prayer-2", name: "Marcus", votes: 4 },
      { id: "sample-prayer-3", name: "Priya", votes: 3 },
    ],
  },
];

export const SAMPLE_AWARDS = SAMPLE_BLOCKS.map((block, index) => ({
  uid: block.uid,
  order: index,
  question: block.question,
  results_title: block.results_title,
  enabled: true,
  is_bonus: false,
  reveal_asset_id: "",
  nominees: block.nominees.map(({ id, name }) => ({ id, name })),
}));

export const SAMPLE_RESULTS = SAMPLE_BLOCKS.map((block, index) => {
  const tally = withTally(block.nominees);
  return {
    snapshot_id: "rehearsal",
    award_id: block.uid,
    order: index,
    question: block.question,
    results_title: block.results_title,
    is_bonus: false,
    total_votes: tally.total,
    tie: tally.tie,
    nominees: tally.nominees,
  };
});

function withTally(nominees) {
  const total = nominees.reduce((sum, n) => sum + (n.votes || 0), 0);
  const max = nominees.reduce((best, n) => Math.max(best, n.votes || 0), 0);
  const tie = total > 0 && nominees.filter((n) => (n.votes || 0) === max).length > 1;
  return {
    total,
    tie,
    nominees: nominees.map((n) => ({
      id: n.id,
      name: n.name,
      votes: n.votes || 0,
      percent: total ? Math.round(((n.votes || 0) / total) * 100) : 0,
    })),
  };
}