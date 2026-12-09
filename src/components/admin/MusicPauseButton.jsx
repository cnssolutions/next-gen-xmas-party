import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pause, Play } from "lucide-react";
import { hostAction } from "@/lib/show-fns";

/**
 * One switch for the whole room: it freezes the shared music clock, so every
 * screen stops on the same second and continues from it when the host resumes.
 * It is separate from each device's own mute.
 */
export default function MusicPauseButton({ state, onChanged }) {
  const act = useServerFn(hostAction);
  const [busy, setBusy] = useState(false);
  const paused = !!state?.musicPaused;

  const toggle = async () => {
    setBusy(true);
    try {
      await act({ data: { action: "set_music_paused", value: !paused } });
      await onChanged?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <span className="block text-sm text-[#f7efdd]">Music for everyone</span>
          <span className="mt-0.5 block text-xs text-white/30">
            {paused
              ? "Paused on every screen. Resuming continues the same track from the same second."
              : "Playing in sync on the projector, the welcome page and every guest phone."}
          </span>
        </span>
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className={`flex items-center gap-2 rounded-full px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] transition disabled:opacity-50 ${
            paused
              ? "bg-[#c9a45f] text-[#12241b] hover:bg-[#d8b473]"
              : "border border-white/20 text-white/70 hover:text-white"
          }`}
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
          {busy
            ? "Working…"
            : paused
              ? "Resume Music for Everyone"
              : "Pause Music for Everyone"}
        </button>
      </div>
    </div>
  );
}