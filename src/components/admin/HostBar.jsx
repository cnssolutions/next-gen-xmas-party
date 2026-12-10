import { Link } from "@tanstack/react-router";
import ShareDemoLinks from "@/components/admin/ShareDemoLinks";

const pill =
  "rounded-full border border-white/15 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-white/60 transition hover:border-[#c9a45f]/60 hover:text-white";

/** A quick look at the running event, with the real controls on the host screen. */
export default function HostBar({ summary }) {
  const state = summary?.state;
  const counts = summary?.counts || { joined: 0, complete: 0, current: 0 };
  const status = state?.votingStatus || "waiting";

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
            status === "open"
              ? "bg-emerald-400/15 text-emerald-300"
              : status === "closed"
                ? "bg-red-400/15 text-red-300"
                : "bg-white/10 text-white/50"
          }`}
        >
          Voting {status}
        </span>
        <span
          className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
            state?.joiningOpen === false ? "bg-amber-400/15 text-amber-300" : "bg-white/10 text-white/50"
          }`}
        >
          Joining {state?.joiningOpen === false ? "closed" : "open"}
        </span>
        <span className="mr-2 text-[11px] text-white/35">
          {counts.active ?? 0} here · {counts.joined} joined · {counts.complete} ballots ·{" "}
          {state?.votingMode === "pre" ? "pre-voting" : "live voting"}
        </span>

        <Link to="/host" target="_blank" className={pill}>
          Host screen
        </Link>
        <Link to="/projector" target="_blank" className={pill}>
          Projector
        </Link>
        <Link to="/projector" search={{ start: "rehearsal" }} target="_blank" className={pill}>
          Rehearse
        </Link>
      </div>
      <p className="mt-2 text-[11px] text-white/30">
        Open, close, pause, advance and mute music from the host screen on your phone.
      </p>
      <ShareDemoLinks />
    </div>
  );
}