import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { rows } from "@/lib/awards";
import { updateEventConfiguration } from "@/lib/ceremony-room.server";

function assertAdmin(context) {
  if (context.user?.role !== "admin") {
    setResponseStatus(403);
    throw Object.assign(new Error("Only event admins can change the clip library"), { status: 403 });
  }
}

/** The library the projector picks its backgrounds from. */
export const getBackgroundVideos = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const result = await context
      .getBase44()
      .asServiceRole.entities.BackgroundVideo.filter({}, { limit: 200 });
    return { videos: rows(result) };
  });

export const saveBackgroundVideo = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(80).optional(),
      name: z.string().max(120),
      url: z.string().max(1200),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const payload = { name: data.name, url: data.url };
    const video = data.id
      ? await base44.entities.BackgroundVideo.update(data.id, payload)
      : await base44.entities.BackgroundVideo.create(payload);
    await updateEventConfiguration(context.getBase44(), "videos", { record: video });
    return { video };
  });

export const deleteBackgroundVideo = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    await context.getBase44().asServiceRole.entities.BackgroundVideo.delete(data.id);
    await updateEventConfiguration(context.getBase44(), "videos", { remove: data.id });
    return { ok: true };
  });