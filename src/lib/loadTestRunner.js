/**
 * Virtual guests for the isolated test event.
 *
 * A virtual guest is an ordinary guest: its own device key, and the same public
 * join, presence, sync and vote calls the guest page makes, aimed at the "test"
 * namespace. Nothing here writes a record directly and nothing bypasses the
 * app's own limits, so a run measures what a real room would measure.
 *
 * The runner also drives the test show — start, close, next — through the same
 * admin actions the host uses, so the load arrives exactly as it would live.
 * Every call it makes is the live code path; only the rows are the test's own.
 */

const JOIN_GAP_MS = 900;
const BEAT_MS = 18000;
const POLL_MS = 45000;
const WATCH_MS = 4000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const average = (list) =>
  list.length ? Math.round(list.reduce((sum, value) => sum + value, 0) / list.length) : 0;

const p95 = (list) => {
  if (!list.length) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
};

export function createLoadTest({ count, call, guests: api, onUpdate }) {
  const tag = Math.random().toString(36).slice(2, 8);
  const stats = {
    joinOk: 0,
    joinFail: 0,
    voteAttempts: 0,
    votesOk: 0,
    votesFail: 0,
    votesRefused: 0,
    cancelled: 0,
    rateLimited: 0,
    errors: 0,
    polls: 0,
    pollFail: 0,
    dupSent: 0,
    dupOk: 0,
    joinMs: [],
    voteMs: [],
    pollMs: [],
    // Why the server said no, and one line per failed request, so a run explains
    // itself instead of only counting what went wrong.
    reasons: {},
    failures: [],
    verify: null,
  };

  const guests = Array.from({ length: count }, (_, index) => ({
    key: `sim-${tag}-${index + 1}`,
    name: `Bot ${String(index + 1).padStart(3, "0")}`,
    joined: false,
    settled: false,
    voted: new Set(),
  }));

  let stopped = false;
  let stoppedEarly = false;
  let finished = false;
  let stage = "Starting…";
  let round = 0;
  let total = 0;
  let dirty = true;
  let statusAt = 0;
  let statusValue = null;

  const mark = () => {
    dirty = true;
  };

  function snapshot() {
    return {
      running: !stopped,
      finished,
      stage,
      count,
      joined: guests.filter((guest) => guest.joined).length,
      sent: guests.reduce((sum, guest) => sum + guest.voted.size, 0),
      joinOk: stats.joinOk,
      joinFail: stats.joinFail,
      voteAttempts: stats.voteAttempts,
      votesOk: stats.votesOk,
      votesFail: stats.votesFail,
      votesRefused: stats.votesRefused,
      cancelled: stats.cancelled,
      rateLimited: stats.rateLimited,
      errors: stats.errors,
      reasons: stats.reasons,
      failures: stats.failures.slice(-12),
      verify: stats.verify,
      endedEarly: stoppedEarly,
      polls: stats.polls,
      pollFail: stats.pollFail,
      dupSent: stats.dupSent,
      dupOk: stats.dupOk,
      avgVoteMs: average(stats.voteMs),
      p95VoteMs: p95(stats.voteMs),
      maxVoteMs: stats.voteMs.length ? Math.max(...stats.voteMs) : 0,
      avgJoinMs: average(stats.joinMs),
      avgPollMs: average(stats.pollMs),
      round,
      total,
    };
  }

  const ticker = setInterval(() => {
    if (!dirty) return;
    dirty = false;
    onUpdate(snapshot());
  }, 300);

  function note(error) {
    // A request the run itself cancelled is not a server failure.
    if (stopped) {
      stats.cancelled += 1;
      return;
    }
    if (Number(error?.status) === 429) stats.rateLimited += 1;
    else stats.errors += 1;
  }

  const messageOf = (error) =>
    String(error?.message || error?.data?.message || "request failed").slice(0, 160);

  /** One line per failed request: what it was, what came back, how long it took. */
  function recordFailure(op, status, reason, ms) {
    stats.failures.push({
      op,
      status: Number(status) || 0,
      reason: String(reason || "unknown").slice(0, 120),
      ms: Number(ms) || 0,
    });
    if (stats.failures.length > 40) stats.failures.shift();
  }

  async function timed(work) {
    const started = Date.now();
    try {
      const value = await work();
      return { ok: true, value, ms: Date.now() - started };
    } catch (error) {
      return { ok: false, error, ms: Date.now() - started };
    }
  }

  /** The test show's own state, shared by the round loop and the stop watchdog. */
  async function readStatus(force = false) {
    if (!force && statusValue && Date.now() - statusAt < 1200) return statusValue;
    const result = await call({ data: { action: "status" } });
    statusValue = result;
    statusAt = Date.now();
    return result;
  }

  function finish(reason, early = false) {
    if (stopped) return;
    if (reason) stage = reason;
    // A run that was stopped did not finish its questions: the panel says so,
    // instead of counting the requests it cancelled as failures.
    stoppedEarly = stoppedEarly || early;
    finished = true;
    stopped = true;
    clearInterval(ticker);
    onUpdate(snapshot());
  }

  /** One guest, for the whole run: join once, then beat and sync like a phone. */
  async function runGuest(guest, index) {
    await sleep(index * JOIN_GAP_MS);
    if (stopped) {
      guest.settled = true;
      return;
    }

    const join = await timed(() =>
      api.join({ data: { browser_key: guest.key, display_name: guest.name, event: "test" } }),
    );
    guest.settled = true;
    if (join.ok && join.value?.ok) {
      guest.joined = true;
      stats.joinOk += 1;
      stats.joinMs.push(join.ms);
    } else {
      stats.joinFail += 1;
      if (!join.ok) note(join.error);
    }
    mark();
    if (!guest.joined) return;

    let beatAt = Date.now();
    let pollAt = Date.now();
    while (!stopped) {
      await sleep(2000);
      if (stopped) break;
      const now = Date.now();
      if (now - beatAt >= BEAT_MS) {
        beatAt = now;
        const beat = await timed(() =>
          api.beat({ data: { browser_key: guest.key, event: "test" } }),
        );
        if (!beat.ok) note(beat.error);
      }
      if (now - pollAt >= POLL_MS) {
        pollAt = now;
        const poll = await timed(() =>
          api.poll({ data: { browser_key: guest.key, hint: true, event: "test" } }),
        );
        if (poll.ok) {
          stats.polls += 1;
          stats.pollMs.push(poll.ms);
        } else {
          stats.pollFail += 1;
          note(poll.error);
        }
      }
      mark();
    }
  }

  async function castVote(guest, award, index) {
    const nominee = award.nominees[Math.floor(Math.random() * award.nominees.length)];
    if (!nominee) return;
    const picks = [{ award_id: award.uid, nominee_id: nominee.id }];
    stats.voteAttempts += 1;
    const result = await timed(() => api.vote({ data: { browser_key: guest.key, picks, event: "test" } }));

    // The request never reached an answer: cancelled by the run, or a real failure.
    if (!result.ok) {
      stats.votesFail += 1;
      if (stopped) {
        stats.cancelled += 1;
      } else {
        note(result.error);
        recordFailure("vote", result.error?.status, messageOf(result.error), result.ms);
      }
      mark();
      return;
    }

    // The server answered and said no. That is a refusal with a reason, not an
    // error, and it is reported as what it is.
    if (!result.value?.ok) {
      stats.votesFail += 1;
      stats.votesRefused += 1;
      const reason = result.value?.reason || "unknown";
      stats.reasons[reason] = (stats.reasons[reason] || 0) + 1;
      recordFailure("vote", result.value?.status, reason, result.ms);
      mark();
      return;
    }

    guest.voted.add(award.uid);
    stats.votesOk += 1;
    stats.voteMs.push(result.ms);

    // One guest in five taps a second time, the way a guest does when the first
    // tap looks slow. The server must merge it and count the vote once.
    if (index % 5 === 0) {
      stats.dupSent += 1;
      stats.voteAttempts += 1;
      const again = await timed(() =>
        api.vote({ data: { browser_key: guest.key, picks, event: "test" } }),
      );
      if (again.ok && again.value?.ok) stats.dupOk += 1;
      else if (!again.ok) {
        note(again.error);
        recordFailure("vote (repeat)", again.error?.status, messageOf(again.error), again.ms);
      } else {
        stats.reasons[again.value?.reason || "unknown"] =
          (stats.reasons[again.value?.reason || "unknown"] || 0) + 1;
        recordFailure("vote (repeat)", again.value?.status, again.value?.reason, again.ms);
      }
    }
    mark();
  }

  /** Everyone who is in and has not answered this question yet, all at once. */
  async function voteRound(award) {
    const voters = guests.filter((guest) => guest.joined && !guest.voted.has(award.uid));
    if (!voters.length) return;
    await Promise.all(voters.map((guest, index) => castVote(guest, award, index)));
  }

  async function orchestrate() {
    stage = "Checking the test event…";
    mark();

    const first = await readStatus(true);
    if (!first?.enabled) {
      finish("The simulation is switched off.");
      return;
    }
    if (!first.total) {
      finish("No questions yet — add them in the Awards tab.");
      return;
    }

    stage = "Emptying the test event…";
    mark();
    await call({ data: { action: "clear_event" } });
    await call({ data: { action: "set_joining" } });
    const started = await call({ data: { action: "start_live" } });
    if (started?.ok === false) {
      finish(
        started.reason === "no_awards"
          ? "No questions yet — add them in the Awards tab."
          : "The test show could not start.",
      );
      return;
    }

    stage = `Joining ${count} virtual guests…`;
    mark();
    const joinDeadline = Date.now() + Math.max(30000, count * JOIN_GAP_MS + 45000);
    while (!stopped && Date.now() < joinDeadline && !guests.every((guest) => guest.settled)) {
      await sleep(500);
    }
    if (stopped) return;

    const open = await readStatus(true);
    total = open?.total || 0;

    // One pass through the lineup: the same open, close, tally and next the host
    // presses on the night.
    const answered = new Set();
    for (let step = 0; step < 40 && !stopped; step += 1) {
      const now = await readStatus(true);
      if (!now?.enabled) {
        finish("Stopped by the host.");
        return;
      }
      if (!now.award || answered.has(now.award.uid)) break;
      answered.add(now.award.uid);
      round = answered.size;

      stage = `Voting — question ${Math.min(round, total || round)} of ${total || round}`;
      mark();
      await voteRound(now.award);
      if (stopped) return;

      stage = "Closing and tallying…";
      mark();
      const closed = await timed(() => call({ data: { action: "close_voting" } }));
      if (!closed.ok) {
        recordFailure("close_voting", closed.error?.status, messageOf(closed.error), closed.ms);
        finish("Closing the question failed — see the failures below.");
        return;
      }
      if (closed.value?.ok === false) {
        recordFailure("close_voting", 0, closed.value.reason, closed.ms);
        finish(`Closing the question was refused (${closed.value.reason}).`);
        return;
      }
      // A question is given room to breathe: the app allows only so many writes a
      // minute, and the tally of one question is three of them.
      await sleep(2000);
      if (stopped) return;
      const moved = await timed(() => call({ data: { action: "next" } }));
      if (!moved.ok || moved.value?.ok === false) {
        recordFailure(
          "next",
          moved.error?.status,
          moved.ok ? moved.value?.reason : messageOf(moved.error),
          moved.ms,
        );
        finish("Moving to the next question failed — see the failures below.");
        return;
      }
      await sleep(1200);
    }

    if (stopped) return;

    // The run is only called complete once the saved ballots agree with it.
    stage = "Checking the saved ballots…";
    mark();
    try {
      stats.verify = await call({ data: { action: "verify" } });
    } catch (error) {
      recordFailure("verify", error?.status, messageOf(error), 0);
    }

    await call({ data: { action: "end" } }).catch(() => {});
    finish(
      stats.verify?.pass
        ? "Run complete — every vote is saved."
        : "Run complete. Check the saved ballots below.",
    );
  }

  async function start() {
    const watchdog = setInterval(async () => {
      if (stopped) {
        clearInterval(watchdog);
        return;
      }
      try {
        const now = await readStatus();
        if (now && now.enabled === false) finish("Stopped by the host.", true);
      } catch {
        // the next check tries again
      }
    }, WATCH_MS);

    const loops = guests.map((guest, index) => runGuest(guest, index));

    try {
      await orchestrate();
    } catch (error) {
      recordFailure("run", error?.status, messageOf(error), 0);
      finish("The run stopped early — see the failures below.", true);
    } finally {
      clearInterval(watchdog);
      // Every loop reads the flag, so they end within a second or two.
      stopped = true;
      await Promise.race([Promise.all(loops), sleep(3000)]);
      clearInterval(ticker);
      dirty = false;
      onUpdate(snapshot());
    }
  }

  function stop() {
    finish("Stopped.", true);
  }

  return { start, stop, snapshot };
}