import { checkpoint, listPages, readReport, scope } from "./ceremony-db.js";
import { flushBallots } from "./ceremony-ledger.js";
export async function verifyRun(room) {
  await flushBallots(room);
  // One paginated audit at the end, never per guest, vote or question close.
  const raw = await listPages(room, "verify", "Ballot", { ...scope(room), run_id: room.meta.runId });
  const people = await listPages(room, "verify", "Participant", scope(room));
  const results = await listPages(room, "verify", "AwardResult", scope(room));
  const byDevice = new Map();
  let duplicateRows = 0;
  for (const row of raw) {
    if (byDevice.has(row.browser_key)) duplicateRows += 1;
    else byDevice.set(row.browser_key, row);
  }
  const expected = room.meta.expected || Object.keys(room.people).length;
  const persistedGuests = new Set(people.map(p => p.browser_key));
  let mismatchedPicks = 0;
  const questions = room.meta.config.awards.map(award => {
    let voters = 0;
    const counts = {};
    for (const key of room.meta.ballotKeys) {
      const ballot = room.ballots[key];
      const row = byDevice.get(key);
      const selected = (row?.picks || []).filter(p => p.award_id === award.uid);
      const pick = selected[0]?.nominee_id;
      if (selected.length > 1) mismatchedPicks += selected.length - 1;
      if (pick !== ballot.savedPicks[award.uid]) mismatchedPicks += 1;
      if (pick && row.status === "submitted" && persistedGuests.has(key)) {
        voters += 1;
        counts[pick] = (counts[pick] || 0) + 1;
      }
    }
    const total = Object.values(room.meta.tallies[award.uid] || {}).reduce((n,v) => n+v, 0);
    const snapshot = room.meta.results[award.uid]?.snapshot_id;
    const matching = results.filter(r => r.award_id === award.uid && r.snapshot_id === snapshot);
    const result = matching[0];
    const resultMatches = matching.length === 1 && result.total_votes === voters && (result.nominees || []).every(n => n.votes === (counts[n.id] || 0));
    const aggregateMatches = voters === total && (award.nominees || []).every(n => (room.meta.tallies[award.uid]?.[n.id] || 0) === (counts[n.id] || 0));
    return { uid: award.uid, question: award.question, voters, aggregate: total, resultVotes: result?.total_votes || 0, resultMatches, aggregateMatches };
  });
  const savedVotes = questions.reduce((n,q) => n+q.voters, 0);
  const complete = questions.filter(q => q.voters === expected && q.aggregateMatches && q.resultMatches).length;
  const m = room.metrics;
  const report = { ok: true, expected, questions, answered: questions.filter(q => q.voters > 0).length, totalQuestions: questions.length, complete, ballots: raw.length, savedVotes, aggregateVotes: room.meta.savedVotes, duplicateRows, mismatchedPicks, persistedGuests: persistedGuests.size, server: { attempts: m.attempts, votesOk: m.votesOk, votesFail: m.votesFail, rateLimited: m.rateLimited, errors: m.errors, duplicates: m.duplicates }, limits: Object.values(m.endpoints).filter(e => e.limited).map(e => ({ key: `${e.endpoint}:${e.entity}.${e.operation}`, label: `${e.endpoint}: ${e.entity}.${e.operation}`, count: e.limited })), reads: readReport(room), pass: expected > 0 && questions.length > 0 && complete === questions.length && persistedGuests.size === expected && savedVotes === expected * questions.length && savedVotes === room.meta.savedVotes && raw.length === expected && duplicateRows === 0 && mismatchedPicks === 0 && !room.meta.closing && m.votesFail === 0 && m.rateLimited === 0 && m.errors === 0 };
  room.meta.verification = report;
  await checkpoint(room);
  return report;
}