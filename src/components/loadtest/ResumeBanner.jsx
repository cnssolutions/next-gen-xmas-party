import { RotateCcw, Trash2 } from "lucide-react";

function whenSaved(iso) {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * The record a refresh left behind: who was in the room, how far the show got and
 * when it was last written. Resuming keeps those guests and skips the votes the
 * server already confirmed, so nothing is played or counted twice.
 */
export default function ResumeBanner({ saved, onResume, onDiscard, disabled = false }) {
  if (!saved) return null;
  const guests = saved.guests || [];
  const joined = guests.filter((guest) => guest.joined).length;
  const done = (saved.answered || []).length;
  const label = saved.mode === "realistic" ? "realistic" : "accelerated";

  return (
    <div
      className="rounded-xl border border-[#c9a45f]/40 bg-[#c9a45f]/[0.08] p-3.5"
      data-testid="loadtest-resume"
    >
      <p className="text-sm text-[#f7efdd]">A run was interrupted</p>
      <p className="mt-1 text-[11px] leading-relaxed text-white/45">
        {done} of {saved.total || "?"} questions saved · {joined} of {saved.count || joined} guests in
        the room · {label} · saved {whenSaved(saved.savedAt)}
      </p>
      <p className="mt-1 text-[11px] leading-relaxed text-white/30">
        Resuming keeps the same guests and skips the votes already confirmed, so nothing is counted
        twice. Starting a new run replaces this one.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onResume}
          disabled={disabled}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#c9a45f] px-3 py-1.5 text-xs font-semibold text-[#12241b] transition hover:bg-[#d7b676] disabled:opacity-40"
          data-testid="loadtest-resume-start"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Resume run
        </button>
        <button
          type="button"
          onClick={onDiscard}
          disabled={disabled}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/60 transition hover:border-white/30 hover:text-white/85 disabled:opacity-40"
          data-testid="loadtest-resume-discard"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Discard
        </button>
      </div>
    </div>
  );
}