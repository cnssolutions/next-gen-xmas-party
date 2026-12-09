import {
  Maximize,
  Minimize,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";

const icon =
  "flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/40 text-white/70 backdrop-blur transition hover:border-[#c0a15f]/70 hover:text-white";

export default function ShowControls({
  kind,
  phase,
  index,
  lineup,
  paused,
  muted,
  isFullscreen,
  onPrev,
  onNext,
  onTogglePause,
  onToggleMute,
  onJump,
  onStop,
  onFullscreen,
  onTestAudio,
}) {
  const live = kind === "live";

  return (
    <div className="absolute inset-x-0 bottom-0 z-30 flex flex-wrap items-center gap-2 bg-gradient-to-t from-black/85 to-transparent px-4 pb-4 pt-12">
      <span
        className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${
          live ? "bg-emerald-400/20 text-emerald-300" : "bg-amber-300/20 text-amber-200"
        }`}
      >
        {live ? "Live" : "Rehearsal"}
      </span>
      <span className="px-1 text-[10px] uppercase tracking-[0.16em] text-white/40">
        {phase} · {index + 1}/{lineup.length}
      </span>

      <button type="button" onClick={onPrev} className={icon} aria-label="Previous">
        <SkipBack size={15} />
      </button>
      <button type="button" onClick={onTogglePause} className={icon} aria-label="Pause">
        {paused ? <Play size={15} /> : <Pause size={15} />}
      </button>
      <button type="button" onClick={onNext} className={icon} aria-label="Next">
        <SkipForward size={15} />
      </button>
      <button type="button" onClick={onToggleMute} className={icon} aria-label="Mute">
        {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
      </button>

      <select
        value={index}
        onChange={(event) => onJump(Number(event.target.value))}
        className="h-9 max-w-[220px] rounded-full border border-white/15 bg-black/40 px-3 text-[11px] text-white/70 backdrop-blur outline-none"
      >
        {lineup.map((award, position) => (
          <option key={award.uid} value={position} className="bg-[#0b1a14] text-white">
            {position + 1}. {award.question.slice(0, 48)}
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={onTestAudio}
        className="h-9 rounded-full border border-white/15 bg-black/40 px-3 text-[10px] uppercase tracking-[0.14em] text-white/60 backdrop-blur transition hover:text-white"
      >
        Test audio
      </button>

      <button type="button" onClick={onFullscreen} className={icon} aria-label="Fullscreen">
        {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
      </button>

      <button
        type="button"
        onClick={onStop}
        className="ml-auto flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-3 text-[10px] uppercase tracking-[0.14em] text-white/60 backdrop-blur transition hover:text-white"
      >
        <Square size={12} /> End
      </button>
    </div>
  );
}