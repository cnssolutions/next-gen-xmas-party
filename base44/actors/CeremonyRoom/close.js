import { blankMetrics, checkpoint, db, listPages, retryTime, scope } from "./db.js";
import { actionPatch, ACTIONS } from "./actions.js";
import { STATE_DEFAULTS, toPublicState } from "./state.js";
import { flushBallots } from "./ledger.js";
export async function projectState(room, endpoint = "hostAction") {
  if (!room.meta.projectionPending) return;
  const state = room.meta.state;
  const payload = Object.fromEntries([...Object.keys(STATE_DEFAULTS), "closed_at"].filter(key => state[key] !== undefined).map(key => [key, state[key]]));
  if (!state.id && room.meta.stateCreating) { const found = await listPages(room, "stateRecovery", "ShowState", { key: state.key }); if (found[0]) state.id = found[0].id; }
  if (state.id) await db(room, endpoint, "ShowState", "update", state.id, payload);
  else { room.meta.stateCreating = true; await checkpoint(room); const saved = await db(room, endpoint, "ShowState", "create", payload); state.id = saved.id; room.meta.stateCreating = false; }
  room.meta.projectionPending = false;
  await checkpoint(room);
}
function resultFor(room, award, snapshotId) {
  const counts = room.meta.tallies[award.uid] || {};
  const nominees = (award.nominees || []).map(n => ({ id: n.id, name: n.name, votes: counts[n.id] || 0 }));
  const total = nominees.reduce((n,item) => n + item.votes, 0);
  const exact = nominees.map(n => total ? n.votes / total * 100 : 0), percents = exact.map(Math.floor);
  const order = exact.map((n,i) => ({ i, fraction: n - Math.floor(n) })).sort((a,b) => b.fraction-a.fraction);
  let left = total ? 100 - percents.reduce((n,p) => n+p, 0) : 0;
  for (let i=0; left>0; i++,left--) percents[order[i % order.length].i]++;
  const max = Math.max(0, ...nominees.map(n => n.votes));
  return { namespace: room.meta.ns, snapshot_id: snapshotId, award_id: award.uid, order: room.meta.config.awards.findIndex(a => a.uid === award.uid), question: award.question, results_title: award.results_title || award.question, is_bonus: !!award.is_bonus, total_votes: total, tie: total > 0 && nominees.filter(n => n.votes === max).length > 1, nominees: nominees.map((n,i) => ({ ...n, percent: percents[i] })) };
}
export function closingReply(room) { return { ok: true, pending: !!room.meta.closing, recoverable: !!room.meta.closing, retryAt: room.meta.closing?.retryAt || 0, closing: room.meta.closing ? { ...room.meta.closing } : null, state: toPublicState(room.meta.state), message: room.meta.closing ? "Closing is saved and will resume automatically." : "Voting closed. Results are revealing." }; }
export async function resumeClose(room) {
  const job = room.meta.closing;
  if (!job) return closingReply(room);
  if (job.retryAt > Date.now()) return closingReply(room);
  try {
    if (job.stage === "flush") { await flushBallots(room); job.stage = "results"; await checkpoint(room); }
    if (job.stage === "results") {
      for (const award of room.meta.config.awards.filter(a => job.awards.includes(a.uid))) {
        if (room.meta.results[award.uid]?.snapshot_id === job.snapshotId) continue;
        const payload = resultFor(room, award, job.snapshotId);
        // Always look for a row this snapshot already wrote before writing one. A checkpoint that
        // fails rolls memory back to the last committed head, so no marker is trusted for this.
        let saved = (await listPages(room, "closeRecovery", "AwardResult", { ...scope(room), snapshot_id: job.snapshotId, award_id: award.uid }))[0];
        if (!saved) {
          const previous = room.meta.results[award.uid];
          saved = previous?.id ? await db(room, "close_voting", "AwardResult", "update", previous.id, payload) : await db(room, "close_voting", "AwardResult", "create", payload);
        }
        room.meta.results[award.uid] = { ...payload, ...saved };
        await checkpoint(room);
      }
      Object.assign(room.meta.state, { voting_status: "closed", phase: room.meta.state.voting_mode === "pre" ? "question" : "results", paused: false, phase_started_at: Date.now(), phase_offset_ms: 0, snapshot_id: job.snapshotId, closed_at: new Date().toISOString(), bg_cue: "" });
      room.meta.projectionPending = true;
      job.stage = "publish";
      await checkpoint(room);
    }
    if (job.stage === "publish") {
      await projectState(room, "close_voting");
      room.meta.lastClosed = { awardUid: job.awardUid, snapshotId: job.snapshotId };
      room.meta.closing = null;
      await checkpoint(room);
      await room.cancelSchedule("close");
    }
  } catch (error) { job.retryAt = retryTime(error); job.error = String(error?.message || "Persistence interrupted").slice(0,240); await checkpoint(room); await room.schedule("close", job.retryAt); }
  return closingReply(room);
}
export async function beginClose(room, expectedAward) {
  if (room.meta.closing) return resumeClose(room);
  const state = room.meta.state;
  if (expectedAward && expectedAward !== state.current_award_uid) return { ok: false, reason: "stale_question" };
  if (room.meta.lastClosed?.awardUid === state.current_award_uid && state.phase === "results") return closingReply(room);
  const award = room.meta.config.awards.find(a => a.uid === state.current_award_uid) || room.meta.config.awards[state.index];
  if (!award) return { ok: false, reason: "no_awards" };
  room.meta.closing = { awardUid: award.uid, awards: state.voting_mode === "pre" ? room.meta.config.awards.map(a => a.uid) : [award.uid], snapshotId: crypto.randomUUID(), stage: "flush", retryAt: 0 };
  state.voting_status = "closed";
  await checkpoint(room);
  await room.schedule("close", Date.now() + 1000);
  return resumeClose(room);
}
export async function resetEvent(room, action, expected = 0) {
  const oldKeys = room.meta.ballotKeys;
  if (action === "clear_event") {
    const { windows, blocked } = room.metrics;
    room.metrics = { ...blankMetrics(), windows, blocked };
    room.meta.startedAt = new Date().toISOString();
    room.meta.expected = expected;
  }
  await db(room, action, "Ballot", "deleteMany", scope(room));
  if (action !== "clear_guests") await db(room, action, "AwardResult", "deleteMany", { ...scope(room), snapshot_id: { $exists: true } });
  if (action !== "restart") { await db(room, action, "Participant", "deleteMany", scope(room)); room.people = {}; }
  room.ballots = {};
  Object.assign(room.meta, { runId: crypto.randomUUID(), ballotKeys: [], tallies: {}, savedVotes: 0, closing: null, creating: null, voteRetryAt: 0, verification: null, lastClosed: null });
  if (action !== "clear_guests") { room.meta.results = {}; Object.assign(room.meta.state, { voting_status: "waiting", show_kind: "", phase: "question", paused: false, phase_started_at: 0, phase_offset_ms: 0, index: 0, current_award_uid: "", snapshot_id: "", closed_at: "", bg_cue: "" }); }
  room.meta.projectionPending = true;
  await checkpoint(room, oldKeys);
  await room.cancelSchedule("votes");
  await room.cancelSchedule("close");
  await projectState(room, action);
  return { ok: true, state: toPublicState(room.meta.state), message: action === "restart" ? "Game restarted. Guests are still in." : "Event data cleared." };
}
export async function removeGuest(room, key) {
  if (typeof key !== "string") return { ok: false, reason: "no_guest" };
  const person = room.people[key];
  if (!person) return { ok: true };
  await db(room, "remove_guest", "Participant", "deleteMany", { ...scope(room), browser_key: key });
  await db(room, "remove_guest", "Ballot", "deleteMany", { ...scope(room), browser_key: key });
  for (const [uid, nominee] of Object.entries(room.ballots[key]?.savedPicks || {})) { room.meta.tallies[uid][nominee] -= 1; room.meta.savedVotes -= 1; }
  delete room.people[key]; delete room.ballots[key];
  room.meta.ballotKeys = room.meta.ballotKeys.filter(k => k !== key);
  await checkpoint(room, [key]);
  return { ok: true, message: "Guest removed." };
}
const DESTRUCTIVE = ["clear_event", "clear_guests", "restart"];
// How many tap identities the room remembers. Two presenters, a retried request
// and a double tap all fit well inside this.
const APPLIED_LIMIT = 40;
export async function hostCommand(room, data) {
  const { action, value } = data;
  if (!ACTIONS.includes(action)) return { ok: false, reason: "bad_action" };
  // A tap is applied at most once, however many times it reaches the room. A
  // retried request carries the same id, so it answers with the current state
  // instead of moving the show a second time.
  const commandId = typeof data.command_id === "string" ? data.command_id.slice(0, 80) : "";
  const applied = room.meta.appliedCommands || [];
  if (commandId && applied.includes(commandId)) return { ok: true, duplicate: true, state: toPublicState(room.meta.state), message: "Already applied." };
  // A command aimed at a stage the show has left is dropped, never applied late:
  // a delayed tap must not close or reveal a question it never saw.
  const expect = data.expect;
  if (expect && (Number(expect.index) !== (Number(room.meta.state.index) || 0) || (expect.phase && expect.phase !== (room.meta.state.phase || "question")))) {
    return { ok: false, reason: "stale", state: toPublicState(room.meta.state), message: "The show has moved on. Check the screen." };
  }
  if (room.meta.ns === "live" && DESTRUCTIVE.includes(action) && data.confirm !== "LIVE") return { ok: false, reason: "confirm_required", message: "That would erase live guests or votes. Confirm it on the host screen first." };
  if (["clear_event", "clear_guests", "restart"].includes(action)) return resetEvent(room, action, data.expected || 0);
  if (action === "remove_guest") return removeGuest(room, Object.keys(room.people).find(key => room.people[key].id === value));
  if (action === "close_voting") return beginClose(room, data.award_uid);
  if (room.meta.closing && !["pause", "end"].includes(action) && !action.startsWith("set_music")) { const resumed = await resumeClose(room); if (resumed.pending) return resumed; }
  if (data.award_uid && data.award_uid !== room.meta.state.current_award_uid) return { ok: true, state: toPublicState(room.meta.state), message: "This action was already applied." };
  const lineup = room.meta.config.awards;
  if (["start_live", "open_voting", "next", "back", "reveal"].includes(action) && !lineup.length) return { ok: false, reason: "no_awards" };
  const result = actionPatch(room.meta.state, lineup, action, value);
  if (result.error) return { ok: false, reason: result.error };
  Object.assign(room.meta.state, result.patch);
  if (action === "end") room.meta.endedAt = new Date().toISOString();
  // Remembered before the write, so a response lost on the way back still leaves
  // the retry with nothing left to do.
  if (commandId) room.meta.appliedCommands = [...applied, commandId].slice(-APPLIED_LIMIT);
  room.meta.projectionPending = true;
  await checkpoint(room);
  try { await projectState(room); }
  catch (error) { await room.schedule("projection", retryTime(error)); return { ok: true, pending: true, recoverable: true, retryAt: retryTime(error), state: toPublicState(room.meta.state), message: "The change is saved; screen synchronization will resume automatically." }; }
  return { ok: true, state: toPublicState(room.meta.state), message: action === "next" ? `Question ${room.meta.state.index + 1} of ${lineup.length}.` : "Event updated." };
}