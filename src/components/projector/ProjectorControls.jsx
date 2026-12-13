import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  Volume2,
  VolumeX,
  Vote,
  X,
} from "lucide-react";
import { toggleFullscreen } from "@/lib/presenter";

/** How close to the bottom-right corner the pointer has to get. */
const CORNER = 140;
/** How long the panel waits once the pointer has left it. */
const HIDE_MS = 3000;

/**
 * The projector's own controls, kept off the presentation until a presenter asks
 * for them. They float above the stage and never move or resize it.
 *
 * Only rendered for a signed-in event admin: an unauthenticated viewer sees the
 * ceremony and nothing else. The room itself checks the role again on every
 * command, so hiding the panel is convenience, not the boundary.
 */
export default function ProjectorControls({ state, busy, accent, onAction }) {
  const [open, setOpen] = useState(false);
  const hovering = useRef(false);
  const timer = useRef(null);

  const clear = useCallback(() => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clear();
    hovering.current = false;
    setOpen(false);
  }, [clear]);

  const arm = useCallback(() => {
    clear();
    timer.current = window.setTimeout(close, HIDE_MS);
  }, [clear, close]);

  useEffect(() => () => clear(), [clear]);

  // The corner is the trigger. Anywhere else counts as leaving, so the panel
  // steps aside three seconds after the pointer stops moving.
  useEffect(() => {
    const onMove = (event) => {
      if (event.clientX > window.innerWidth - CORNER && event.clientY > window.innerHeight - CORNER) {
        clear();
        setOpen(true);
        return;
      }
      if (!open || hovering.current) return;
      arm();
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [open, arm, clear]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  const live = state?.showKind === "live";
  const onResults = state?.phase === "results";
  const votingOpen = state?.votingStatus === "open";
  const index = state?.index || 0;
  const muted = !!state?.musicMuted;

  // The one thing the presenter is about to want, always the biggest button.
  let primary;
  if (!live) primary = { label: "Start live show", action: "start_live" };
  else if (onResults) primary = { label: "Next question", action: "next" };
  else if (votingOpen) primary = { label: "Close voting & reveal", action: "close_voting" };
  else primary = { label: "Reveal results", action: "reveal" };

  // Only what the current stage can actually use.
  const items = [];
  if (live && !onResults && !votingOpen) {
    items.push({ label: "Open voting", icon: Vote, action: "open_voting" });
  }
  if (live && !onResults && votingOpen) {
    items.push({ label: "Close voting", icon: Vote, action: "close_voting" });
  }
  if (live && !onResults) {
    items.push({ label: "Show results", icon: Eye, action: "reveal" });
    items.push({ label: "Next question", icon: ChevronRight, action: "next" });
  }
  if (live && onResults) {
    items.push({ label: "Reveal winner", icon: Trophy, action: "reveal_winner" });
    items.push({ label: "Replay animation", icon: RotateCcw, action: "reveal" });
  }
  if (live && index > 0) {
    items.push({ label: "Previous question", icon: ChevronLeft, action: "back" });
  }
  if (live) {
    items.push({
      label: state?.paused ? "Resume" : "Pause",
      icon: state?.paused ? Play : Pause,
      action: state?.paused ? "resume" : "pause",
    });
  }
  items.push({
    label: muted ? "Unmute" : "Mute",
    icon: muted ? VolumeX : Volume2,
    action: "set_music_muted",
    value: !muted,
  });
  items.push({ label: "Fullscreen", icon: Maximize2, action: "fullscreen" });

  const send = (item) => {
    if (item.action === "fullscreen") {
      toggleFullscreen();
      return;
    }
    onAction?.(item.action, item.value);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Presenter controls"
          title="Presenter controls"
          data-testid="projector-controls-trigger"
          className="pointer-events-auto absolute bottom-0 right-0 flex h-10 w-10 items-center justify-center text-white/20 transition hover:text-white/70"
        >
          <SlidersHorizontal size={14} />
        </button>
      ) : null}

      {open ? (
        <div
          onMouseEnter={() => {
            hovering.current = true;
            clear();
          }}
          onMouseLeave={() => {
            hovering.current = false;
            arm();
          }}
          data-testid="projector-controls"
          className="pointer-events-auto absolute bottom-3 right-3 w-[252px] rounded-2xl border border-white/10 bg-black/85 p-2.5 shadow-2xl backdrop-blur-md"
        >
          <div className="mb-2 flex items-center justify-between px-0.5">
            <span className="text-[9px] uppercase tracking-[0.22em] text-white/40">Presenter</span>
            <button
              type="button"
              onClick={close}
              aria-label="Hide controls"
              className="rounded-full p-0.5 text-white/35 transition hover:text-white"
            >
              <X size={13} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => send(primary)}
            disabled={!!busy}
            data-testid="projector-primary"
            className="w-full rounded-xl px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition disabled:opacity-40"
            style={{ background: accent || "#c9a45f", color: "#12241b" }}
          >
            {primary.label}
          </button>

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={`${item.action}-${item.label}`}
                  type="button"
                  onClick={() => send(item)}
                  disabled={!!busy}
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[9px] uppercase tracking-[0.1em] text-white/70 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-40"
                >
                  <Icon size={12} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}