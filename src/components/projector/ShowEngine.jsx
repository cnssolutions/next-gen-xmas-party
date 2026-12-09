import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import CeremonyStage from "@/components/stage/CeremonyStage";
import EventStage from "@/components/event/EventStage";
import ShowControls from "@/components/projector/ShowControls";
import WaitingBar from "@/components/projector/WaitingBar";
import useTimeline from "@/hooks/use-timeline";
import { phaseSeconds } from "@/lib/eventSettings";
import { SAMPLE_AWARDS, SAMPLE_RESULTS, templateMap } from "@/lib/awards";
import { closeVoting, openVoting } from "@/lib/show-fns";
import { REVEAL_FILL_MS } from "@/lib/reveal";

const STORE_KEY = "ngx-show-state";

const NEXT_PHASE = {
  timer: {
    question: "suspense",
    suspense: "reveal",
    reveal: "applause",
    applause: "results",
    results: "done",
  },
  manual: { question: "reveal", reveal: "results", results: "done" },
};

const PHASE_KEY = {
  question: "question",
  suspense: "question",
  reveal: "reveal",
  applause: "reveal",
  results: "results",
};

export default function ShowEngine({ bundle, settings, start }) {
  const openFn = useServerFn(openVoting);
  const closeFn = useServerFn(closeVoting);

  const [show, setShow] = useState(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState("question");
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [nameVisible, setNameVisible] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [votingStatus, setVotingStatus] = useState(bundle.votingStatus || "waiting");
  const [revealMs, setRevealMs] = useState(0);

  const videoRef = useRef(null);
  const bgmRef = useRef(null);
  const hideTimer = useRef(null);
  const keepAlive = useRef([]);
  const booted = useRef(false);
  const elapsedRef = useRef(0);
  const anchorRef = useRef(0);

  const lineup = useMemo(() => {
    const list = show === "rehearsal" ? SAMPLE_AWARDS : bundle.awards;
    return [...list].sort((a, b) => (a.is_bonus ? 1 : 0) - (b.is_bonus ? 1 : 0));
  }, [show, bundle.awards]);

  const results = show === "rehearsal" ? SAMPLE_RESULTS : bundle.results;
  const templates = useMemo(() => templateMap(bundle.templates), [bundle.templates]);

  const preload = useCallback(
    (kind) => {
      const source = kind === "rehearsal" ? SAMPLE_AWARDS : bundle.awards;
      const urls = new Set();
      for (const item of source) {
        const id = item.reveal_asset_id || settings.default_reveal_asset_id;
        const asset = bundle.assets.find((entry) => entry.id === id);
        if (asset) urls.add(asset.url);
      }
      keepAlive.current = [...urls].map((url) => {
        const video = document.createElement("video");
        video.preload = "auto";
        video.muted = true;
        video.src = url;
        return video;
      });
    },
    [bundle.awards, bundle.assets, settings.default_reveal_asset_id],
  );

  const startShow = useCallback(
    (kind) => {
      const list = kind === "rehearsal" ? SAMPLE_AWARDS : bundle.awards;
      if (!list.length) {
        toast.error(kind === "live" ? "Add awards in Admin first." : "Nothing to rehearse yet.");
        return;
      }
      preload(kind);
      setShow(kind);
      setIndex(0);
      setPhase("question");
      setPaused(false);
      setNameVisible(false);
      setControlsVisible(true);
    },
    [bundle.awards, preload],
  );

  const advance = useCallback(() => {
    const mode = settings.mode === "manual" ? "manual" : "timer";
    const next = NEXT_PHASE[mode][phase] || "done";
    if (next === "done") {
      if (index + 1 < lineup.length) {
        setIndex(index + 1);
        setPhase("question");
        setNameVisible(false);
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
      setNameVisible(false);
    }
    setPhase("question");
  }, [phase, index]);

  const jump = useCallback(
    (target) => {
      if (target < 0 || target >= lineup.length) return;
      setIndex(target);
      setPhase("question");
      setNameVisible(false);
    },
    [lineup.length],
  );

  useTimeline(
    !!show && settings.mode === "timer" && !paused,
    `${show}-${index}-${phase}`,
    phaseSeconds(settings, phase) * 1000,
    advance,
  );

  useTimeline(
    !!show && phase === "reveal" && !paused,
    `name-${show}-${index}`,
    settings.t_winner_delay * 1000,
    () => setNameVisible(true),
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
      const resume = saved.phase === "results" ? Number(saved.revealMs) || 0 : 0;
      elapsedRef.current = Math.max(0, Math.min(resume, REVEAL_FILL_MS));
      setRevealMs(elapsedRef.current);
      setShow(saved.show);
      setIndex(saved.index || 0);
      setPhase(saved.phase || "question");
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

  useEffect(() => {
    if (phase !== "reveal" || !show || muted || !settings.winner_sound_url) return;
    const cue = new Audio(settings.winner_sound_url);
    cue.volume = Math.min(1, Math.max(0, settings.winner_volume / 100));
    cue.play().catch(() => {});
  }, [phase, index, show, muted, settings.winner_sound_url, settings.winner_volume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else if (phase === "reveal" || phase === "applause") video.play().catch(() => {});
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
  const winner =
    awardResult?.total_votes > 0 && awardResult?.nominees?.length > 0
      ? [...awardResult.nominees].sort((a, b) => b.votes - a.votes)[0]
      : null;
  const revealAsset =
    bundle.assets.find(
      (asset) => asset.id === (award?.reveal_asset_id || settings.default_reveal_asset_id),
    ) || null;

  const regularBefore = lineup.slice(0, index).filter((item) => !item.is_bonus).length;
  const lights = phase === "results" && !award?.is_bonus ? regularBefore + 1 : regularBefore;
  const star = phase === "results" && !!award?.is_bonus;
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
          winnerName={nameVisible ? winner?.name || "" : ""}
          result={awardResult}
          lights={lights}
          star={star}
          showTree={!!settings.tree_enabled}
          artAsset={PHASE_KEY[phase] === "reveal" ? revealAsset : null}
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