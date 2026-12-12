import { checkpoint, db, listPages, rows, retryTime, scope } from "./db.js";
import { guestView, publicState } from "./views.js";
export const JOIN_BATCH_MS = 4000;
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
    // New guests are written in batches (one bulk call per window). Writing each
    // join alone exhausted the per-minute create allowance when a room filled at once.
    room.meta.joinQueue = [...new Set([...(room.meta.joinQueue || []), key])];
    if (!room.meta.joinWakeAt || room.meta.joinWakeAt < Date.now()) {
      room.meta.joinWakeAt = Date.now() + JOIN_BATCH_MS;
      await room.schedule("joins", room.meta.joinWakeAt);
    }
    await checkpoint(room);
    // Retry just after this guest's batch is written, not on a guess.
    return { ok: false, pending: true, reason: "pending", retryAt: room.meta.joinWakeAt + 250 };
  }
  if (rename || oldName !== data.display_name) await db(room, "renameGuest", "Participant", "update", person.id, payload);
  await checkpoint(room);
  return { ok: true, returning: !!existing, context: guestView(room, key) };
}
// Database writes go out in small chunks. Each chunk is acknowledged, verified and committed
// before the next one starts, so a failure part-way through never costs the rows already saved.
export const WRITE_CHUNK = 25;
const CHUNK_ATTEMPTS = 3;
export function chunksOf(list, size = WRITE_CHUNK) { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }
// Create a chunk without ever duplicating a row. On a failed attempt the rows that did land are
// looked up by their unique key and adopted, and only the missing ones are created again.
export async function bulkCreateChunk(room, endpoint, entity, payloads, uniqueKey) {
  const found = new Map();
  let attempt = 0;
  for (;;) {
    try {
      const missing = payloads.filter(p => !found.has(p[uniqueKey]));
      if (missing.length) {
        const made = rows(await db(room, endpoint, entity, "bulkCreate", missing));
        for (const row of made) found.set(row[uniqueKey], row);
        if (made.length !== missing.length) throw new Error(`${entity} batch acknowledged ${made.length} of ${missing.length} rows`);
      }
      return payloads.map(p => found.get(p[uniqueKey]));
    } catch (error) {
      // A budget deferral is not a failure: the caller keeps the chunk and waits for the window.
      if (error?.deferred || Number(error?.status) === 429) throw error;
      if (++attempt >= CHUNK_ATTEMPTS) throw error;
      const landed = rows(await listPages(room, `${endpoint}Recovery`, entity, { ...scope(room), [uniqueKey]: { $in: payloads.map(p => p[uniqueKey]) } }));
      for (const row of landed) found.set(row[uniqueKey], row);
    }
  }
}
// Updates are idempotent (same id, same values), so a failed chunk can simply be sent again.
export async function bulkUpdateChunk(room, endpoint, entity, payloads) {
  let attempt = 0;
  for (;;) {
    try { return rows(await db(room, endpoint, entity, "bulkUpdate", payloads)); }
    catch (error) {
      if (error?.deferred || Number(error?.status) === 429) throw error;
      if (++attempt >= CHUNK_ATTEMPTS) throw error;
    }
  }
}
export async function flushJoins(room) {
  room.meta.joinWakeAt = 0;
  // Recovery: a chunk that landed before its ids were checkpointed is adopted, not duplicated.
  if (room.meta.joinCreating?.length) {
    const found = rows(await listPages(room, "joinRecovery", "Participant", { ...scope(room), browser_key: { $in: room.meta.joinCreating } }));
    for (const row of found) { const person = room.people[row.browser_key]; if (person && !person.id) { person.id = row.id; room.metrics.joins += 1; } }
    room.meta.joinCreating = null;
    await checkpoint(room);
  }
  const keys = (room.meta.joinQueue || []).filter(key => room.people[key] && !room.people[key].id);
  room.meta.joinQueue = keys;
  if (!keys.length) { await checkpoint(room); return; }
  for (const chunk of chunksOf(keys)) {
    room.meta.joinCreating = chunk;
    await checkpoint(room);
    const payloads = chunk.map(key => { const person = room.people[key]; return { browser_key: key, namespace: room.meta.ns, display_name: person.display_name, joined_at: person.joined_at, last_seen: person.last_seen }; });
    let made;
    try { made = await bulkCreateChunk(room, "joinEvent", "Participant", payloads, "browser_key"); }
    catch (error) {
      if (error?.deferred || Number(error?.status) === 429) { room.meta.joinWakeAt = retryTime(error); await checkpoint(room); await room.schedule("joins", room.meta.joinWakeAt); return; }
      throw error;
    }
    chunk.forEach((key, i) => { const person = room.people[key]; if (person && made[i]?.id) { person.id = made[i].id; room.metrics.joins += 1; } });
    room.meta.joinCreating = null;
    room.meta.joinQueue = room.meta.joinQueue.filter(k => !room.people[k]?.id);
    await checkpoint(room, []);
  }
  if (room.meta.joinQueue.length) { room.meta.joinWakeAt = Date.now() + JOIN_BATCH_MS; await room.schedule("joins", room.meta.joinWakeAt); }
}
export const VOTE_SAFETY_MS = 30000;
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
  // Entity writes are batched at question close (beginClose) and by this safety wake,
  // so a busy room does not spend the per-minute bulk allowance one vote at a time.
  if (!room.meta.voteWakeAt || room.meta.voteWakeAt < Date.now()) {
    room.meta.voteWakeAt = Date.now() + VOTE_SAFETY_MS;
    await room.schedule("votes", room.meta.voteWakeAt);
  }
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
    // A previous run stopped mid-create: adopt the rows it already wrote instead of writing them twice.
    const found = rows(await listPages(room, "voteRecovery", "Ballot", { ...scope(room), ledger_key: { $in: room.meta.creating.map(key => `${room.meta.runId}:${key}`) } }));
    for (const row of found) { const ballot = room.ballots[row.browser_key]; if (ballot && !ballot.id) ballot.id = row.id; }
    room.meta.creating = null;
    await checkpoint(room, room.meta.ballotKeys);
  }
  const keys = room.meta.ballotKeys.filter(key => room.ballots[key].version > room.ballots[key].savedVersion);
  if (!keys.length) { room.meta.voteRetryAt = 0; await checkpoint(room); return; }
  const creates = keys.filter(key => !room.ballots[key].id), updates = keys.filter(key => room.ballots[key].id);
  for (const chunk of chunksOf(creates)) {
    room.meta.creating = chunk;
    await checkpoint(room);
    const payloads = chunk.map(key => payloadFor(room, key));
    const made = await bulkCreateChunk(room, "voteFlush", "Ballot", payloads, "ledger_key");
    chunk.forEach((key, i) => {
      const ballot = room.ballots[key], row = made[i];
      if (!row || !row.id || row.browser_key !== key || row.revision !== ballot.version || Object.entries(ballot.picks).some(([uid, nominee]) => !(row.picks || []).some(p => p.award_id === uid && p.nominee_id === nominee))) throw new Error("Ballot creation did not acknowledge the complete persisted revision");
      ballot.id = row.id;
    });
    room.meta.creating = null;
    for (const key of chunk) commitBallot(room, key);
    await checkpoint(room, chunk);
  }
  for (const chunk of chunksOf(updates)) {
    const payloads = chunk.map(key => ({ id: room.ballots[key].id, ...payloadFor(room, key) }));
    const updated = await bulkUpdateChunk(room, "voteFlush", "Ballot", payloads);
    const acknowledgements = new Map(updated.map(row => [row.id, row]));
    for (const key of chunk) {
      const ballot = room.ballots[key], row = acknowledgements.get(ballot.id);
      if (!row || row.revision !== ballot.version || Object.entries(ballot.picks).some(([uid, nominee]) => !(row.picks || []).some(p => p.award_id === uid && p.nominee_id === nominee))) throw new Error("Ballot update did not acknowledge the complete persisted revision");
    }
    for (const key of chunk) commitBallot(room, key);
    await checkpoint(room, chunk);
  }
  room.meta.voteRetryAt = 0;
  await checkpoint(room);
}
export async function voteReply(room, accepted, started) {
  const ballot = room.ballots[accepted.key];
  if (room.meta.runId !== accepted.runId || !ballot || ballot.version < accepted.version) return { ok: false, pending: true, reason: "pending", retryAt: room.meta.voteRetryAt || Date.now() + 2000 };
  const ms = Date.now() - started;
  room.metrics.votesOk += 1;
  room.metrics.voteMs += ms;
  room.metrics.maxMs = Math.max(room.metrics.maxMs, ms);
  await checkpoint(room);
  // "saved" means the coordinator has the vote durably; "persisted" means the event record has it too.
  return { ok: true, saved: true, persisted: ballot.savedVersion >= accepted.version, duplicate: accepted.duplicate, count: Object.keys(ballot.picks).length, status: ballot.status, myPicks: { ...ballot.picks }, revision: ballot.version, receipt: `${room.meta.runId}:${ballot.id || "pending"}:${ballot.version}` };
}
export async function deferVotes(room, error) {
  room.meta.voteRetryAt = retryTime(error);
  await checkpoint(room);
  await room.schedule("votes", room.meta.voteRetryAt);
  return { ok: false, pending: true, recoverable: true, reason: "pending", retryAt: room.meta.voteRetryAt, status: Number(error?.status) || 0 };
}