import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { hostAction } from "@/lib/show-fns";

/**
 * The room's music, controlled from any phone. It only changes the shared
 * show state, so nothing here plays a sound: the projector computer obeys.
 */
export default function MusicPauseButton({ state, onChanged }) {
  const act = useServerFn(hostAction);
  const [busy, setBusy] = useState("");
  const paused = !!state?.musicPaused;
  const muted = !!state?.musicMuted;

  const send = async (action, value) => {
    setBusy(action);
    try {
      await act({ data: { action, value } });
      await onChanged?.();
    } finally {
      setBusy("");
    }
  };

  const hint = paused
    ? "Paused on the projector. Resuming continues the same track from the same second."
    : muted
      ? "Silent on the projector. The track keeps its place while it is muted."
      : "Playing on the projector computer only. Phones and tablets stay silent.";

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-3">
      <span className="block text-sm text-[#f7efdd]">Music on the projector</span>
      <span className="mt-0.5 block text-xs text-white/30">{hint}</span>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => send("set_music_paused", !paused)}
          disabled={!!busy}
          className={`flex items-center justify-center gap-2 rounded-full px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] transition disabled:opacity-50 ${
            paused
              ? "bg-[#c9a45f] text-[#12241b] hover:bg-[#d8b473]"
              : "border border-white/20 text-white/70 hover:text-white"
          }`}
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
          {paused ? "Resume for everyone" : "Pause for everyone"}
        </button>
        <button
          type="button"
          onClick={() => send("set_music_muted", !muted)}
          disabled={!!busy}
          className={`flex items-center justify-center gap-2 rounded-full px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] transition disabled:opacity-50 ${
            muted
              ? "bg-[#c9a45f] text-[#12241b] hover:bg-[#d8b473]"
              : "border border-white/20 text-white/70 hover:text-white"
          }`}
        >
          {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          {muted ? "Unmute for everyone" : "Mute for everyone"}
        </button>
      </div>
      <span className="mt-2 block text-xs text-white/30">{hint}</span>
    </div>
  );
}