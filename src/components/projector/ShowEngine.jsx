import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import CeremonyStage from "@/components/stage/CeremonyStage";
import EventStage from "@/components/event/EventStage";
import ShowControls from "@/components/projector/ShowControls";
import WaitingBar from "@/components/projector/WaitingBar";
import useTimeline from "@/hooks/use-timeline";
import { phaseSeconds } from "@/lib/eventSettings";
import { buildRehearsal, templateMap } from "@/lib/awards";
import { closeVoting, openVoting } from "@/lib/show-fns";
import { REVEAL_FILL_MS } from "@/lib/reveal";

const STORE_KEY = "ngx-show-state";

// One order for both modes: the question, then the animated poll results that
// settle on the saved counts, then a hold for applause. The results screen is
// the only reveal, so there is no separate winner card.
const NEXT_PHASE = {
  timer: { question: "results", results: "applause", applause: "done" },
  manual: { question: "results", results: "done" },
};

const PHASE_KEY = {
  question: "question",
  results: "results",
  applause: "results",
};

export default function ShowEngine({ bundle, settings, start }) {
  const openFn = useServerFn(openVoting);
  const closeFn = useServerFn(closeVoting);

  const [show, setShow] = useState(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState("question");
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [votingStatus, setVotingStatus] = useState(bundle.votingStatus || "waiting");
  const [revealMs, setRevealMs] = useState(0);

  const videoRef = useRef(null);
  const bgmRef = useRef(null);
  const hideTimer = useRef(null);
  const booted = useRef(false);
  const elapsedRef = useRef(0);
  const anchorRef = useRef(0);

  // Rehearsal runs the saved lineup with stable fake votes, never sample names.
  const rehearsal = useMemo(() => buildRehearsal(bundle.awards), [bundle.awards]);

  const lineup = useMemo(() => {
    const list = show === "rehearsal" ? rehearsal.awards : bundle.awards;
    return [...list].sort((a, b) => (a.is_bonus ? 1 : 0) - (b.is_bonus ? 1 : 0));
  }, [show, bundle.awards, rehearsal.awards]);

  const results = show === "rehearsal" ? rehearsal.results : bundle.results;
  const templates = useMemo(() => templateMap(bundle.templates), [bundle.templates]);

  const startShow = useCallback(
    (kind) => {
      if (!bundle.awards.length) {
        toast.error("Add awards in Admin first.");
        return;
      }
      setShow(kind);
      setIndex(0);
      setPhase("question");
      setPaused(false);
      setControlsVisible(true);
    },
    [bundle.awards],
  );

  const advance = useCallback(() => {
    const mode = settings.mode === "manual" ? "manual" : "timer";
    const next = NEXT_PHASE[mode][phase] || "done";
    if (next === "done") {
      if (index + 1 < lineup.length) {
        setIndex(index + 1);
        setPhase("question");
      } else {
        setShow(null);
        setIndex(0);
        setPhase("question");
      }
      return;
    }
    setPhase(next);
  }, [settings.mode, phase, index, lineup.length]);

  const back = useCallback(() => {
    if (phase === "question" && index > 0) {
      setIndex(index - 1);
    }
    setPhase("question");
  }, [phase, index]);

  const jump = useCallback(
    (target) => {
      if (target < 0 || target >= lineup.length) return;
      setIndex(target);
      setPhase("question");
    },
    [lineup.length],
  );

  useTimeline(
    !!show && settings.mode === "timer" && !paused,
    `${show}-${index}-${phase}`,
    phaseSeconds(settings, phase) * 1000,
    advance,
  );

  useEffect(() => {
    setVotingStatus(bundle.votingStatus || "waiting");
  }, [bundle.votingStatus]);

  const saveState = useCallback(() => {
    try {
      if (!show) {
        window.localStorage.removeItem(STORE_KEY);
        return;
      }
      window.localStorage.setItem(
        STORE_KEY,
        JSON.stringify({ show, index, phase, paused, revealMs: Math.round(elapsedRef.current) }),
      );
    } catch {
      // storage can be blocked
    }
  }, [show, index, phase, paused]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (start === "rehearsal" || start === "live") {
      startShow(start);
      return;
    }
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved?.show) return;
      // A show saved by an older phase order resumes at the question.
      const restored = PHASE_KEY[saved.phase] ? saved.phase : "question";
      const resume = restored === "results" ? Number(saved.revealMs) || 0 : 0;
      elapsedRef.current = Math.max(0, Math.min(resume, REVEAL_FILL_MS));
      setRevealMs(elapsedRef.current);
      setShow(saved.show);
      setIndex(saved.index || 0);
      setPhase(restored);
      setPaused(!!saved.paused);
    } catch {
      // nothing saved
    }
  }, [start, startShow]);

  useEffect(() => {
    saveState();
  }, [saveState]);

  // The stocking fill runs on wall-clock time, so pausing, resuming and a
  // projector refresh all continue from the exact same point.
  useEffect(() => {
    if (!show) return;
    if (phase !== "results") {
      elapsedRef.current = 0;
      setRevealMs(0);
      return;
    }
    if (paused) return;

    anchorRef.current = Date.now() - Math.min(elapsedRef.current, REVEAL_FILL_MS);
    let frame = 0;
    let lastSaved = elapsedRef.current;
    const tick = () => {
      const value = Date.now() - anchorRef.current;
      elapsedRef.current = value;
      setRevealMs(value);
      if (value - lastSaved > 600) {
        lastSaved = value;
        saveState();
      }
      if (value < REVEAL_FILL_MS) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [show, phase, paused, index, saveState]);

  useEffect(() => {
    const element = bgmRef.current;
    if (!element) return;
    element.volume = Math.min(1, Math.max(0, settings.bgm_volume / 100));
    if (show && !muted && settings.bgm_url) element.play().catch(() => {});
    else element.pause();
  }, [show, muted, settings.bgm_url, settings.bgm_volume]);

  // The shared reveal moment: every stocking has settled on the saved counts.
  const fillDone = phase === "results" && revealMs >= REVEAL_FILL_MS;

  useEffect(() => {
    if (!fillDone || !show || muted || !settings.winner_sound_url) return;
    const cue = new Audio(settings.winner_sound_url);
    cue.volume = Math.min(1, Math.max(0, settings.winner_volume / 100));
    cue.play().catch(() => {});
  }, [fillDone, index, show, muted, settings.winner_sound_url, settings.winner_volume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else if (phase === "results" || phase === "applause") video.play().catch(() => {});
  }, [phase, paused, index]);

  useEffect(() => {
    const wake = () => {
      setControlsVisible(true);
      clearTimeout(hideTimer.current);
      if (show) hideTimer.current = setTimeout(() => setControlsVisible(false), 3200);
    };
    const onKey = (event) => {
      wake();
      if (!show) return;
      if (event.code === "Space") {
        event.preventDefault();
        setPaused((value) => !value);
      }
      if (event.key === "ArrowRight") advance();
      if (event.key === "ArrowLeft") back();
    };
    window.addEventListener("mousemove", wake);
    window.addEventListener("keydown", onKey);
    wake();
    return () => {
      clearTimeout(hideTimer.current);
      window.removeEventListener("mousemove", wake);
      window.removeEventListener("keydown", onKey);
    };
  }, [show, advance, back]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const testAudio = () => {
    if (!settings.bgm_url) {
      toast.error("Add background music in Admin first.");
      return;
    }
    const audio = new Audio(settings.bgm_url);
    audio.volume = Math.min(1, Math.max(0, settings.bgm_volume / 100));
    audio.play().catch(() => toast.error("This browser blocked audio."));
    setTimeout(() => audio.pause(), 4000);
  };

  const hostAction = async (kind) => {
    setBusy(true);
    try {
      if (kind === "open") {
        await openFn();
        setVotingStatus("open");
      } else {
        const outcome = await closeFn();
        setVotingStatus("closed");
        toast.success(`${outcome.ballots} ballots counted.`);
      }
    } catch {
      toast.error("Sign in as an admin to run voting from here.");
    } finally {
      setBusy(false);
    }
  };

  const award = lineup[index] || null;
  const awardResult = results.find((row) => row.award_id === award?.uid) || null;

  const onResults = phase === "results" || phase === "applause";
  const regularBefore = lineup.slice(0, index).filter((item) => !item.is_bonus).length;
  const lights = onResults && !award?.is_bonus ? regularBefore + 1 : regularBefore;
  const star = onResults && !!award?.is_bonus;
  const template = templates[PHASE_KEY[phase] || "question"];

  return (
    <div className="relative h-full w-full bg-black">
      <audio ref={bgmRef} src={settings.bgm_url || undefined} loop preload="auto" />

      {show ? (
        <CeremonyStage
          settings={settings}
          template={template}
          phase={phase}
          question={award?.question || ""}
          nominees={award?.nominees || []}
          result={awardResult}
          lights={lights}
          star={star}
          showTree={!!settings.tree_enabled}
          videoKey={`${show}-${index}`}
          videoRef={videoRef}
          assets={bundle.assets}
          revealMs={phase === "results" ? revealMs : null}
          revealSeed={`${award?.uid || "award"}-${awardResult?.snapshot_id || "local"}`}
        />
      ) : (
        <EventStage settings={settings} variant="projector" />
      )}

      {show ? (
        controlsVisible ? (
          <ShowControls
            kind={show}
            phase={phase}
            index={index}
            lineup={lineup}
            paused={paused}
            muted={muted}
            isFullscreen={isFullscreen}
            onPrev={back}
            onNext={advance}
            onTogglePause={() => setPaused((value) => !value)}
            onToggleMute={() => setMuted((value) => !value)}
            onJump={jump}
            onStop={() => setShow(null)}
            onFullscreen={toggleFullscreen}
            onTestAudio={testAudio}
          />
        ) : null
      ) : (
        <WaitingBar
          votingStatus={votingStatus}
          busy={busy}
          onStartRehearsal={() => startShow("rehearsal")}
          onStartLive={() => startShow("live")}
          onOpenVoting={() => hostAction("open")}
          onCloseVoting={() => hostAction("close")}
        />
      )}
    </div>
  );
}