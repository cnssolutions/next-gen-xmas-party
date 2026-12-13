import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import CeremonyStage from "@/components/stage/CeremonyStage";
import LiveStage from "@/components/projector/LiveStage";
import ProjectorControls from "@/components/projector/ProjectorControls";
import useTimeline from "@/hooks/use-timeline";
import { phaseSeconds } from "@/lib/eventSettings";
import { buildRehearsal, templateMap } from "@/lib/awards";
import { clipFor } from "@/lib/backgrounds";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { getShowState, hostAction } from "@/lib/show-fns";
import { newCommandId, stageOf, toggleFullscreen } from "@/lib/presenter";
import { retryWithin } from "@/lib/retry";
import { phaseElapsedMs, showLineup, toPublicState } from "@/lib/showState";
import { REVEAL_FILL_MS } from "@/lib/reveal";

/**
 * The projector mirrors the host. It never drives the show itself: it polls the
 * show state, renders the current question or the animated results, and keeps
 * the fireplace playing underneath.
 *
 * Rehearsal is local to this screen: the saved questions and names, 20 practice
 * votes per question, nothing written to the event. The demo link plays the
 * first three questions on its own and loops.
 */
export default function ShowEngine({ bundle, settings, start }) {
  const router = useRouter();
  const loadState = useServerFn(getShowState);
  const act = useServerFn(hostAction);
  const { user, isLoadingAuth } = useAuth();
  // The panel is for a signed-in event admin only. The room checks the role
  // again on every command, so this hides the controls without being the boundary.
  const canPresent = user?.role === "admin";
  const [busy, setBusy] = useState("");
  const sending = useRef(false);

  const [live, setLive] = useState(() => ({
    state: bundle.state,
    participants: 0,
    presence: null,
    recentJoins: [],
    votes: 0,
    voters: 0,
    votingClosesAt: 0,
    serverNow: Date.now(),
  }));
  const [now, setNow] = useState(() => Date.now());

  const lineup = useMemo(() => showLineup(bundle.awards), [bundle.awards]);
  const templates = useMemo(() => templateMap(bundle.templates), [bundle.templates]);
  // The demo link plays the first three questions on its own; a plain rehearsal
  // link runs the whole saved lineup.
  const demo = start === "demo";
  const practice = useMemo(
    () => buildRehearsal(bundle.awards, "rehearsal", demo ? 3 : 0),
    [bundle.awards, demo],
  );

  // A rehearsal or demo link opens straight into the practice run, from the first
  // paint, so it never depends on an effect firing after the page loads.
  const [rehearsal, setRehearsal] = useState(() =>
    start && practice.awards.length
      ? { index: 0, phase: "question", paused: false, revealMs: 0, startedAt: Date.now() }
      : null,
  );

  const snapshot = useRef(bundle.state?.snapshotId || "");
  const offset = useRef(0);
  const soundKey = useRef("");

  useEffect(() => {
    let alive = true;
    let running = false;
    let again = false;
    const poll = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const result = await loadState();
        if (!alive || !result) return;
        offset.current = (result.serverNow || Date.now()) - Date.now();
        setLive(result);
        const next = result.state?.snapshotId || "";
        if (next !== snapshot.current) {
          snapshot.current = next;
          router.invalidate();
        }
      } catch {
        // the next poll retries
      } finally {
        running = false;
        // A change that landed mid-request is fetched straight away.
        if (again) {
          again = false;
          poll();
        }
      }
    };
    poll();
    // The live subscription delivers a host tap instantly, drawn from the pushed
    // record. This slow poll only carries the vote count and who is in the room,
    // so the screen costs a fraction of the reads it used to.
    const id = window.setInterval(poll, 6000);

    // A host tap lands on the screen at once, without a database read behind it.
    let unsubscribe = () => {};
    try {
      unsubscribe = base44.entities.ShowState.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.key !== "live") return;
        setLive((current) => ({ ...current, state: toPublicState(event.data) }));
        // A reveal saves fresh results, which the stage animates from the bundle.
        const next = event.data.snapshot_id || "";
        if (next !== snapshot.current) {
          snapshot.current = next;
          router.invalidate();
        }
      });
    } catch {
      // the poll still covers it
    }

    return () => {
      alive = false;
      window.clearInterval(id);
      unsubscribe();
    };
  }, [loadState, router]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  const state = live.state || bundle.state;

  /**
   * One tap, one command. The id makes a retry harmless and the expected stage
   * makes a late tap harmless, so the two control devices can never fight.
   */
  const command = useCallback(
    async (action, value, confirm) => {
      if (sending.current) return;
      sending.current = true;
      setBusy(action);
      // Built once, outside the retry: every attempt at this tap is the same
      // command, aimed at the same stage. The room applies it at most once and
      // drops it if the show has already moved on, so a retried tap that arrives
      // late can never move the ceremony twice.
      const data = {
        action,
        value,
        command_id: newCommandId(),
        expect: stageOf(state),
        // Restarting the live event erases this run's votes, so the room asks
        // for the same confirmation the host screen sends.
        ...(confirm ? { confirm: "LIVE" } : {}),
      };
      try {
        await retryWithin(() => act({ data }), { budgetMs: 30000, base: 900 });
      } catch {
        // The screen keeps showing the room's own state; the next tap tries again.
      } finally {
        sending.current = false;
        setBusy("");
      }
    },
    [act, state],
  );

  /* ------------------------------------------------------------- rehearsal */

  const startRehearsal = useCallback(() => {
    if (!practice.awards.length) return;
    setRehearsal(
      (current) =>
        current || { index: 0, phase: "question", paused: false, revealMs: 0, startedAt: Date.now() },
    );
  }, [practice.awards.length]);

  useEffect(() => {
    if (start) startRehearsal();
  }, [start, startRehearsal]);

  const advance = useCallback(() => {
    setRehearsal((current) => {
      if (!current) return current;
      if (current.phase === "question") {
        return { ...current, phase: "results", paused: false, revealMs: 0, startedAt: Date.now() };
      }
      if (current.index + 1 < practice.awards.length) {
        return {
          index: current.index + 1,
          phase: "question",
          paused: false,
          revealMs: 0,
          startedAt: Date.now(),
        };
      }
      // A demo keeps cycling, so a screen left running never sits on a blank end.
      if (demo) {
        return { index: 0, phase: "question", paused: false, revealMs: 0, startedAt: Date.now() };
      }
      return null;
    });
  }, [practice.awards.length, demo]);

  const step = useCallback(
    (delta) => {
      setRehearsal((current) => {
        if (!current) return current;
        const index = Math.max(0, Math.min(practice.awards.length - 1, current.index + delta));
        return { index, phase: "question", paused: false, revealMs: 0, startedAt: Date.now() };
      });
    },
    [practice.awards.length],
  );

  const togglePause = useCallback(() => {
    setRehearsal((current) => {
      if (!current) return current;
      if (current.paused) {
        return { ...current, paused: false, startedAt: Date.now() - current.revealMs };
      }
      const elapsed =
        current.phase === "results"
          ? Math.min(REVEAL_FILL_MS, Math.max(0, Date.now() - current.startedAt))
          : current.revealMs;
      return { ...current, paused: true, revealMs: elapsed };
    });
  }, []);

  useTimeline(
    // A demo always runs on its own clock; a rehearsal follows the saved mode.
    !!rehearsal && (demo || settings.mode === "timer") && !rehearsal.paused,
    `${rehearsal?.index}-${rehearsal?.phase}`,
    phaseSeconds(settings, rehearsal?.phase || "question") * 1000,
    advance,
  );

  /* ----------------------------------------------------------- live state */

  const showLive = state?.showKind === "live";
  const liveIndex = Math.min(state?.index || 0, Math.max(0, lineup.length - 1));
  const liveAward = showLive ? lineup[liveIndex] || null : null;
  const liveReveal =
    showLive && state?.phase === "results"
      ? Math.min(REVEAL_FILL_MS, phaseElapsedMs(state, now + offset.current))
      : null;
  const revealDone = liveReveal !== null && liveReveal >= REVEAL_FILL_MS;

  useEffect(() => {
    if (!revealDone || !settings.winner_sound_url) return;
    const key = `${liveAward?.uid || ""}-${state?.snapshotId || ""}`;
    if (soundKey.current === key) return;
    soundKey.current = key;
    const cue = new Audio(settings.winner_sound_url);
    cue.volume = Math.min(1, Math.max(0, (settings.winner_volume ?? 70) / 100));
    cue.play().catch(() => {});
  }, [
    revealDone,
    liveAward?.uid,
    state?.snapshotId,
    settings.winner_sound_url,
    settings.winner_volume,
  ]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "f" || event.key === "F") {
        toggleFullscreen();
        return;
      }
      if (rehearsal) {
        if (event.code === "Space") {
          event.preventDefault();
          togglePause();
        }
        if (event.key === "ArrowRight") advance();
        if (event.key === "ArrowLeft") step(-1);
        if (event.key === "Escape") setRehearsal(null);
        return;
      }
      // The live show answers the same keys, so a presenter never has to reach
      // for the panel in the middle of a ceremony.
      if (!canPresent || !state || state.showKind !== "live") return;
      if (event.code === "Space") {
        event.preventDefault();
        command(state.paused ? "resume" : "pause");
      }
      if (event.key === "ArrowRight") command("next");
      if (event.key === "ArrowLeft") command("back");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rehearsal, togglePause, advance, step, canPresent, state, command]);

  const accent = settings?.accent_color || "#c9a45f";

  /* --------------------------------------------------------------- render */

  if (rehearsal) {
    const award = practice.awards[rehearsal.index];
    const result = practice.results.find((row) => row.award_id === award?.uid) || null;
    const revealMs =
      rehearsal.phase === "results"
        ? rehearsal.paused
          ? rehearsal.revealMs
          : Math.min(REVEAL_FILL_MS, Math.max(0, now - rehearsal.startedAt))
        : null;
    const onResults = rehearsal.phase === "results";
    const before = practice.awards.slice(0, rehearsal.index).filter((item) => !item.is_bonus).length;
    const elapsed = rehearsal.paused ? rehearsal.revealMs : Math.max(0, now - rehearsal.startedAt);
    const moment = onResults ? (elapsed >= REVEAL_FILL_MS ? "winner" : "results") : "question";
    const background = clipFor({
      award,
      moment,
      videos: bundle.videos,
      settings,
      elapsedMs: elapsed,
      // A rehearsal plays the host-triggered clips at their moment too, so the
      // admin sees exactly what the room will see. It never writes anything.
      cue: { awardUid: award?.uid, moment },
    });

    return (
      <div className="relative h-full w-full bg-black">
        <CeremonyStage
          settings={settings}
          template={templates[onResults ? "results" : "question"]}
          phase={rehearsal.phase}
          question={award?.question || ""}
          nominees={award?.nominees || []}
          result={result}
          lights={onResults && !award?.is_bonus ? before + 1 : before}
          star={onResults && !!award?.is_bonus}
          showTree={!!settings.tree_enabled}
          videoKey={`rehearsal-${rehearsal.index}`}
          assets={bundle.assets}
          revealMs={revealMs}
          revealSeed={`rehearsal-${award?.uid || "award"}`}
          background={background}
        />
        <RehearsalBar
          index={rehearsal.index}
          total={practice.awards.length}
          phase={rehearsal.phase}
          paused={rehearsal.paused}
          mode={settings.mode}
          demo={demo}
          accent={accent}
          onPrev={() => step(-1)}
          onNext={advance}
          onPause={togglePause}
          onStop={() => setRehearsal(null)}
        />
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <LiveStage
        bundle={bundle}
        settings={settings}
        state={state}
        now={now}
        offsetMs={offset.current}
        presence={live.presence || null}
        recentJoins={live.recentJoins || []}
        votes={live.votes || 0}
        voters={live.voters || 0}
        votingClosesAt={live.votingClosesAt || 0}
        withBackground
      />
      {isLoadingAuth ? null : (
        <ProjectorControls
          state={state}
          busy={busy}
          accent={accent}
          onAction={command}
          canPresent={canPresent}
        />
      )}
    </div>
  );
}

function RehearsalBar({
  index,
  total,
  phase,
  paused,
  mode,
  demo,
  accent,
  onPrev,
  onNext,
  onPause,
  onStop,
}) {
  const button =
    "rounded-full border border-white/20 px-4 py-1.5 text-[10px] uppercase tracking-[0.16em] text-white/70 transition hover:text-white";
  return (
    <div className="absolute inset-x-0 bottom-0 z-30 flex flex-wrap items-center justify-center gap-2 border-t border-white/10 bg-black/70 px-4 py-2.5 backdrop-blur">
      <span
        className="rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em]"
        style={{ background: accent, color: "#12241b" }}
      >
        {demo ? "Demo" : "Rehearsal"}
      </span>
      <span className="text-[11px] text-white/50">
        {index + 1} / {total} · {phase === "results" ? "results" : "question"} ·{" "}
        {demo || mode === "timer" ? "auto" : "manual"}
        {paused ? " · paused" : ""}
      </span>
      <button type="button" onClick={onPrev} className={button}>
        Back
      </button>
      <button type="button" onClick={onPause} className={button}>
        {paused ? "Resume" : "Pause"}
      </button>
      <button type="button" onClick={onNext} className={button}>
        Next
      </button>
      <button type="button" onClick={onStop} className={button}>
        {demo ? "End demo" : "End rehearsal"}
      </button>
    </div>
  );
}