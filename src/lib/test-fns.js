import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { assertEventAdmin, roomCall } from "@/lib/ceremony-room.server";
const actions = ["status", "verify", "report", "start_live", "open_voting", "close_voting", "next", "end", "restart", "clear_event", "set_joining"];
const command = z.object({ action: z.enum(actions), expected: z.number().int().min(1).max(500).optional(), award_uid: z.string().max(80).optional(), value: z.union([z.boolean(), z.string().max(160), z.number()]).optional() });
async function adminCall(context, op, data = {}) {
  assertEventAdmin(context);
  const result = await roomCall(context.getBase44(), "test", op, data);
  if (result?.reason === "coordinator") throw Object.assign(new Error(result.message), { status: result.status, retryAt: result.retryAt });
  return result;
}
export const startTestEvent = createServerFn({ method: "POST" }).middleware([requireUser])
  .handler(({ context }) => adminCall(context, "startTestEvent"));
export const resetTestEvent = createServerFn({ method: "POST" }).middleware([requireUser])
  .handler(({ context }) => adminCall(context, "resetTestEvent"));
export const testAction = createServerFn({ method: "POST" }).middleware([requireUser]).validator(command)
  .handler(({ data, context }) => adminCall(context, "testControl", data));
export const getDiagnostics = createServerFn({ method: "GET" }).middleware([requireUser])
  .handler(({ context }) => adminCall(context, "getDiagnostics"));
export const getTestLink = createServerFn({ method: "GET" }).middleware([requireUser])
  .handler(({ context }) => adminCall(context, "getTestLink"));
export const setSimEnabled = createServerFn({ method: "POST" }).middleware([requireUser]).validator(z.object({ enabled: z.boolean() }))
  .handler(({ data, context }) => adminCall(context, "setSimEnabled", data));
export const createTestLink = createServerFn({ method: "POST" }).middleware([requireUser])
  .handler(({ context }) => adminCall(context, "createTestLink"));
export const loadTestAction = createServerFn({ method: "POST" }).middleware([requireUser]).validator(command)
  .handler(({ data, context }) => adminCall(context, "testControl", data));
export const linkLoadTestAction = createServerFn({ method: "POST" }).validator(command.extend({ token: z.string().min(8).max(120) }))
  .handler(({ data, context }) => roomCall(context.getBase44(), "test", "testControl", { ...data, link: true }));
export const checkTestLink = createServerFn({ method: "GET" }).validator(z.object({ token: z.string().min(8).max(120) }))
  .handler(({ data, context }) => roomCall(context.getBase44(), "test", "checkTestLink", data));