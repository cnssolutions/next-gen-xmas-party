import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { sortAwards } from "@/lib/awards";
import { listAll, readAwards } from "@/lib/studio-data.server";
import { updateEventConfiguration } from "@/lib/ceremony-room.server";

function assertAdmin(context) {
  if (context.user?.role !== "admin") {
    setResponseStatus(403);
    throw Object.assign(new Error("Only event admins can do that"), { status: 403 });
  }
}

/**
 * The questions, the stage templates and the artwork library. Split out of the
 * show's own module so the live event and the admin screens never share one
 * oversized file.
 */

const nomineeSchema = z.object({ id: z.string().max(80), name: z.string().max(120) });

const bgVideoSchema = z.object({
  moment: z.enum(["question", "results", "winner"]),
  video_id: z.string().max(80),
  start: z.enum(["moment", "delay", "manual"]),
  delay: z.number().min(0).max(120),
  loop: z.boolean(),
});

const awardSchema = z.object({
  uid: z.string().max(80),
  question: z.string().max(300),
  results_title: z.string().max(120),
  enabled: z.boolean(),
  is_bonus: z.boolean(),
  reveal_asset_id: z.string().max(80),
  nominees: z.array(nomineeSchema).max(40),
  bg_videos: z.array(bgVideoSchema).max(3),
});

export const getLineup = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44().asServiceRole;
    return { awards: await readAwards(base44) };
  });

export const saveAwards = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ awards: z.array(awardSchema).max(80) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const existing = await listAll(base44, "Award", {}, 200);
    const byUid = new Map(existing.map((record) => [record.uid, record]));

    const keep = new Set();
    const jobs = data.awards.map((award, index) => {
      keep.add(award.uid);
      const payload = {
        uid: award.uid,
        order: index,
        question: award.question,
        results_title: award.results_title,
        enabled: award.enabled,
        is_bonus: award.is_bonus,
        reveal_asset_id: award.reveal_asset_id,
        nominees: award.nominees,
        bg_videos: award.bg_videos,
      };
      const found = byUid.get(award.uid);
      return found
        ? base44.entities.Award.update(found.id, payload)
        : base44.entities.Award.create(payload);
    });

    const saved = await Promise.all(jobs);
    const removed = existing.filter((record) => !keep.has(record.uid));
    await Promise.all(removed.map((record) => base44.entities.Award.delete(record.id)));
    await updateEventConfiguration(context.getBase44(), "awards", sortAwards(saved));

    return { awards: sortAwards(saved) };
  });

/* ------------------------------------------------------- studio: templates */

const templateSchema = z.object({
  key: z.enum(["question", "reveal", "results"]),
  font_family: z.string().max(60),
  art_asset_id: z.string().max(80),
  art_x: z.number(),
  art_y: z.number(),
  art_w: z.number(),
  text_x: z.number(),
  text_y: z.number(),
  text_w: z.number(),
  text_size: z.number(),
  sub_size: z.number(),
  support_size: z.number(),
  line_gap: z.number(),
  panel_opacity: z.number(),
  panel_pad: z.number(),
  text_align: z.enum(["left", "center", "right"]),
  text_color: z.string().max(24),
  stocking_empty_id: z.string().max(80),
  stocking_full_id: z.string().max(80),
  stocking_x: z.number(),
  stocking_y: z.number(),
  stocking_w: z.number(),
  stocking_h: z.number(),
});

export const getStudio = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44().asServiceRole;
    const [templates, assets] = await Promise.all([
      listAll(base44, "StageTemplate", {}, 20),
      listAll(base44, "Asset", {}, 200),
    ]);
    return { templates, assets };
  });

export const saveTemplate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ template: templateSchema }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const existing = await listAll(base44, "StageTemplate", { key: data.template.key }, 5);
    const saved = existing[0]
      ? await base44.entities.StageTemplate.update(existing[0].id, data.template)
      : await base44.entities.StageTemplate.create(data.template);
    await updateEventConfiguration(context.getBase44(), "templates", { record: saved });
    return { template: saved };
  });

export const createAsset = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      name: z.string().max(120),
      kind: z.enum(["image", "video", "audio"]),
      url: z.string().max(1200),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const asset = await base44.entities.Asset.create(data);
    await updateEventConfiguration(context.getBase44(), "assets", { record: asset });
    return { asset };
  });

export const deleteAsset = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    await base44.entities.Asset.delete(data.id);
    await updateEventConfiguration(context.getBase44(), "assets", { remove: data.id });
    return { ok: true };
  });