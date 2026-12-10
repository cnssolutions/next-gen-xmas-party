import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { DEFAULT_SETTINGS, normalizeSettings } from "@/lib/eventSettings";
import { roomCall, updateEventConfiguration } from "@/lib/ceremony-room.server";

const CONFIG_KEY = "main";

const EDITABLE_KEYS = [
  "heading",
  "description",
  "qr_caption",
  "join_button_label",
  "status_text",
  "join_heading",
  "join_message",
  "show_qr",
  "show_qr_caption",
  "show_join_button",
  "show_status",
  "video_url",
  "poster_url",
  "guest_url",
  "qr_size",
  "font_family",
  "text_size",
  "text_color",
  "accent_color",
  "panel_width",
  "panel_padding",
  "text_align",
  "dimming",
  "mobile_layout",
  "mode",
  "t_nominees",
  "t_suspense",
  "t_reveal",
  "t_applause",
  "t_results",
  "t_winner_delay",
  "playlist",
  "playlist_loop",
  "playlist_shuffle",
  "bgm_url",
  "bgm_volume",
  "winner_sound_url",
  "winner_volume",
  "tree_enabled",
  "tree_url",
  "default_reveal_asset_id",
  "default_bg_video_id",
];

function pickEditable(settings) {
  const out = {};
  for (const key of EDITABLE_KEYS) out[key] = settings[key];
  return out;
}

async function findRecord(base44) {
  // Every phone loads this as it opens, so one read serves the whole room.
  if (settingsCache.value && Date.now() - settingsCache.at < 60000) return settingsCache.value;
  const rows = await base44.entities.EventSettings.filter({ config_key: CONFIG_KEY });
  const list = Array.isArray(rows) ? rows : rows?.items || [];
  const record = list[0] || null;
  settingsCache = { at: Date.now(), value: record };
  return record;
}

/** Every phone loads this on open, so one read serves the whole room. */
let settingsCache = { at: 0, value: null };

/** Public read: the home page, the guest page and the projector all need it. */
export const getEventSettings = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  const result = await roomCall(context.getBase44(), "live", "getEventSettings");
  if (result?.ok === false) throw new Error(result.message || "Event settings are temporarily unavailable");
  return { settings: normalizeSettings(result.settings), hasSaved: result.hasSaved };
});

const settingsSchema = z.object({
  heading: z.string().max(200),
  description: z.string().max(800),
  qr_caption: z.string().max(120),
  join_button_label: z.string().max(120),
  status_text: z.string().max(160),
  join_heading: z.string().max(160),
  join_message: z.string().max(400),
  show_qr: z.boolean(),
  show_qr_caption: z.boolean(),
  show_join_button: z.boolean(),
  show_status: z.boolean(),
  video_url: z.string().max(1200),
  poster_url: z.string().max(1200),
  guest_url: z.string().max(1200),
  qr_size: z.number(),
  font_family: z.string().max(60),
  text_size: z.number(),
  text_color: z.string().max(24),
  accent_color: z.string().max(24),
  panel_width: z.number(),
  panel_padding: z.number(),
  text_align: z.string().max(16),
  dimming: z.number(),
  mobile_layout: z.string().max(16),
  mode: z.string().max(16),
  t_nominees: z.number(),
  t_suspense: z.number(),
  t_reveal: z.number(),
  t_applause: z.number(),
  t_results: z.number(),
  t_winner_delay: z.number(),
  playlist: z
    .array(
      z.object({
        id: z.string().max(80),
        title: z.string().max(120),
        url: z.string().max(1200),
        duration: z.number().min(0).max(7200).optional().default(0),
      }),
    )
    .max(40),
  playlist_loop: z.boolean(),
  playlist_shuffle: z.boolean(),
  bgm_url: z.string().max(1200),
  bgm_volume: z.number(),
  winner_sound_url: z.string().max(1200),
  winner_volume: z.number(),
  tree_enabled: z.boolean(),
  tree_url: z.string().max(1200),
  default_reveal_asset_id: z.string().max(80),
  default_bg_video_id: z.string().max(80),
});

/** Admin only: enforced here as well as in the Admin screen and the entity rules. */
export const saveEventSettings = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ settings: settingsSchema }))
  .handler(async ({ data, context }) => {
    if (context.user?.role !== "admin") {
      setResponseStatus(403);
      throw Object.assign(new Error("Only event admins can save these settings"), { status: 403 });
    }

    const payload = pickEditable(normalizeSettings(data.settings));
    const base44 = context.getBase44().asServiceRole;
    const existing = await findRecord(base44);

    const saved = existing
      ? await base44.entities.EventSettings.update(existing.id, payload)
      : await base44.entities.EventSettings.create({ ...payload, config_key: CONFIG_KEY });
    settingsCache = { at: 0, value: null };
    await updateEventConfiguration(context.getBase44(), "settings", normalizeSettings(saved));

    return { settings: normalizeSettings({ ...DEFAULT_SETTINGS, ...pickEditable(saved) }) };
  });

/** Public: lets every device line its music up on one clock. */
export const getServerTime = createServerFn({ method: "GET" }).handler(() => Date.now());