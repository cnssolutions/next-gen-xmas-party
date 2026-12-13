import { memo } from "react";

/**
 * The six numbers a host glances at. Memoised so the host screen's clock tick
 * does not redraw them on every frame.
 */
function HostStats({ state, counts }) {
  const music = state?.musicStopped
    ? "Stopped"
    : state?.musicPaused
      ? "Paused"
      : state?.musicMuted
        ? "Muted"
        : "Playing";

  return (
    <section className="mt-4 grid grid-cols-2 gap-2 text-xs">
      <Chip label="Joining" value={state?.joiningOpen ? "Open" : "Closed"} good={state?.joiningOpen} />
      <Chip
        label="Voting"
        value={
          state?.votingStatus === "open" ? "Open" : state?.votingStatus === "closed" ? "Closed" : "Not open"
        }
        good={state?.votingStatus === "open"}
      />
      <Chip label="Guests here now" value={String(counts.active ?? 0)} good={(counts.active ?? 0) > 0} />
      <Chip
        label={state?.votingMode === "pre" ? "Ballots in" : "Votes this question"}
        value={
          state?.votingMode === "pre"
            ? `${counts.complete ?? 0} / ${counts.active ?? 0}`
            : `${counts.current ?? 0} / ${counts.active ?? 0}`
        }
      />
      <Chip label="Joined in total" value={String(counts.joined ?? 0)} />
      <Chip
        label="Music"
        value={music}
        good={!state?.musicMuted && !state?.musicPaused && !state?.musicStopped}
      />
    </section>
  );
}

function Chip({ label, value, good }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
      <p className="text-[9px] uppercase tracking-[0.16em] text-white/35">{label}</p>
      <p
        className={`mt-0.5 text-sm ${
          good === undefined ? "text-white/80" : good ? "text-emerald-300" : "text-amber-300"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

export default memo(HostStats);