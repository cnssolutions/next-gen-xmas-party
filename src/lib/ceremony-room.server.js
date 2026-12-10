import { setResponseStatus } from "@tanstack/react-start/server";

export function assertEventAdmin(context) {
  if (context.user?.role !== "admin") {
    setResponseStatus(403);
    throw Object.assign(new Error("Only event admins can do that"), { status: 403 });
  }
}
// Trusted room selection. Never accept a room id from a browser.
const ROOMS = { live: "enam:nextgen-ceremony-live-v3", test: "enam:nextgen-ceremony-test-v3" };
export function eventRoom(base44, event = "live") {
  return base44.asServiceRole.actors.CeremonyRoom(ROOMS[event === "test" || event === "sim" ? "test" : "live"]);
}
export function roomCall(base44, event, op, data = {}) {
  return eventRoom(base44, event).dispatch({ namespace: event === "test" || event === "sim" ? "sim" : "live", op, data });
}
export async function updateEventConfiguration(base44, section, value) {
  const results = await Promise.all(["live", "test"].map(event => roomCall(base44, event, "configuration", { section, value })));
  const failed = results.find(result => result?.ok === false);
  if (failed) throw new Error(failed.message || "The event configuration has not synchronized yet. Save again to resume.");
}