import { readReport } from "./db.js";
import { closesAtFor, toPublicState, votingWindowMs } from "./state.js";
export const windowMs = room => room.meta.ns === "sim" && room.meta.expected > 0 ? 0 : room.meta.config.settings.mode === "timer" ? votingWindowMs(room.meta.config.settings) : 0;
// Live counts come from accepted ballots (durable in the coordinator), not the committed tally, so
// the host, projector and guests see a vote the moment it is confirmed. Results still use the committed tally.
export const currentVotes = room => { const uid = room.meta.state.current_award_uid; return Object.values(room.ballots).filter(b => b.picks[uid]).length; };
export function publicState(room) { const state = toPublicState(room.meta.state); const deadline = closesAtFor(state, windowMs(room)); return deadline && Date.now() >= deadline ? { ...state, votingStatus: "closed" } : state; }
export function presence(room) {
  const people = Object.values(room.people).filter(p => p.id);
  const active = people.filter(p => Date.parse(p.last_seen || p.joined_at) >= Date.now() - 75000);
  const recent = active.filter(p => Date.parse(p.joined_at) >= Date.now() - 90000).sort((a,b) => String(b.joined_at).localeCompare(String(a.joined_at))).slice(0,3).map(p => ({ id: p.id, name: p.display_name, at: p.joined_at }));
  return { active: active.length, total: people.length, recent, devices: people };
}
export function showView(room) {
  const state = publicState(room), p = presence(room);
  const recent = state.welcomeMessages ? p.recent : [];
  const complete = room.meta.ballotKeys.filter(k => room.ballots[k]?.status === "submitted").length;
  return { state, presence: { active: p.active, total: p.total, recent }, participants: p.active, recentJoins: recent, votes: state.votingMode === "pre" ? complete : currentVotes(room), voters: p.active, votingClosesAt: closesAtFor(state, windowMs(room)), serverNow: Date.now(), closing: room.meta.closing };
}
export function guestView(room, key) {
  const state = publicState(room), person = room.people[key]?.id ? room.people[key] : null, ballot = room.ballots[key];
  const lineup = person ? room.meta.config.awards.map(a => ({ uid: a.uid, question: a.question, nominees: (a.nominees || []).map(n => ({ id: n.id, name: n.name })) })) : [];
  const open = state.votingStatus === "open" && !room.meta.closing;
  const currentAward = open && state.votingMode === "live" && state.phase === "question" ? lineup.find(a => a.uid === state.currentAwardUid) || lineup[state.index] || null : null;
  const picks = ballot?.picks || {};
  return { event: room.meta.ns === "sim" ? "test" : "live", runId: room.meta.runId, started: state.showKind === "live", joiningOpen: state.joiningOpen, votingStatus: state.votingStatus, votingMode: state.votingMode, phase: state.phase, welcomeMessages: state.welcomeMessages, votingClosesAt: closesAtFor(state, windowMs(room)), windowMs: windowMs(room), serverNow: Date.now(), joined: !!person, name: person?.display_name || "", currentAward, myPick: currentAward ? picks[currentAward.uid] || "" : "", awards: open && state.votingMode === "pre" ? lineup : [], lineup, myPicks: { ...picks }, ballotStatus: ballot?.status || "none" };
}
export function hostView(room) {
  const view = showView(room), p = presence(room);
  return { ...view, presence: p, counts: { active: p.active, joined: p.total, complete: room.meta.ballotKeys.filter(k => room.ballots[k]?.status === "submitted").length, current: currentVotes(room) }, participants: p.devices.map(person => ({ id: person.id, name: person.display_name, joinedAt: person.joined_at, active: Date.parse(person.last_seen) >= Date.now() - 75000, status: room.ballots[person.browser_key]?.status || "not_started" })), lineup: room.meta.config.awards.map(a => ({ uid: a.uid, question: a.question, revealed: !!room.meta.results[a.uid] })), hasResults: Object.keys(room.meta.results).length > 0 };
}
export function loadStatus(room) {
  const state = publicState(room);
  const award = room.meta.config.awards.find(a => a.uid === state.currentAwardUid) || room.meta.config.awards[state.index];
  return { ok: true, enabled: room.meta.simEnabled, runId: room.meta.runId, show: state.showKind === "live", phase: state.phase, index: state.index, votingStatus: state.votingStatus, total: room.meta.config.awards.length, award: award ? { uid: award.uid, nominees: award.nominees } : null, active: presence(room).active, closing: room.meta.closing, currentVotes: currentVotes(room), savedVotes: room.meta.savedVotes };
}
export function diagnostics(room) {
  const m = room.metrics, p = presence(room);
  return { run: { status: room.meta.state.show_kind ? "running" : "idle", startedAt: room.meta.startedAt, endedAt: room.meta.endedAt || "", joins: p.total, joinFail: m.joinFail, attempts: m.attempts, votesOk: m.votesOk, votesFail: m.votesFail, errors: m.errors, rateLimited: m.rateLimited, connFail: m.connFail, polls: m.polls, pollFail: 0, avgMs: m.votesOk ? Math.round(m.voteMs / m.votesOk) : 0, maxMs: m.maxMs, duplicates: m.duplicates }, active: p.active, joined: p.total, uniqueVotes: room.meta.savedVotes, currentVotes: currentVotes(room), state: publicState(room), closing: room.meta.closing, reads: readReport(room), verification: room.meta.verification || null, limits: Object.values(m.endpoints).filter(e => e.limited).map(e => ({ key: `${e.endpoint}:${e.entity}.${e.operation}`, label: `${e.endpoint}: ${e.entity}.${e.operation}`, count: e.limited })) };
}