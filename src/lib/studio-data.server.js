import { rows, sortAwards } from "@/lib/awards";
// Editor reads only; never called by a guest, heartbeat, vote or close.
export async function listAll(base44, entity, query = {}, limit = 500) {
  return rows(await base44.entities[entity].filter(query, { limit }));
}
export async function readAwards(base44) { return sortAwards(await listAll(base44, "Award", {}, 200)); }