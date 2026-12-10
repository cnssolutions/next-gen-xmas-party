import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import LiveStage from "@/components/projector/LiveStage";
import { getCeremonyBundle } from "@/lib/show-fns";

/**
 * A small live copy of the projector screen. It redraws whenever the show
 * moves, so the host always knows exactly what the room is looking at.
 */
export default function HostPreview({
  state,
  settings,
  presence,
  now,
  offsetMs = 0,
  votes = 0,
  voters = 0,
  votingClosesAt = 0,
}) {
  const bundleFn = useServerFn(getCeremonyBundle);
  const [bundle, setBundle] = useState(null);
  const key = [
    state?.showKind || "",
    state?.index || 0,
    state?.phase || "",
    state?.snapshotId || "",
  ].join("-");

  useEffect(() => {
    let alive = true;
    bundleFn()
      .then((result) => {
        if (alive) setBundle(result);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bundleFn, key]);

  const live = state?.showKind === "live";

  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-black">
      <div className="flex items-center justify-between px-3 py-2">
        <p className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-white/45">
          <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-red-400" : "bg-emerald-400"}`} />
          Live screen
        </p>
        <p className="text-[10px] uppercase tracking-[0.14em] text-white/30">
          {live ? "On the big screen now" : "Welcome screen"}
        </p>
      </div>
      <div className="relative aspect-video w-full border-t border-white/10">
        {bundle ? (
          <div className="pointer-events-none absolute inset-0">
            <LiveStage
              bundle={bundle}
              settings={settings}
              state={state}
              now={now}
              offsetMs={offsetMs}
              presence={presence}
              recentJoins={presence?.recent || []}
              votes={votes}
              voters={voters}
              votingClosesAt={votingClosesAt}
            />
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-[10px] uppercase tracking-[0.2em] text-white/30">
            Loading preview…
          </div>
        )}
      </div>
    </section>
  );
}