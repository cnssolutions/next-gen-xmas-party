/**
 * Projector background clips: one library of videos, and for each question one
 * assignment per show moment. Everything here is pure, so the Admin preview, the
 * rehearsal and the live projector all resolve a moment the same way.
 */

export const BG_MOMENTS = [
  {
    key: "question",
    label: "Question",
    hint: "While the question and the nominees are on screen.",
  },
  {
    key: "results",
    label: "Results reveal",
    hint: "While the stockings fill.",
  },
  {
    key: "winner",
    label: "Winner",
    hint: "Once the fill settles and the winner stands out.",
  },
];

export const START_MODES = [
  { value: "moment", label: "When the moment starts" },
  { value: "delay", label: "After a delay I set" },
  { value: "manual", label: "When I press Play Easter egg" },
];

const MOMENT_KEYS = BG_MOMENTS.map((moment) => moment.key);

export const emptyAssignment = (moment = "question") => ({
  moment,
  video_id: "",
  start: "moment",
  delay: 0,
  loop: true,
});

export function normalizeAssignments(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((entry) => entry && MOMENT_KEYS.includes(entry.moment))
    .map((entry) => ({
      moment: entry.moment,
      video_id: typeof entry.video_id === "string" ? entry.video_id : "",
      start: START_MODES.some((mode) => mode.value === entry.start) ? entry.start : "moment",
      delay: Math.min(120, Math.max(0, Math.round(Number(entry.delay) || 0))),
      loop: entry.loop !== false,
    }));
}

export function assignmentFor(award, moment) {
  const found = normalizeAssignments(award?.bg_videos).find((entry) => entry.moment === moment);
  return found || emptyAssignment(moment);
}

/** The award's assignment list with one moment changed; an empty pick clears it. */
export function setAssignment(award, moment, patch) {
  const current = normalizeAssignments(award?.bg_videos);
  const next = { ...assignmentFor(award, moment), ...patch, moment };
  const rest = current.filter((entry) => entry.moment !== moment);
  return next.video_id ? [...rest, next] : rest;
}

/** "awardUid|moment|token" → the moment the host pressed for, or null. */
export function parseCue(raw) {
  const [awardUid, moment] = String(raw || "").split("|");
  if (!awardUid || !MOMENT_KEYS.includes(moment)) return null;
  return { awardUid, moment };
}

/**
 * Why a file will not play, in plain words, or "" when it will. Checked before
 * the upload so a clip that browsers cannot decode is refused up front.
 */
export function unplayableReason(file) {
  if (!file) return "Pick a video file.";
  const type = String(file.type || "");
  if (!type.startsWith("video/")) return "That is not a video file.";
  const probe = document.createElement("video");
  if (!probe.canPlayType(type)) {
    return "That format will not play in browsers. Use an MP4 (H.264).";
  }
  return "";
}

const fallbackClip = (video) => (video ? { id: video.id, url: video.url, loop: true } : null);

/**
 * The clip that belongs on screen right now, or null to leave the fireplace
 * showing. Nothing random: only the clip assigned to this exact moment.
 */
export function clipFor({ award, moment, videos, settings, elapsedMs = 0, cue = null }) {
  const list = Array.isArray(videos) ? videos : [];
  const byId = new Map(list.map((video) => [video.id, video]));
  const fallback = fallbackClip(byId.get(settings?.default_bg_video_id) || null);
  const entry = assignmentFor(award, moment);
  const chosen = entry.video_id ? byId.get(entry.video_id) || null : null;

  // An unassigned moment keeps the default background, never a random clip.
  if (!chosen) return fallback;

  if (entry.start === "manual") {
    const triggered = !!cue && cue.awardUid === award?.uid && cue.moment === moment;
    if (!triggered) return fallback;
  }

  if (entry.start === "delay" && elapsedMs < entry.delay * 1000) return fallback;

  return { id: chosen.id, url: chosen.url, loop: entry.loop };
}