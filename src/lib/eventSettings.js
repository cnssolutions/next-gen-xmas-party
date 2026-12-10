import { REVEAL_FILL_MS } from "@/lib/reveal";

export const DEFAULT_VIDEO_URL =
  "https://media.base44.com/videos/public/user_692227a9dea100a6f5ddcfe4/14fb7a382c188a86efc33609b6f78fd1_hf_20261209_184424_61e3c152-7066-432f-bc0e-faf6445cdd3f.mp4";

export const DEFAULT_POSTER_URL =
  "https://media.base44.com/images/public/user_692227a9dea100a6f5ddcfe4/35a24aa29c9b367d0f193c2b912d703b_image.png";

export const FONT_OPTIONS = [
  { value: "Lora", label: "Lora (warm serif)", stack: '"Lora", Georgia, "Times New Roman", serif' },
  {
    value: "Playfair Display",
    label: "Playfair Display (bold serif)",
    stack: '"Playfair Display", Georgia, "Times New Roman", serif',
  },
  {
    value: "Cormorant Garamond",
    label: "Cormorant Garamond (elegant serif)",
    stack: '"Cormorant Garamond", Georgia, "Times New Roman", serif',
  },
  { value: "Inter", label: "Inter (clean sans)", stack: '"Inter", system-ui, sans-serif' },
];

export const ALIGN_OPTIONS = [
  { value: "left", label: "Left" },
  { value: "center", label: "Centered" },
];

export const MOBILE_LAYOUT_OPTIONS = [
  { value: "below", label: "Copy below the fireplace" },
  { value: "overlay", label: "Copy over the fireplace" },
];

export const DEFAULT_SETTINGS = {
  config_key: "main",
  heading: "Welcome to the party!",
  description:
    "Tonight we’re celebrating our Next Gen teams with Christmas awards. Scan the code to open the event on your phone.",
  qr_caption: "Scan to join",
  join_button_label: "Join on this phone",
  status_text: "Voting opens soon",
  join_heading: "You’re in!",
  join_message: "Voting opens soon.",
  show_qr: true,
  show_qr_caption: true,
  show_join_button: true,
  show_status: true,
  video_url: DEFAULT_VIDEO_URL,
  poster_url: DEFAULT_POSTER_URL,
  // The published app's own /join address: never a preview or localhost link.
  guest_url: "https://nextgenparty.base44.app/join",
  qr_size: 150,
  font_family: "Lora",
  text_size: 52,
  text_color: "#f7efdd",
  accent_color: "#c9a45f",
  panel_width: 42,
  panel_padding: 56,
  text_align: "left",
  dimming: 0,
  mobile_layout: "below",
  // Ceremony: manual is the default, one host press at a time.
  mode: "manual",
  t_nominees: 7,
  t_suspense: 2,
  t_reveal: 1,
  t_applause: 8,
  t_results: 14,
  t_winner_delay: 1,
  playlist: [],
  playlist_loop: true,
  playlist_shuffle: false,
  bgm_url: "",
  bgm_volume: 35,
  winner_sound_url: "",
  winner_volume: 70,
  tree_enabled: false,
  tree_url: "",
  default_reveal_asset_id: "",
  default_bg_video_id: "",
};

const clampNumber = (value, fallback, min, max) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

function normalizePlaylist(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((track) => track && typeof track.url === "string" && track.url.trim())
    .slice(0, 40)
    .map((track, index) => ({
      id: typeof track.id === "string" && track.id ? track.id : `track-${index}`,
      title: typeof track.title === "string" ? track.title.slice(0, 120) : "",
      url: track.url.trim().slice(0, 1200),
      duration: Number(track.duration) > 0 ? Number(track.duration) : 0,
    }));
}

export function normalizeSettings(raw) {
  const merged = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  const text = (key) => (typeof merged[key] === "string" ? merged[key] : DEFAULT_SETTINGS[key]);
  return {
    ...merged,
    heading: text("heading"),
    description: text("description"),
    qr_caption: text("qr_caption"),
    join_button_label: text("join_button_label"),
    status_text: text("status_text"),
    join_heading: text("join_heading"),
    join_message: text("join_message"),
    video_url: text("video_url"),
    poster_url: text("poster_url"),
    guest_url: text("guest_url").trim(),
    text_color: text("text_color") || DEFAULT_SETTINGS.text_color,
    accent_color: text("accent_color") || DEFAULT_SETTINGS.accent_color,
    font_family: FONT_OPTIONS.some((f) => f.value === merged.font_family)
      ? merged.font_family
      : DEFAULT_SETTINGS.font_family,
    text_align: merged.text_align === "center" ? "center" : "left",
    mobile_layout: merged.mobile_layout === "overlay" ? "overlay" : "below",
    show_qr: !!merged.show_qr,
    show_qr_caption: !!merged.show_qr_caption,
    show_join_button: !!merged.show_join_button,
    show_status: !!merged.show_status,
    qr_size: clampNumber(merged.qr_size, DEFAULT_SETTINGS.qr_size, 60, 400),
    text_size: clampNumber(merged.text_size, DEFAULT_SETTINGS.text_size, 24, 120),
    panel_width: clampNumber(merged.panel_width, DEFAULT_SETTINGS.panel_width, 25, 70),
    panel_padding: clampNumber(merged.panel_padding, DEFAULT_SETTINGS.panel_padding, 16, 140),
    dimming: clampNumber(merged.dimming, DEFAULT_SETTINGS.dimming, 0, 80),
    mode: merged.mode === "manual" ? "manual" : "timer",
    t_nominees: clampNumber(merged.t_nominees, DEFAULT_SETTINGS.t_nominees, 1, 120),
    t_suspense: clampNumber(merged.t_suspense, DEFAULT_SETTINGS.t_suspense, 0, 60),
    t_reveal: clampNumber(merged.t_reveal, DEFAULT_SETTINGS.t_reveal, 0, 60),
    t_applause: clampNumber(merged.t_applause, DEFAULT_SETTINGS.t_applause, 0, 120),
    t_results: clampNumber(merged.t_results, DEFAULT_SETTINGS.t_results, 1, 120),
    t_winner_delay: clampNumber(merged.t_winner_delay, DEFAULT_SETTINGS.t_winner_delay, 0, 30),
    playlist: normalizePlaylist(merged.playlist),
    playlist_loop: merged.playlist_loop !== false,
    playlist_shuffle: !!merged.playlist_shuffle,
    bgm_url: text("bgm_url"),
    winner_sound_url: text("winner_sound_url"),
    tree_url: text("tree_url"),
    default_reveal_asset_id: text("default_reveal_asset_id"),
    default_bg_video_id: text("default_bg_video_id"),
    bgm_volume: clampNumber(merged.bgm_volume, DEFAULT_SETTINGS.bgm_volume, 0, 100),
    winner_volume: clampNumber(merged.winner_volume, DEFAULT_SETTINGS.winner_volume, 0, 100),
    tree_enabled: !!merged.tree_enabled,
  };
}

/** Seconds each phase holds, in show order: question → results (fill + applause hold). */
export function phaseSeconds(settings, phase) {
  const s = settings || DEFAULT_SETTINGS;
  if (phase === "question") return s.t_nominees;
  if (phase === "applause") return s.t_applause;
  // The poll results ARE the reveal: the fill, then the applause hold.
  if (phase === "results") return (REVEAL_FILL_MS + s.t_applause * 1000) / 1000;
  return 5;
}

export function fontStack(name) {
  const found = FONT_OPTIONS.find((f) => f.value === name);
  return (found || FONT_OPTIONS[0]).stack;
}

/** A guest link we are willing to put inside the event QR: real http(s), never a preview host. */
export function isUsableGuestUrl(value) {
  const raw = (value || "").trim();
  if (!raw) return false;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(host)) return false;
  if (host.endsWith(".local") || host.endsWith(".base44.dev")) return false;
  if (host.includes("preview") || host.includes("editor") || host.includes("sandbox")) return false;
  return true;
}

/**
 * The published app's own address, even while the editor preview is open.
 * The preview runs on preview--<app>, so the app anyone can open is the same
 * address without that prefix. Empty on the server, where there is no window.
 */
export function publicAppOrigin() {
  if (typeof window === "undefined") return "";
  const { protocol, host } = window.location;
  return `${protocol}//${host.replace(/^preview--/, "")}`;
}

/** Where the QR and the "Join on this phone" button both point. */
export function guestLink(settings) {
  const raw = (settings?.guest_url || "").trim();
  return isUsableGuestUrl(raw) ? raw : "/join";
}

export function qrImageUrl(url) {
  const data = encodeURIComponent(url);
  return `https://api.qrserver.com/v1/create-qr-code/?size=600x600&qzone=2&color=111111&bgcolor=ffffff&data=${data}`;
}