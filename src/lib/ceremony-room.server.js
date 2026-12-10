// Trusted room selection. Never accept a room id from a browser.
const ROOMS = { live: "enam:nextgen-ceremony-live-v3", test: "enam:nextgen-ceremony-test-v3" };
export function eventRoom(base44, event = "live") {
  return base44.asServiceRole.actors.CeremonyRoom(ROOMS[event === "test" || event === "sim" ? "test" : "live"]);
}
export function roomCall(base44, event, op, data = {}) {
  return eventRoom(base44, event).dispatch({ namespace: event === "test" || event === "sim" ? "sim" : "live", op, data });
}
export async function updateEventConfiguration(base44, section, value) {
  await Promise.all(["live", "test"].map(event => roomCall(base44, event, "configuration", { section, value })));
}