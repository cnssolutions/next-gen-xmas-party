import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { normalizeSettings } from "@/lib/eventSettings";
import { assertEventAdmin, roomCall } from "@/lib/ceremony-room.server";

const event = z.enum(["live", "test"]).optional();
const key = z.string().min(6).max(80);
async function readRoom(context, name, data = {}) {
  const result = await roomCall(context.getBase44(), data.event, name, data);
  // The coordinator's own retry time travels with the error, so the phone waits
  // exactly as long as the server asked instead of guessing.
  if (result?.ok === false) throw Object.assign(new Error(result.message || "The event is recovering. Please wait."), { status: result.status || 503, retryAt: result.retryAt });
  return result;
}
export const getCeremonyBundle = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  const bundle = await readRoom(context, "getCeremonyBundle");
  return { ...bundle, settings: normalizeSettings(bundle.settings) };
});
export const getShowState = createServerFn({ method: "GET" }).handler(({ context }) => readRoom(context, "getShowState"));
export const getGuestContext = createServerFn({ method: "GET" })
  .validator(z.object({ browser_key: z.string().max(80), fresh: z.boolean().optional(), hint: z.boolean().optional(), event }))
  .handler(({ data, context }) => readRoom(context, "getGuestContext", data));
export const joinEvent = createServerFn({ method: "POST" })
  .validator(z.object({ browser_key: key, display_name: z.string().trim().min(2).max(24), event }))
  .handler(async ({ data, context }) => {
    const result = await roomCall(context.getBase44(), data.event, "joinEvent", data);
    // A queued join is retryable: throw a 429 so the phone's join retry waits and lands the guest.
    if (result?.pending) throw Object.assign(new Error("Joining, one moment"), { status: 429, retryAt: result.retryAt });
    // The coordinator deferring the write until its window resets is temporary
    // too. It reaches the phone as the same retryable answer, never as a refusal.
    if (result?.ok === false && (Number(result.status) === 429 || result.reason === "coordinator")) {
      throw Object.assign(new Error(result.message || "Joining, one moment"), { status: 429, retryAt: result.retryAt });
    }
    return result;
  });
export const renameGuest = createServerFn({ method: "POST" })
  .validator(z.object({ browser_key: key, display_name: z.string().trim().min(1).max(40), event }))
  .handler(({ data, context }) => roomCall(context.getBase44(), data.event, "renameGuest", data));
export const presenceBeat = createServerFn({ method: "POST" })
  .validator(z.object({ browser_key: key, event }))
  .handler(({ data, context }) => roomCall(context.getBase44(), data.event, "presenceBeat", data));
export const reportGuestIssue = createServerFn({ method: "POST" })
  .validator(z.object({ event }))
  .handler(({ data, context }) => roomCall(context.getBase44(), data.event, "reportGuestIssue"));
export const submitBallot = createServerFn({ method: "POST" })
  .validator(z.object({ browser_key: key, picks: z.array(z.object({ award_id: z.string().min(1).max(80), nominee_id: z.string().min(1).max(80) })).min(1).max(80), final: z.boolean().optional(), run_id: z.string().max(80).optional(), event }))
  .handler(({ data, context }) => roomCall(context.getBase44(), data.event, "submitBallot", data));
export const getHostSummary = createServerFn({ method: "GET" }).middleware([requireUser])
  .handler(({ context }) => { assertEventAdmin(context); return readRoom(context, "getHostSummary"); });
const hostActions = ["start_live", "open_voting", "close_voting", "reveal", "reveal_winner", "next", "back", "pause", "resume", "end", "restart", "set_joining", "set_voting_mode", "set_welcome_messages", "set_music_muted", "set_music_paused", "set_music_playing", "set_music_stopped", "remove_guest", "clear_guests", "clear_event", "play_egg"];
export const hostAction = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ action: z.enum(hostActions), value: z.union([z.boolean(), z.string().max(160), z.number()]).optional(), award_uid: z.string().max(80).optional(), confirm: z.string().max(10).optional(), command_id: z.string().max(80).optional(), expect: z.object({ index: z.number().int().min(0).max(9999), phase: z.enum(["question", "results"]).optional() }).optional(), event }))
  .handler(async ({ data, context }) => {
    assertEventAdmin(context);
    const result = await roomCall(context.getBase44(), data.event, "hostAction", data);
    // A room deployed before the fast-forward existed answers bad_action; replaying
    // the reveal build is the same moment, simply animated. Once the room carries
    // the action this branch never runs.
    if (data.action === "reveal_winner" && result?.reason === "bad_action") {
      return roomCall(context.getBase44(), data.event, "hostAction", { ...data, action: "reveal" });
    }
    return result;
  });