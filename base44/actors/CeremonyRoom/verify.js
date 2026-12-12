import { checkpoint, listPages, readReport, scope } from "./db.js";
import { flushBallots, flushJoins } from "./ledger.js";
export async function verifyRun(room) {
  await flushJoins(room);
  await flushBallots(room);
  const raw = await listPages(room, "verify", "Ballot", { ...scope(room), run_id: room.meta.runId });
  const people = await listPages(room, "verify", "Participant", scope(room));
  const results = await listPages(room, "verify", "AwardResult", scope(room));
  const byDevice = new Map();
  let duplicateRows = 0;
  for (const row of raw) { if (byDevice.has(row.browser_key)) duplicateRows++; else byDevice.set(row.browser_key, row); }
  const expected = room.meta.expected || Object.keys(room.people).length, persistedGuests = new Set(people.map(p => p.browser_key));
  let mismatchedPicks = 0;
  for (const key of room.meta.ballotKeys) {
    const ballot = room.ballots[key], row = byDevice.get(key);
    const persisted = Object.fromEntries((row?.picks || []).map(p => [p.award_id, p.nominee_id]));
    if (!row || row.id !== ballot.id || row.revision !== ballot.savedVersion || Object.keys(persisted).length !== Object.keys(ballot.savedPicks).length || Object.entries(ballot.savedPicks).some(([uid, nominee]) => persisted[uid] !== nominee)) mismatchedPicks++;
  }
  const questions = room.meta.config.awards.map(award => {
    let voters = 0;
    const counts = {};
    for (const key of room.meta.ballotKeys) {
      const ballot = room.ballots[key], row = byDevice.get(key);
      const selected = (row?.picks || []).filter(p => p.award_id === award.uid), pick = selected[0]?.nominee_id;
      if (selected.length > 1) mismatchedPicks += selected.length - 1;
      if (pick !== ballot.savedPicks[award.uid]) mismatchedPicks++;
      if (pick && row.status === "submitted" && persistedGuests.has(key)) { voters++; counts[pick] = (counts[pick] || 0) + 1; }
    }
    const total = Object.values(room.meta.tallies[award.uid] || {}).reduce((n,v) => n+v, 0);
    const snapshot = room.meta.results[award.uid]?.snapshot_id, matching = results.filter(r => r.award_id === award.uid && r.snapshot_id === snapshot), result = matching[0];
    const resultMatches = matching.length === 1 && result.total_votes === voters && result.nominees?.length === award.nominees?.length && (award.nominees || []).every(n => result.nominees.some(saved => saved.id === n.id && saved.votes === (counts[n.id] || 0)));
    const aggregateMatches = voters === total && (award.nominees || []).every(n => (room.meta.tallies[award.uid]?.[n.id] || 0) === (counts[n.id] || 0));
    return { uid: award.uid, question: award.question, voters, aggregate: total, resultVotes: result?.total_votes || 0, resultMatches, aggregateMatches };
  });
  const savedVotes = questions.reduce((n,q) => n+q.voters, 0), complete = questions.filter(q => q.voters === expected && q.aggregateMatches && q.resultMatches).length, m = room.metrics;
  const report = { ok: true, expected, questions, answered: questions.filter(q => q.voters > 0).length, totalQuestions: questions.length, complete, ballots: raw.length, savedVotes, aggregateVotes: room.meta.savedVotes, duplicateRows, mismatchedPicks, persistedGuests: persistedGuests.size, server: { attempts: m.attempts, votesOk: m.votesOk, votesFail: m.votesFail, rateLimited: m.rateLimited, errors: m.errors, duplicates: m.duplicates }, limits: Object.values(m.endpoints).filter(e => e.limited).map(e => ({ key: `${e.endpoint}:${e.entity}.${e.operation}`, label: `${e.endpoint}: ${e.entity}.${e.operation}`, count: e.limited })), reads: readReport(room), pass: expected > 0 && questions.length > 0 && complete === questions.length && persistedGuests.size === expected && savedVotes === expected * questions.length && savedVotes === room.meta.savedVotes && raw.length === expected && duplicateRows === 0 && mismatchedPicks === 0 && !room.meta.closing && m.votesFail === 0 && m.rateLimited === 0 && m.errors === 0 };
  room.meta.verification = report;
  await checkpoint(room);
  return report;
}