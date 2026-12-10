import { checkpoint, db, listPages, rows, retryTime, scope } from "./db.js";
import { guestView, publicState } from "./views.js";
export async function joinGuest(room, data, rename = false) {
  const key = data.browser_key, existing = room.people[key], oldName = existing?.display_name;
  if (room.meta.ns === "sim" && !room.meta.simEnabled) return { ok: false, reason: "disabled" };
  if (rename && !existing) return { ok: false, reason: "not_joined" };
  if (!existing && (!room.meta.state.joining_open || Object.keys(room.people).length >= 500)) return { ok: false, reason: "closed" };
  const now = new Date().toISOString();
  const person = existing || { browser_key: key, namespace: room.meta.ns, joined_at: now };
  person.display_name = data.display_name;
  person.last_seen = now;
  room.people[key] = person;
  await checkpoint(room);
  if (!person.id && person.writing) {
    const found = await listPages(room, "joinRecovery", "Participant", { ...scope(room), browser_key: key });
    if (found[0]) person.id = found[0].id;
  }
  const payload = { browser_key: key, namespace: room.meta.ns, display_name: person.display_name, joined_at: person.joined_at, last_seen: now };
  if (!person.id) {
    person.writing = true;
    await checkpoint(room);
    const saved = await db(room, "joinEvent", "Participant", "create", payload);
    person.id = saved.id;
    person.writing = false;
    room.metrics.joins += 1;
  } else if (rename || oldName !== data.display_name) await db(room, "renameGuest", "Participant", "update", person.id, payload);
  await checkpoint(room);
  return { ok: true, returning: !!existing, context: guestView(room, key) };
}
export async function acceptVote(room, data) {
  room.metrics.attempts += 1;
  const key = data.browser_key, state = publicState(room);
  const fail = async reason => { room.metrics.votesFail += 1; await checkpoint(room); return { ok: false, reason }; };
  if (data.run_id && data.run_id !== room.meta.runId) return fail("stale_run");
  if (room.meta.ns === "sim" && !room.meta.simEnabled) return fail("disabled");
  if (!room.people[key]?.id) return fail("join");
  const ballot = room.ballots[key] || { id: "", picks: {}, savedPicks: {}, version: 0, savedVersion: 0, status: "draft", savedStatus: "draft" };
  const duplicate = data.picks.length > 0 && data.picks.every(p => ballot.picks[p.award_id] === p.nominee_id) && (!data.final || ballot.status === "submitted");
  if (duplicate) { room.metrics.duplicates += 1; await checkpoint(room); return { ok: true, key, version: ballot.version, runId: room.meta.runId, duplicate: true }; }
  if (state.votingStatus !== "open" || room.meta.closing) return fail("closed");
  const allowed = new Map(room.meta.config.awards.map(a => [a.uid, new Set((a.nominees || []).map(n => n.id))]));
  let accepted = 0;
  for (const pick of data.picks) {
    if (!allowed.get(pick.award_id)?.has(pick.nominee_id)) continue;
    if (state.votingMode === "live" && (state.phase !== "question" || pick.award_id !== state.currentAwardUid)) continue;
    if (ballot.picks[pick.award_id] && (state.votingMode === "live" || ballot.status === "submitted")) continue;
    ballot.picks[pick.award_id] = pick.nominee_id;
    accepted += 1;
  }
  if (!accepted && !duplicate && !(data.final && Object.keys(ballot.picks).length)) return fail("empty");
  ballot.status = state.votingMode === "live" || data.final ? "submitted" : "draft";
  ballot.version += 1;
  room.ballots[key] = ballot;
  if (!room.meta.ballotKeys.includes(key)) room.meta.ballotKeys.push(key);
  await checkpoint(room, [key]);
  await room.schedule("votes", Date.now() + 1000);
  return { ok: true, key, version: ballot.version, runId: room.meta.runId, duplicate: false };
}
function payloadFor(room, key) {
  const ballot = room.ballots[key];
  return { browser_key: key, namespace: room.meta.ns, run_id: room.meta.runId, ledger_key: `${room.meta.runId}:${key}`, revision: ballot.version, mode: room.meta.state.voting_mode, picks: Object.entries(ballot.picks).map(([award_id,nominee_id]) => ({ award_id, nominee_id })), status: ballot.status, submitted_at: new Date().toISOString() };
}
function commitBallot(room, key) {
  const ballot = room.ballots[key];
  const live = room.meta.state.voting_mode !== "pre";
  if (live || ballot.savedStatus === "submitted") for (const [uid, nominee] of Object.entries(ballot.savedPicks)) { room.meta.tallies[uid][nominee] -= 1; room.meta.savedVotes -= 1; }
  if (live || ballot.status === "submitted") for (const [uid, nominee] of Object.entries(ballot.picks)) { const tally = room.meta.tallies[uid] ||= {}; tally[nominee] = (tally[nominee] || 0) + 1; room.meta.savedVotes += 1; }
  ballot.savedPicks = { ...ballot.picks };
  ballot.savedVersion = ballot.version;
  ballot.savedStatus = ballot.status;
}
export async function flushBallots(room) {
  if ((room.meta.voteRetryAt || 0) > Date.now()) throw Object.assign(new Error("Vote persistence is waiting for its retry window"), { status: 429, deferred: true, retryAt: room.meta.voteRetryAt });
  if (room.meta.creating?.length) {
    const found = await listPages(room, "voteRecovery", "Ballot", { ...scope(room), ledger_key: { $in: room.meta.creating.map(key => `${room.meta.runId}:${key}`) } });
    for (const row of found) { const ballot = room.ballots[row.browser_key]; if (ballot && !ballot.id) ballot.id = row.id; }
    room.meta.creating = null;
    await checkpoint(room, room.meta.ballotKeys);
  }
  const keys = room.meta.ballotKeys.filter(key => room.ballots[key].version > room.ballots[key].savedVersion);
  if (!keys.length) return;
  const creates = keys.filter(key => !room.ballots[key].id), updates = keys.filter(key => room.ballots[key].id);
  if (creates.length) {
    room.meta.creating = creates;
    await checkpoint(room);
    let made;
    try { made = rows(await db(room, "voteFlush", "Ballot", "bulkCreate", creates.map(key => payloadFor(room, key)))); }
    catch (error) { if (error?.deferred) room.meta.creating = null; throw error; }
    if (made.length !== creates.length || made.some(row => !row.id || !row.browser_key)) throw new Error("Ballot batch did not acknowledge every persisted row");
    for (const row of made) {
      const ballot = room.ballots[row.browser_key];
      if (!ballot || row.revision !== ballot.version || Object.entries(ballot.picks).some(([uid, nominee]) => !(row.picks || []).some(p => p.award_id === uid && p.nominee_id === nominee))) throw new Error("Ballot creation did not acknowledge the complete persisted revision");
      ballot.id = row.id;
    }
    room.meta.creating = null;
    for (const key of creates) commitBallot(room, key);
    await checkpoint(room, creates);
  }
  if (updates.length) {
    const updated = rows(await db(room, "voteFlush", "Ballot", "bulkUpdate", updates.map(key => ({ id: room.ballots[key].id, ...payloadFor(room, key) }))));
    const acknowledgements = new Map(updated.map(row => [row.id, row]));
    for (const key of updates) {
      const ballot = room.ballots[key], row = acknowledgements.get(ballot.id);
      if (!row || row.revision !== ballot.version || Object.entries(ballot.picks).some(([uid, nominee]) => !(row.picks || []).some(p => p.award_id === uid && p.nominee_id === nominee))) throw new Error("Ballot update did not acknowledge the complete persisted revision");
    }
    for (const key of updates) commitBallot(room, key);
    await checkpoint(room, updates);
  }
  room.meta.voteRetryAt = 0;
  await checkpoint(room);
}
export async function voteReply(room, accepted, started) {
  const ballot = room.ballots[accepted.key];
  if (room.meta.runId !== accepted.runId || !ballot || ballot.savedVersion < accepted.version) return { ok: false, pending: true, reason: "pending", retryAt: room.meta.voteRetryAt || Date.now() + 2000 };
  const ms = Date.now() - started;
  room.metrics.votesOk += 1;
  room.metrics.voteMs += ms;
  room.metrics.maxMs = Math.max(room.metrics.maxMs, ms);
  await checkpoint(room);
  return { ok: true, saved: true, duplicate: accepted.duplicate, count: Object.keys(ballot.savedPicks).length, status: ballot.savedStatus, myPicks: { ...ballot.savedPicks }, revision: ballot.savedVersion, receipt: `${room.meta.runId}:${ballot.id}:${ballot.savedVersion}` };
}
export async function deferVotes(room, error) {
  room.meta.voteRetryAt = retryTime(error);
  await checkpoint(room);
  await room.schedule("votes", room.meta.voteRetryAt);
  return { ok: false, pending: true, recoverable: true, reason: "pending", retryAt: room.meta.voteRetryAt, status: Number(error?.status) || 0 };
}