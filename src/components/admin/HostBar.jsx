import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { openVoting, closeVoting } from "@/lib/show-fns";

const pill =
  "rounded-full border border-white/15 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-white/60 transition hover:border-[#c9a45f]/60 hover:text-white";

export default function HostControls({ summary, onChanged }) {
  const openFn = useServerFn(openVoting);
  const closeFn = useServerFn(closeVoting);
  const [busy, setBusy] = useState("");

  const status = summary?.votingStatus || "waiting";

  const run = async (kind) => {
    setBusy(kind);
    try {
      if (kind === "open") {
        await openFn();
        toast.success("Voting is open. Waiting phones get the ballot now.");
      } else {
        const result = await closeFn();
        toast.success(
          `Voting closed. ${result.ballots} ballots counted into ${result.results} results.`,
        );
      }
      onChanged?.();
    } catch {
      toast.error("That did not work. Are you signed in as an admin?");
    } finally {
      setBusy("");
    }
  };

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
        <span className="mr-2 text-[11px] text-white/35">
          {summary?.ballots ?? 0} ballots · {summary?.awards ?? 0} awards
        </span>

        <Link to="/projector" target="_blank" className={pill}>
          Open projector
        </Link>
        <Link
          to="/projector"
          search={{ start: "rehearsal" }}
          target="_blank"
          className={pill}
        >
          Start rehearsal
        </Link>

        {status === "open" ? (
          <button
            type="button"
            onClick={() => run("close")}
            disabled={busy === "close"}
            className="rounded-full bg-[#c9a45f] px-4 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#12241b] transition hover:brightness-105 disabled:opacity-40"
          >
            Close voting
          </button>
        ) : (
          <button
            type="button"
            onClick={() => run("open")}
            disabled={busy === "open"}
            className="rounded-full bg-[#c9a45f] px-4 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#12241b] transition hover:brightness-105 disabled:opacity-40"
          >
            {busy === "open" ? "Opening…" : "Open voting"}
          </button>
        )}
        <Link
          to="/projector"
          search={{ start: "live" }}
          target="_blank"
          className={pill}
        >
          Start live ceremony
        </Link>
      </div>
    </div>
  );
}