import CeremonyStage from "@/components/stage/CeremonyStage";
import EventStage from "@/components/event/EventStage";
import LiveJoinFeed from "@/components/projector/LiveJoinFeed";
import VoteProgress from "@/components/projector/VoteProgress";
import { templateMap } from "@/lib/awards";
import { clipFor, parseCue } from "@/lib/backgrounds";
import { phaseElapsedMs, showLineup } from "@/lib/showState";
import { REVEAL_FILL_MS } from "@/lib/reveal";

/**
 * The live screen itself: the ceremony when the show is running, the welcome
 * stage when it is not. The projector shows it full screen and the host page
 * shows the same thing small, so the host always sees what the room sees.
 * Everything is laid out in container units, so it scales to any box.
 */
export default function LiveStage({
  bundle,
  settings,
  state,
  now,
  offsetMs = 0,
  presence = null,
  recentJoins = [],
  votes = 0,
  voters = 0,
  votingClosesAt = 0,
  // Only the projector itself plays background clips; the host's copy stays light.
  withBackground = false,
}) {
  const cfg = settings || bundle?.settings || {};
  const lineup = showLineup(bundle?.awards || []);
  const templates = templateMap(bundle?.templates || []);
  const showLive = state?.showKind === "live";
  const index = Math.min(state?.index || 0, Math.max(0, lineup.length - 1));
  const award = showLive ? lineup[index] || null : null;

  if (showLive && award) {
    const onResults = state.phase === "results";
    const result = (bundle?.results || []).find((row) => row.award_id === award.uid) || null;
    const elapsed = phaseElapsedMs(state, (now || Date.now()) + offsetMs);
    const revealMs = onResults ? Math.min(REVEAL_FILL_MS, elapsed) : null;
    const before = lineup.slice(0, index).filter((item) => !item.is_bonus).length;
    const moment = onResults ? (revealMs >= REVEAL_FILL_MS ? "winner" : "results") : "question";
    const background = withBackground
      ? clipFor({
          award,
          moment,
          videos: bundle?.videos,
          settings: cfg,
          elapsedMs: elapsed,
          cue: parseCue(state?.bgCue),
        })
      : null;

    return (
      <div className="relative h-full w-full bg-black">
        <CeremonyStage
          settings={cfg}
          template={templates[onResults ? "results" : "question"]}
          phase={state.phase}
          question={award.question || ""}
          nominees={award.nominees || []}
          result={result}
          lights={onResults && !award.is_bonus ? before + 1 : before}
          star={onResults && !!award.is_bonus}
          showTree={!!cfg.tree_enabled}
          videoKey={`live-${award.uid}`}
          assets={bundle?.assets || []}
          revealMs={revealMs}
          revealSeed={`${award.uid}-${state.snapshotId || "live"}`}
          background={background}
        />
        {state.paused ? (
          <div className="absolute right-3 top-3 rounded-full border border-white/20 bg-black/60 px-2.5 py-1 text-[9px] uppercase tracking-[0.2em] text-white/60">
            Paused
          </div>
        ) : null}
        {!onResults ? (
          <VoteProgress
            votes={votes}
            voters={voters}
            closesAt={votingClosesAt}
            now={(now || Date.now()) + offsetMs}
            accent={cfg.accent_color || "#c9a45f"}
            closed={state.votingStatus === "closed"}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-black">
      <EventStage settings={cfg} variant="projector" presence={presence} />
      <LiveJoinFeed
        participants={presence?.active ?? 0}
        recentJoins={recentJoins || []}
        enabled={state?.welcomeMessages !== false}
        accent={cfg.accent_color || "#c9a45f"}
      />
    </div>
  );
}