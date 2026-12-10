import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pause, Play, Square, Volume2, VolumeX } from "lucide-react";
import { hostAction } from "@/lib/show-fns";

const BTN =
  "flex items-center justify-center gap-2 rounded-full px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] transition disabled:opacity-50";
const ON = "bg-[#c9a45f] text-[#12241b] hover:bg-[#d8b473]";
const OFF = "border border-white/20 text-white/70 hover:text-white";

const MODE_LABEL = { playing: "Playing", paused: "Paused", stopped: "Stopped" };
const MODE_STYLE = {
  playing: "border-emerald-300/40 text-emerald-200",
  paused: "border-amber-300/40 text-amber-200",
  stopped: "border-white/20 text-white/50",
};

/**
 * The room's music, saved with the event. Play, pause, stop and mute are written
 * to the shared show state, so every screen and every page change obeys them
 * instead of each one starting the music again on its own.
 */
export default function MasterMusicControl({ state, onChanged }) {
  const act = useServerFn(hostAction);
  const [busy, setBusy] = useState("");
  const paused = !!state?.musicPaused;
  const stopped = !!state?.musicStopped;
  const muted = !!state?.musicMuted;
  const mode = stopped ? "stopped" : paused ? "paused" : "playing";

  const send = async (action, value) => {
    setBusy(action);
    try {
      await act({ data: { action, value } });
      await onChanged?.();
    } finally {
      setBusy("");
    }
  };

  const hint =
    mode === "stopped"
      ? "Silent everywhere until you press Play. The saved state keeps it stopped."
      : mode === "paused"
        ? "Held on the same second for everyone. Play carries on from there."
        : muted
          ? "Playing silently. The track keeps its place while it is muted."
          : "Plays on the projector and the welcome page. Phones and tablets stay silent.";

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-sm text-[#f7efdd]">Music, saved for every screen</span>
          <span className="mt-0.5 block text-xs text-white/30">{hint}</span>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] ${MODE_STYLE[mode]}`}
        >
          {MODE_LABEL[mode]}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => send("set_music_playing", true)}
          disabled={!!busy || mode === "playing"}
          className={`${BTN} ${mode === "playing" ? ON : OFF}`}
        >
          <Play size={14} /> Play
        </button>
        <button
          type="button"
          onClick={() => send("set_music_paused", true)}
          disabled={!!busy || mode === "paused"}
          className={`${BTN} ${mode === "paused" ? ON : OFF}`}
        >
          <Pause size={14} /> Pause
        </button>
        <button
          type="button"
          onClick={() => send("set_music_stopped", true)}
          disabled={!!busy || mode === "stopped"}
          className={`${BTN} ${mode === "stopped" ? ON : OFF}`}
        >
          <Square size={12} /> Stop
        </button>
      </div>

      <button
        type="button"
        onClick={() => send("set_music_muted", !muted)}
        disabled={!!busy}
        className={`mt-2 w-full ${BTN} ${muted ? ON : OFF}`}
      >
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        {muted ? "Unmute for everyone" : "Mute for everyone"}
      </button>
    </div>
  );
}