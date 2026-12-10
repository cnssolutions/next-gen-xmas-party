import { checkpoint, readReport } from "./db.js";
import { persistTestGate } from "./bootstrap.js";
import { hostCommand, resetEvent } from "./close.js";
import { loadStatus } from "./views.js";
import { verifyRun } from "./verify.js";
const ALLOWED = ["status", "verify", "report", "clear_event", "set_joining", "start_live", "open_voting", "close_voting", "next", "end", "restart"];
export function linkValid(room, token) { return typeof token === "string" && token.length >= 8 && token === room.meta.linkToken && Date.parse(room.meta.linkExpiresAt || "") > Date.now(); }
export function linkView(room) { return { enabled: !!room.meta.simEnabled, token: room.meta.linkToken || "", expiresAt: room.meta.linkExpiresAt || "" }; }
export async function testControl(room, data) {
  if (room.meta.ns !== "sim") return { ok: false, reason: "wrong_event" };
  if (data.link && !linkValid(room, data.token)) return { ok: false, reason: "link" };
  if (!ALLOWED.includes(data.action)) return { ok: false, reason: "bad_action" };
  if (data.action === "status") return loadStatus(room);
  if (data.action === "report") return readReport(room);
  if (data.action === "verify") return verifyRun(room);
  if (!room.meta.simEnabled) return { ok: false, reason: "disabled" };
  if (data.action === "clear_event" && data.expected) room.meta.state.voting_mode = "live";
  return hostCommand(room, { ...data, value: data.action === "set_joining" ? true : data.value });
}
export async function gateControl(room, op, data) {
  if (op === "getTestLink") return linkView(room);
  if (op === "checkTestLink") { const valid = linkValid(room, data.token); return { valid, enabled: valid && room.meta.simEnabled, expiresAt: valid ? room.meta.linkExpiresAt : "" }; }
  if (op === "createTestLink") { room.meta.linkToken = crypto.randomUUID().replaceAll("-", ""); room.meta.linkExpiresAt = new Date(Date.now() + 12*60*60*1000).toISOString(); }
  if (op === "setSimEnabled") { room.meta.simEnabled = data.enabled === true; if (!room.meta.simEnabled) await hostCommand(room, { action: "end" }); }
  if (op === "startTestEvent") { room.meta.simEnabled = true; await resetEvent(room, "clear_event"); room.meta.state.voting_mode = "live"; room.meta.state.joining_open = true; }
  if (op === "resetTestEvent") await resetEvent(room, "clear_event");
  await checkpoint(room);
  await persistTestGate(room);
  return { ok: true, ...linkView(room), run: { status: "running" } };
}