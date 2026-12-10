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

import { completeTestAction } from "@/lib/loadTestRecovery";

const JOIN_GAP_MS = 900;
const BEAT_MS = 18000;
const POLL_MS = 45000;
const WATCH_MS = 4000;
/** How long one question waits for its last guest to land a vote. */
const VOTE_WAIT_MS = 20000;
/** How many times a guest is asked to join before it is reported as missing. */
const JOIN_TRIES = 3;

/**
 * Two ways to run the same room.
 *
 * "realistic" copies the pace of the actual ceremony: a minute of arrivals, a
 * twenty-second vote on each question, guests tapping when they get to it, and
 * the results left on screen long enough to read. "accelerated" keeps the
 * original stress pace — everyone at once, as fast as the app allows — so the
 * two runs answer different questions and both stay available.
 */
const MODES = {
  realistic: {
    label: "Realistic",
    joinWindowMs: 60000,
    voteWindowMs: 20000,
    resultsPauseMs: 18000, // 5 s animation + 10 s on screen + 3 s before the next
    duplicateChance: 0.06,
    jitter: true,
    joinFirst: true,
  },
  accelerated: {
    label: "Accelerated",
    joinWindowMs: 0,
    voteWindowMs: 0,
    resultsPauseMs: 0,
    duplicateChance: undefined, // the original one-in-five double tap
    jitter: false,
    joinFirst: false,
  },
};

/** When inside the twenty seconds a real guest gets round to tapping. */
function realisticDelay(windowMs) {
  const roll = Math.random();
  if (roll < 0.7) return Math.min(windowMs - 1500, 3000 + Math.random() * 12000); // most: 3–15 s
  if (roll < 0.85) return Math.min(windowMs - 1500, 1000 + Math.random() * 2000); // early taps
  return Math.min(windowMs - 1000, 15000 + Math.random() * 3500); // a few stragglers
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const average = (list) =>
  list.length ? Math.round(list.reduce((sum, value) => sum + value, 0) / list.length) : 0;

const p95 = (list) => {
  if (!list.length) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
};

export function createLoadTest({
  count,
  mode = "accelerated",
  call,
  guests: api,
  onUpdate,
  resume = null,
  onCheckpoint = null,
}) {
  const cfg = MODES[mode] || MODES.accelerated;
  // A resumed run keeps the same guests and the same server-side event, so the
  // ballots already saved stay those rows instead of a second run's.
  const tag = resume?.tag || Math.random().toString(36).slice(2, 8);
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
    reads: null,
    // A question the room did not finish, and the run's own verdict.
    shortQuestions: [],
    missingVotes: 0,
    complete: false,
  };
  // Counters and timings carry across the refresh, so the panel reports the whole
  // run rather than only the part after it resumed.
  if (resume?.stats) Object.assign(stats, resume.stats);
  stats.verify = null;
  stats.reads = null;

  const guests = resume?.guests?.length
    ? resume.guests.map((saved, index) => ({
        key: saved.key,
        name: saved.name,
        idx: index,
        joined: !!saved.joined,
        settled: !!saved.joined,
        runId: saved.runId || "",
        voted: new Set(Object.keys(saved.picks || {})),
        picks: { ...(saved.picks || {}) },
      }))
    : Array.from({ length: count }, (_, index) => ({
        key: `sim-${tag}-${index + 1}`,
        name: `Bot ${String(index + 1).padStart(3, "0")}`,
        idx: index,
        joined: false,
        settled: false,
        runId: "",
        voted: new Set(),
        picks: {},
      }));
  const guestCount = guests.length;

  let stopped = false;
  let stoppedEarly = false;
  let finished = false;
  let stage = "Starting…";
  let round = 0;
  let total = 0;
  let runId = resume?.runId || "";
  // Questions whose tally is saved. A resumed run starts with these already done,
  // so no question is ever played or voted twice.
  const answered = new Set(resume?.answered || []);
  let dirty = true;
  let statusAt = 0;
  let statusValue = null;
  let loops = [];
  const command = data => completeTestAction(call, data, {
    stopped: () => stopped,
    onWait: () => { stage = `Recovering ${data.action}; this run and its votes are retained…`; dirty = true; },
  });
  const guestRequest = (fn, data) => completeTestAction(fn, data, { stopped: () => stopped });

  const mark = () => {
    dirty = true;
  };

  /**
   * The run's own recovery record: who is in the room, which questions are done
   * and which votes the server confirmed. Written at most once a second while the
   * run works, and immediately at every step that must never be repeated.
   */
  let cpTimer = null;
  let cpAt = 0;
  function saveProgress(force = false) {
    if (!onCheckpoint) return;
    const write = () => {
      cpTimer = null;
      cpAt = Date.now();
      onCheckpoint({
        v: 1,
        savedAt: new Date().toISOString(),
        tag,
        count: guestCount,
        mode,
        runId,
        stage,
        round,
        total,
        answered: [...answered],
        guests: guests.map((guest) => ({
          key: guest.key,
          name: guest.name,
          joined: guest.joined,
          runId: guest.runId || "",
          picks: { ...guest.picks },
        })),
        stats: {
          ...stats,
          joinMs: stats.joinMs.slice(-2000),
          voteMs: stats.voteMs.slice(-2000),
          pollMs: stats.pollMs.slice(-2000),
          failures: stats.failures.slice(-40),
          shortQuestions: stats.shortQuestions.slice(-40),
          verify: null,
          reads: null,
        },
      });
    };
    if (cpTimer) {
      if (!force) return;
      clearTimeout(cpTimer);
      cpTimer = null;
    }
    if (force) {
      write();
      return;
    }
    cpTimer = setTimeout(write, Math.max(0, 1200 - (Date.now() - cpAt)));
  }

  function snapshot() {
    return {
      running: !stopped,
      finished,
      stage,
      mode: cfg.label,
      voteWindowMs: cfg.voteWindowMs || 0,
      count: guestCount,
      resumed: !!resume,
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
      reads: stats.reads,
      shortQuestions: stats.shortQuestions.slice(-6),
      missingVotes: stats.missingVotes,
      complete: stats.complete,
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
    const result = await command({ action: "status" });
    statusValue = result;
    statusAt = Date.now();
    return result;
  }

  function finish(reason, early = false, keep = false) {
    if (stopped) return;
    if (reason) stage = reason;
    // A run that was stopped did not finish its questions: the panel says so,
    // instead of counting the requests it cancelled as failures.
    stoppedEarly = stoppedEarly || early;
    finished = true;
    stopped = true;
    clearInterval(ticker);
    if (cpTimer) {
      clearTimeout(cpTimer);
      cpTimer = null;
    }
    // A finished run has nothing left to resume. A tab that is going away keeps
    // its record, which is exactly what a refresh needs to pick the run up.
    if (!keep && onCheckpoint) onCheckpoint(null);
    onUpdate(snapshot());
  }

  /** One guest, for the whole run: join once, then beat and sync like a phone. */
  async function runGuest(guest, index) {
    // A resumed run already has most of its guests in the room: those keep their
    // presence loop, and only the missing ones join again.
    if (guest.joined) return guestLoop(guest);
    // Realistic runs spread arrivals across the join window; the stress run
    // keeps its fixed gap.
    const gap = resume ? 400 : cfg.joinWindowMs ? cfg.joinWindowMs / guestCount : JOIN_GAP_MS;
    await sleep(index * gap);
    if (stopped) {
      guest.settled = true;
      return;
    }

    // A guest cannot retry its own join, so it is tried a few times here: one
    // dropped request must never leave the room a guest short.
    let join = null;
    for (let attempt = 0; attempt < JOIN_TRIES && !stopped; attempt += 1) {
      const tried = await timed(() =>
        guestRequest(api.join, { browser_key: guest.key, display_name: guest.name, event: "test" }),
      );
      if (tried.ok && tried.value?.ok) {
        join = tried;
        break;
      }
      if (!tried.ok) note(tried.error);
      if (attempt < JOIN_TRIES - 1) await sleep(600 * (attempt + 1));
    }
    guest.settled = true;
    if (join) {
      guest.joined = true;
      guest.runId = join.value.context?.runId || "";
      runId = guest.runId || runId;
      stats.joinOk += 1;
      stats.joinMs.push(join.ms);
    } else {
      stats.joinFail += 1;
      recordFailure("join", 0, `${guest.name} could not join`, 0);
    }
    mark();
    // The identity is written down the moment the room accepts it, so a refresh
    // rejoins the same device instead of inventing a new guest.
    saveProgress(true);
    if (!guest.joined) return;
    return guestLoop(guest);
  }

  /** Presence and screen sync, the way a phone in the room keeps them. */
  async function guestLoop(guest) {
    // A realistic room never beats in step: each phone starts on its own offset
    // and drifts, so heartbeats and reconnects stay spread out.
    let beatAt = Date.now() + (cfg.jitter ? Math.random() * BEAT_MS : 0);
    let pollAt = Date.now() + (cfg.jitter ? Math.random() * POLL_MS : 0);
    while (!stopped) {
      await sleep(2000);
      if (stopped) break;
      const now = Date.now();
      if (now - beatAt >= BEAT_MS) {
        beatAt = now + (cfg.jitter ? Math.random() * 9000 : 0);
        const beat = await timed(() =>
          api.beat({ data: { browser_key: guest.key, event: "test" } }),
        );
        if (!beat.ok) note(beat.error);
      }
      if (now - pollAt >= POLL_MS) {
        pollAt = now + (cfg.jitter ? Math.random() * 20000 : 0);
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

  /** Asks the room what this device already has saved for the question. */
  async function confirmPick(guest, award) {
    const seen = await timed(() =>
      api.poll({ data: { browser_key: guest.key, hint: true, event: "test" } }),
    );
    const pick = seen.ok ? seen.value?.myPicks?.[award.uid] : "";
    if (!pick) return false;
    guest.picks[award.uid] = pick;
    guest.voted.add(award.uid);
    stats.votesOk += 1;
    saveProgress(true);
    return true;
  }

  async function castVote(guest, award, index) {
    const nominee = award.nominees[Math.floor(Math.random() * award.nominees.length)];
    if (!nominee) return;
    const picks = [{ award_id: award.uid, nominee_id: nominee.id }];
    stats.voteAttempts += 1;
    const result = await timed(() => guestRequest(api.vote, { browser_key: guest.key, picks, run_id: guest.runId, event: "test" }));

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
      // On a resumed run a vote the room already holds comes back as "empty": the
      // ballot has this question's pick and refuses a second one. That is a
      // confirmed vote, so the guest is caught up instead of counted missing.
      if (resume && result.value?.reason === "empty" && (await confirmPick(guest, award))) return;
      stats.votesFail += 1;
      stats.votesRefused += 1;
      const reason = result.value?.reason || "unknown";
      stats.reasons[reason] = (stats.reasons[reason] || 0) + 1;
      recordFailure("vote", result.value?.status, reason, result.ms);
      mark();
      return;
    }

    guest.voted.add(award.uid);
    guest.picks[award.uid] = nominee.id;
    stats.votesOk += 1;
    stats.voteMs.push(result.ms);
    saveProgress();

    // A second tap, the way a guest does when the first looks slow. The server
    // must merge it and count the vote once. The stress run taps one in five; a
    // realistic room only sees a small percentage do it.
    const doubleTap =
      cfg.duplicateChance !== undefined ? Math.random() < cfg.duplicateChance : index % 5 === 0;
    if (doubleTap) {
      stats.dupSent += 1;
      stats.voteAttempts += 1;
      const again = await timed(() =>
        guestRequest(api.vote, { browser_key: guest.key, picks, run_id: guest.runId, event: "test" }),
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
  async function voteRound(award, voters) {
    const pending = voters || guests.filter((guest) => guest.joined && !guest.voted.has(award.uid));
    if (!pending.length) return;
    await Promise.all(pending.map((guest, index) => castVote(guest, award, index)));
  }

  const eligible = () => guests.filter((guest) => guest.joined).length;

  /**
   * Waits for every guest in the room to land a vote on this question, and says
   * plainly when one cannot. A question is never closed on a half-counted room: a
   * vote that never landed is reported as a failure with the reason the server
   * gave, so the panel explains it instead of only counting it.
   */
  async function collect(award) {
    const deadline = Date.now() + VOTE_WAIT_MS;
    for (let attempt = 0; attempt < 6 && !stopped; attempt += 1) {
      const missing = guests.filter((guest) => guest.joined && !guest.voted.has(award.uid));
      if (!missing.length) return { ok: true };
      if (Date.now() >= deadline) break;
      await voteRound(award, missing);
      if (stopped) return { ok: false };
      if (!guests.some((guest) => guest.joined && !guest.voted.has(award.uid))) return { ok: true };
      // A refusal is usually a moment's disagreement between server instances;
      // asking again a beat later is enough, and never more than a few times.
      await sleep(400 * (attempt + 1));
    }

    const missing = guests.filter((guest) => guest.joined && !guest.voted.has(award.uid));
    if (!missing.length) return { ok: true };
    const reason =
      Object.entries(stats.reasons).sort((a, b) => b[1] - a[1])[0]?.[0] || "no answer";
    stats.missingVotes += missing.length;
    recordFailure(
      "vote",
      0,
      `${missing.length} of ${eligible()} guests did not vote on question ${round} (${reason})`,
      0,
    );
    return { ok: false, missing: missing.length, reason };
  }

  /** Sleeps in short steps so a stop is noticed straight away. */
  async function sleepWithStop(ms) {
    const until = Date.now() + ms;
    while (!stopped && Date.now() < until) await sleep(Math.min(1000, until - Date.now()));
  }

  /** One guest taps at its own moment inside the window, then reports in. */
  async function voteAt(guest, award, openedAt) {
    const wait = openedAt + realisticDelay(cfg.voteWindowMs) - Date.now();
    if (wait > 0) await sleepWithStop(wait);
    if (stopped || guest.voted.has(award.uid)) return;
    await castVote(guest, award, guest.idx);
  }

  /**
   * The realistic vote: every guest gets its own time in the window instead of
   * everyone firing at once. Anyone whose tap dropped gets one more go while the
   * question is still open, and anything still missing is reported, not hidden.
   */
  async function realisticRound(award, openedAt) {
    const voters = guests.filter((guest) => guest.joined && !guest.voted.has(award.uid));
    if (!voters.length) return { ok: true };
    await Promise.all(voters.map((guest) => voteAt(guest, award, openedAt)));
    if (stopped) return { ok: false };

    const dropped = guests.filter((guest) => guest.joined && !guest.voted.has(award.uid));
    if (dropped.length && Date.now() < openedAt + cfg.voteWindowMs - 2000) {
      await Promise.all(dropped.map((guest) => castVote(guest, award, guest.idx)));
    }
    if (stopped) return { ok: false };

    const missing = guests.filter((guest) => guest.joined && !guest.voted.has(award.uid));
    if (!missing.length) return { ok: true };
    const reason =
      Object.entries(stats.reasons).sort((a, b) => b[1] - a[1])[0]?.[0] || "no answer";
    stats.missingVotes += missing.length;
    recordFailure(
      "vote",
      0,
      `${missing.length} of ${eligible()} guests did not vote on question ${round} (${reason})`,
      0,
    );
    return { ok: false, missing: missing.length, reason };
  }

  async function orchestrate() {
    stage = resume ? "Checking the interrupted run…" : "Checking the test event…";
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

    if (resume) {
      // The record belongs to one server-side event. If that event was reset in
      // the meantime its ballots are gone, so the record cannot be trusted.
      if (resume.runId && first.runId && resume.runId !== first.runId) {
        finish("The test event was reset after this run started, so it cannot be resumed.");
        return;
      }
      if (answered.size >= first.total) {
        // Every question is already played; the show is only left on its last screen.
        await timed(() => command({ action: "end" }));
        finish("This run already finished all its questions.");
        return;
      }
      total = first.total;
      runId = first.runId || resume.runId || "";
    } else {
      stage = "Emptying the test event…";
      mark();
      const prepared = await command({ action: "clear_event", expected: guestCount });
      if (prepared?.ok === false) throw new Error(`Preparing the run was refused: ${prepared.reason}`);
      await command({ action: "set_joining" });
    }

    const beginShow = async () => {
      const started = await command({ action: "start_live" });
      if (started?.ok === false) {
        finish(
          started.reason === "no_awards"
            ? "No questions yet — add them in the Awards tab."
            : "The test show could not start.",
        );
        return false;
      }
      return true;
    };

    // A realistic room fills up before the ceremony begins; the stress run opens
    // the show at once and joins underneath it.
    if (!resume && !cfg.joinFirst && !(await beginShow())) return;

    // Do not launch even the first guest until clearing the previous run has finished.
    loops = guests.map((guest, index) => runGuest(guest, index));
    const stillIn = guests.filter((guest) => guest.joined).length;
    stage = resume
      ? `Resuming — ${stillIn} of ${guestCount} guests are still in the room…`
      : cfg.joinFirst
        ? `Guests arriving — ${guestCount} joining over ${Math.round(cfg.joinWindowMs / 1000)} seconds…`
        : `Joining ${guestCount} virtual guests…`;
    mark();
    saveProgress(true);
    const joinDeadline =
      Date.now() + Math.max(30000, (cfg.joinWindowMs || guestCount * JOIN_GAP_MS) + 45000);
    while (!stopped && Date.now() < joinDeadline && !guests.every((guest) => guest.settled)) {
      await sleep(500);
    }
    if (stopped) return;

    // On a resumed run the show is already on screen unless the tab went away
    // during the arrivals, and then it starts now from the first question.
    const live = resume ? !!(await readStatus(true))?.show : false;
    if (resume ? !live : cfg.joinFirst) {
      if (resume && answered.size > 0) {
        finish("The test show was stopped, so this run cannot be resumed.");
        return;
      }
      stage = "Everyone is in — starting the ceremony…";
      mark();
      if (!(await beginShow())) return;
    }

    const open = await readStatus(true);
    total = open?.total || 0;
    runId = open?.runId || runId;

    // One pass through the lineup: the same open, close, tally and next the host
    // presses on the night. A resumed run starts from the question the show is
    // actually sitting on, and never re-opens one it already closed.
    const guardLimit = (total || 40) * 2 + 6;
    let guard = 0;
    while (!stopped && answered.size < total && guard < guardLimit) {
      guard += 1;
      const now = await readStatus(true);
      if (!now?.enabled) {
        finish("Stopped by the host.");
        return;
      }
      if (!now.award) break;
      if (!now.show) {
        finish("The test show was stopped, so this run cannot be resumed.");
        return;
      }

      // This question's tally is already saved — the show was still sitting on it
      // when the tab went away. Advance past it instead of voting it again.
      if (answered.has(now.award.uid) || now.phase === "results") {
        answered.add(now.award.uid);
        saveProgress(true);
        if (answered.size >= total) break;
        const advanced = await timed(() => command({ action: "next", award_uid: now.award.uid }));
        if (!advanced.ok || advanced.value?.ok === false) {
          recordFailure(
            "next",
            advanced.error?.status,
            advanced.ok ? advanced.value?.reason : messageOf(advanced.error),
            advanced.ms,
          );
          break;
        }
        await sleep(600);
        continue;
      }

      round = answered.size + 1;

      // A question is never voted into while it reads as closed: the show is put
      // on this question first, so no guest is refused over a stale show.
      if (now.votingStatus !== "open") {
        const opened = await timed(() => command({ action: "open_voting", award_uid: now.award.uid }));
        if (!opened.ok || opened.value?.ok === false) {
          recordFailure(
            "open_voting",
            opened.error?.status,
            opened.ok ? opened.value?.reason : messageOf(opened.error),
            opened.ms,
          );
          finish("Opening the question failed — see the failures below.");
          return;
        }
        await sleep(300);
      }

      stage = `Voting — question ${round} of ${total || round}`;
      mark();
      saveProgress();
      const openedAt = Date.now();
      // Realistic: guests tap at their own moment inside a twenty-second window.
      // Accelerated: everyone answers at once, then stragglers are retried.
      const got = cfg.voteWindowMs
        ? await realisticRound(now.award, openedAt)
        : await collect(now.award);
      if (stopped) return;
      if (!got.ok) stats.shortQuestions.push({ round, missing: got.missing, reason: got.reason });

      if (cfg.voteWindowMs) {
        // The question stays open for its full window, then closes.
        const left = openedAt + cfg.voteWindowMs - Date.now();
        if (left > 0) await sleepWithStop(left);
        if (stopped) return;
      }

      stage = "Closing and tallying…";
      mark();
      const closed = await timed(() => command({ action: "close_voting", award_uid: now.award.uid }));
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

      // The tally is saved on the server: from here a refresh advances past this
      // question instead of playing or voting it a second time.
      answered.add(now.award.uid);
      saveProgress(true);

      if (cfg.voteWindowMs) {
        // Results animation, time on screen, then a beat before the next one.
        if (answered.size < total) {
          stage = `Results on screen — next question in ${Math.round(cfg.resultsPauseMs / 1000)} seconds`;
          mark();
          await sleepWithStop(cfg.resultsPauseMs);
        }
      } else {
        // A question is given room to breathe: the app allows only so many writes
        // a minute, and the tally of one question is three of them.
        await sleep(2000);
      }
      if (stopped) return;
      if (answered.size >= total) break;
      const moved = await timed(() => command({ action: "next", award_uid: now.award.uid }));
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
      if (!cfg.voteWindowMs) await sleep(1200);
    }

    if (stopped) return;

    // End the show before the final audit, so its writes and any errors are part
    // of the same measured run. Ending retains all ballots and results.
    await command({ action: "end" });
    // The run is only called complete once the saved ballots agree with it.
    stage = "Checking the saved ballots…";
    mark();
    try {
      stats.verify = await command({ action: "verify" });
      stats.reads = stats.verify?.reads;
    } catch (error) {
      recordFailure("verify", error?.status, messageOf(error), 0);
    }

    // Complete means all of it: every question played, every guest's vote saved,
    // and the saved ballots agreeing with the room.
    stats.complete =
      !!stats.verify?.pass && answered.size === total && !stats.missingVotes &&
      stats.verify.expected === guestCount && stats.verify.savedVotes === stats.votesOk &&
      stats.verify.savedVotes === guestCount * total;
    finish(
      stats.complete
        ? `Run complete — all ${answered.size} questions verified.`
        : `Run finished with gaps — ${answered.size} of ${total || answered.size} questions, see below.`,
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
      // A failed/aborted run still returns the persisted evidence, never just the
      // browser's acknowledgements. Verification includes ALL questions, even zeroes.
      if (!stats.verify && guests.some(guest => guest.joined)) {
        try {
          const verification = await call({ data: { action: "verify" } });
          if (Array.isArray(verification?.questions)) stats.verify = verification;
        }
        catch (error) { recordFailure("verify", error?.status, messageOf(error), 0); }
      }
      try { stats.reads = await call({ data: { action: "report" } }); }
      catch { stats.reads = stats.verify?.reads || null; }
      clearInterval(ticker);
      dirty = false;
      onUpdate(snapshot());
    }
  }

  function stop({ keep = false } = {}) {
    finish("Stopped.", true, keep);
  }

  return { start, stop, snapshot };
}