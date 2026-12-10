import { checkpoint, db, listPages, rows, scope } from "./ceremony-db.js";
import { STATE_DEFAULTS, showLineup } from "./ceremony-state.js";
export async function initialize(room, ns) {
  if (room.meta?.initialized) {
    if (room.meta.ns !== ns) throw new Error("Event namespace mismatch");
    return;
  }
  room.meta = { ns, initialized: false, runId: crypto.randomUUID(), startedAt: new Date().toISOString(), ballotKeys: [], tallies: {}, savedVotes: 0, results: {}, closing: null, projectionPending: false, expected: 0, simEnabled: false, config: {} };
  room.people = {};
  room.ballots = {};
  const settings = await listPages(room, "initialize", "EventSettings", { config_key: "main" });
  const awards = await listPages(room, "initialize", "Award", {});
  const states = await listPages(room, "initialize", "ShowState", { key: ns === "sim" ? "test" : "live" });
  room.meta.config = { settings: settings[0] || {}, awards: showLineup(awards.sort((a,b) => (a.order || 0) - (b.order || 0))), mediaLoaded: false, templates: [], assets: [], videos: [] };
  room.meta.state = { ...STATE_DEFAULTS, ...(states[0] || {}), key: ns === "sim" ? "test" : "live" };
  const people = await listPages(room, "initialize", "Participant", scope(room));
  for (const person of people) if (person.browser_key) room.people[person.browser_key] = person;
  // One migration only. A hibernation/redeploy rehydrates actor storage instead.
  const ballots = await listPages(room, "initialize", "Ballot", scope(room));
  for (const row of ballots.sort((a,b) => String(a.created_date).localeCompare(String(b.created_date)))) {
    if (!row.browser_key) continue;
    const held = room.ballots[row.browser_key] ||= { id: row.id, picks: {}, savedPicks: {}, version: 0, savedVersion: 0, status: row.status || "submitted", savedStatus: row.status || "submitted" };
    for (const pick of row.picks || []) {
      if (!held.picks[pick.award_id]) held.picks[pick.award_id] = pick.nominee_id;
    }
    held.savedPicks = { ...held.picks };
  }
  room.meta.ballotKeys = Object.keys(room.ballots);
  for (const ballot of Object.values(room.ballots)) {
    for (const [uid, nominee] of Object.entries(ballot.savedPicks)) {
      const tally = room.meta.tallies[uid] ||= {};
      tally[nominee] = (tally[nominee] || 0) + 1;
      room.meta.savedVotes += 1;
    }
  }
  const results = await listPages(room, "initialize", "AwardResult", scope(room));
  for (const result of results) room.meta.results[result.award_id] = result;
  if (ns === "sim") {
    const run = (await listPages(room, "initialize", "TestRun", { run_key: "test" }))[0];
    if (run) Object.assign(room.meta, { testRunId: run.id, simEnabled: !!run.sim_enabled, linkToken: run.link_token || "", linkExpiresAt: run.link_expires_at || "" });
  }
  room.meta.initializationReads = Object.values(room.metrics.endpoints).filter(e => e.read).map(e => ({ ...e }));
  room.meta.initialized = true;
  await checkpoint(room, room.meta.ballotKeys);
}
export async function loadMedia(room) {
  if (room.meta.config.mediaLoaded) return;
  const templates = await listPages(room, "getCeremonyBundle", "StageTemplate", {});
  const assets = await listPages(room, "getCeremonyBundle", "Asset", {});
  const videos = await listPages(room, "getCeremonyBundle", "BackgroundVideo", {});
  Object.assign(room.meta.config, { templates, assets, videos, mediaLoaded: true });
  await checkpoint(room);
}
export async function configure(room, data) {
  const { section, value } = data;
  if (["settings", "awards"].includes(section)) room.meta.config[section] = section === "awards" ? showLineup(value) : value;
  else if (["templates", "assets", "videos"].includes(section)) {
    if (value?.reload) { room.meta.config.mediaLoaded = false; }
    else {
      const list = room.meta.config[section] || [];
      room.meta.config[section] = value?.remove ? list.filter(r => r.id !== value.remove) : [...list.filter(r => r.id !== value?.record?.id), value.record];
    }
  } else throw new Error("Unknown configuration section");
  await checkpoint(room);
  return { ok: true };
}
export async function persistTestGate(room) {
  const payload = { run_key: "test", sim_enabled: room.meta.simEnabled, link_token: room.meta.linkToken || "", link_expires_at: room.meta.linkExpiresAt || "", updated_at: new Date().toISOString() };
  if (room.meta.testRunId) await db(room, "testGate", "TestRun", "update", room.meta.testRunId, payload);
  else {
    const saved = await db(room, "testGate", "TestRun", "create", payload);
    room.meta.testRunId = saved.id;
  }
  await checkpoint(room);
}