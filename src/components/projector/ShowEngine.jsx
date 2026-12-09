import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import CeremonyStage from "@/components/stage/CeremonyStage";
import EventStage from "@/components/event/EventStage";
import LiveJoinFeed from "@/components/projector/LiveJoinFeed";
import useTimeline from "@/hooks/use-timeline";
import { phaseSeconds } from "@/lib/eventSettings";
import { buildRehearsal, templateMap } from "@/lib/awards";
import { getShowState } from "@/lib/show-fns";
import { phaseElapsedMs, showLineup } from "@/lib/showState";
import { REVEAL_FILL_MS } from "@/lib/reveal";

/**
 * The projector mirrors the host. It never drives the show itself: it polls the
 * show state, renders the current question or the animated results, and keeps
 * the fireplace playing underneath.
 *
 * Rehearsal is local to this screen: same saved questions, 25 practice votes per
 * question, nothing written to the event.
 */
export default function ShowEngine({ bundle, settings, start }) {
  const router = useRouter();
  const loadState = useServerFn(getShowState);

  const [live, setLive] = useState(() => ({
    state: bundle.state,
    participants: 0,
    presence: null,
    recentJoins: [],
    serverNow: Date.now(),
  }));
  const [now, setNow] = useState(() => Date.now());

  const lineup = useMemo(() => showLineup(bundle.awards), [bundle.awards]);
  const templates = useMemo(() => templateMap(bundle.templates), [bundle.templates]);
  const practice = useMemo(() => buildRehearsal(bundle.awards), [bundle.awards]);

  // A rehearsal link opens straight into the practice run, from the first paint,
  // so it never depends on an effect firing after the page loads.
  const [rehearsal, setRehearsal] = useState(() =>
    start === "rehearsal" && practice.awards.length
      ? { index: 0, phase: "question", paused: false, revealMs: 0, startedAt: Date.now() }
      : null,
  );

  const snapshot = useRef(bundle.state?.snapshotId || "");
  const offset = useRef(0);
  const soundKey = useRef("");

  useEffect(() => {
    let alive = true;
    const poll = async () => {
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
      }
    };
    poll();
    const id = window.setInterval(poll, 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [loadState, router]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  const state = live.state || bundle.state;

  /* ------------------------------------------------------------- rehearsal */

  const startRehearsal = useCallback(() => {
    if (!practice.awards.length) return;
    setRehearsal(
      (current) =>
        current || { index: 0, phase: "question", paused: false, revealMs: 0, startedAt: Date.now() },
    );
  }, [practice.awards.length]);

  useEffect(() => {
    if (start === "rehearsal") startRehearsal();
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
      return null;
    });
  }, [practice.awards.length]);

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
    !!rehearsal && settings.mode === "timer" && !rehearsal.paused,
    `${rehearsal?.index}-${rehearsal?.phase}`,
    phaseSeconds(settings, rehearsal?.phase || "question") * 1000,
    advance,
  );

  /* ----------------------------------------------------------- live state */

  const showLive = state?.showKind === "live";
  const liveIndex = Math.min(state?.index || 0, Math.max(0, lineup.length - 1));
  const liveAward = showLive ? lineup[liveIndex] || null : null;
  const liveResult = liveAward
    ? bundle.results.find((row) => row.award_id === liveAward.uid) || null
    : null;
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
        if (document.fullscreenElement) document.exitFullscreen?.();
        else document.documentElement.requestFullscreen?.().catch(() => {});
      }
      if (!rehearsal) return;
      if (event.code === "Space") {
        event.preventDefault();
        togglePause();
      }
      if (event.key === "ArrowRight") advance();
      if (event.key === "ArrowLeft") step(-1);
      if (event.key === "Escape") setRehearsal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rehearsal, togglePause, advance, step]);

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
        />
        <RehearsalBar
          index={rehearsal.index}
          total={practice.awards.length}
          phase={rehearsal.phase}
          paused={rehearsal.paused}
          mode={settings.mode}
          accent={accent}
          onPrev={() => step(-1)}
          onNext={advance}
          onPause={togglePause}
          onStop={() => setRehearsal(null)}
        />
      </div>
    );
  }

  if (showLive && liveAward) {
    const onResults = state.phase === "results";
    const before = lineup.slice(0, liveIndex).filter((item) => !item.is_bonus).length;
    return (
      <div className="relative h-full w-full bg-black">
        <CeremonyStage
          settings={settings}
          template={templates[onResults ? "results" : "question"]}
          phase={state.phase}
          question={liveAward.question || ""}
          nominees={liveAward.nominees || []}
          result={liveResult}
          lights={onResults && !liveAward.is_bonus ? before + 1 : before}
          star={onResults && !!liveAward.is_bonus}
          showTree={!!settings.tree_enabled}
          videoKey={`live-${liveAward.uid}`}
          assets={bundle.assets}
          revealMs={liveReveal}
          revealSeed={`${liveAward.uid}-${state.snapshotId || "live"}`}
        />
        {state.paused ? (
          <div className="absolute right-4 top-4 rounded-full border border-white/20 bg-black/60 px-3 py-1 text-[10px] uppercase tracking-[0.2em] text-white/60">
            Paused
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-black">
      <EventStage settings={settings} variant="projector" presence={live.presence || null} />
      <LiveJoinFeed
        participants={live.presence?.active ?? live.participants ?? 0}
        recentJoins={live.recentJoins || []}
        enabled={state?.welcomeMessages !== false}
        accent={accent}
      />
    </div>
  );
}

function RehearsalBar({ index, total, phase, paused, mode, accent, onPrev, onNext, onPause, onStop }) {
  const button =
    "rounded-full border border-white/20 px-4 py-1.5 text-[10px] uppercase tracking-[0.16em] text-white/70 transition hover:text-white";
  return (
    <div className="absolute inset-x-0 bottom-0 z-30 flex flex-wrap items-center justify-center gap-2 border-t border-white/10 bg-black/70 px-4 py-2.5 backdrop-blur">
      <span
        className="rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em]"
        style={{ background: accent, color: "#12241b" }}
      >
        Rehearsal
      </span>
      <span className="text-[11px] text-white/50">
        {index + 1} / {total} · {phase === "results" ? "results" : "question"} ·{" "}
        {mode === "timer" ? "auto" : "manual"}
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
        End rehearsal
      </button>
    </div>
  );
}