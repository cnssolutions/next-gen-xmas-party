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
    votesOk: 0,
    votesFail: 0,
    rateLimited: 0,
    errors: 0,
    polls: 0,
    pollFail: 0,
    dupSent: 0,
    dupOk: 0,
    joinMs: [],
    voteMs: [],
    pollMs: [],
  };

  const guests = Array.from({ length: count }, (_, index) => ({
    key: `sim-${tag}-${index + 1}`,
    name: `Bot ${String(index + 1).padStart(3, "0")}`,
    joined: false,
    settled: false,
    voted: new Set(),
  }));

  let stopped = false;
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
      votesOk: stats.votesOk,
      votesFail: stats.votesFail,
      rateLimited: stats.rateLimited,
      errors: stats.errors,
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
    if (Number(error?.status) === 429) stats.rateLimited += 1;
    else stats.errors += 1;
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

  function finish(reason) {
    if (stopped) return;
    if (reason) stage = reason;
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
    const result = await timed(() => api.vote({ data: { browser_key: guest.key, picks, event: "test" } }));

    if (!result.ok || !result.value?.ok) {
      stats.votesFail += 1;
      if (!result.ok) note(result.error);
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
      const again = await timed(() =>
        api.vote({ data: { browser_key: guest.key, picks, event: "test" } }),
      );
      if (again.ok && again.value?.ok) stats.dupOk += 1;
      else if (!again.ok) note(again.error);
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
      await call({ data: { action: "close_voting" } });
      await sleep(1200);
      if (stopped) return;
      await call({ data: { action: "next" } });
      await sleep(600);
    }

    if (stopped) return;
    await call({ data: { action: "end" } }).catch(() => {});
    finish("Run complete.");
  }

  async function start() {
    const watchdog = setInterval(async () => {
      if (stopped) {
        clearInterval(watchdog);
        return;
      }
      try {
        const now = await readStatus();
        if (now && now.enabled === false) finish("Stopped by the host.");
      } catch {
        // the next check tries again
      }
    }, WATCH_MS);

    const loops = guests.map((guest, index) => runGuest(guest, index));

    try {
      await orchestrate();
    } catch {
      finish("The run stopped early.");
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
    finish("Stopped.");
  }

  return { start, stop, snapshot };
}