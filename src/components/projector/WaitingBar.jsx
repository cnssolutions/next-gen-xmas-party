import { Play, Radio } from "lucide-react";

const pill =
  "flex h-10 items-center gap-2 rounded-full border border-white/15 bg-black/45 px-4 text-[10px] uppercase tracking-[0.16em] text-white/65 backdrop-blur transition hover:border-[#c9a45f]/70 hover:text-white";

export default function WaitingBar({ votingStatus, onStartRehearsal, onStartLive, onOpenVoting, onCloseVoting, busy }) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-30 flex flex-wrap items-center gap-2 bg-gradient-to-t from-black/85 to-transparent px-4 pb-4 pt-14">
      <span
        className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
          votingStatus === "open"
            ? "bg-emerald-400/20 text-emerald-300"
            : votingStatus === "closed"
              ? "bg-red-400/20 text-red-300"
              : "bg-white/10 text-white/50"
        }`}
      >
        Voting {votingStatus}
      </span>

      <button type="button" onClick={onStartRehearsal} className={pill}>
        <Play size={12} /> Start rehearsal
      </button>
      <button type="button" onClick={onStartLive} className={pill}>
        <Radio size={12} /> Start live ceremony
      </button>

      {votingStatus === "open" ? (
        <button type="button" onClick={onCloseVoting} disabled={busy} className={pill}>
          Close voting
        </button>
      ) : (
        <button type="button" onClick={onOpenVoting} disabled={busy} className={pill}>
          Open voting
        </button>
      )}
    </div>
  );
}