import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Lock,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trophy,
  Volume2,
  VolumeX,
  Vote,
  X,
} from "lucide-react";
import { toggleFullscreen } from "@/lib/presenter";
import { useAuth } from "@/lib/AuthContext";

/**
 * The projector's own controls, kept off the presentation until a presenter asks
 * for them. A small button in the bottom-right corner opens the panel, and the
 * same button — labelled Hide — closes it. Nothing else moves or resizes the stage.
 *
 * Only a signed-in event admin gets the real panel; anyone else is told to sign
 * in. The room checks the role again on every command, so this is convenience,
 * not the boundary.
 */
export default function ProjectorControls({ state, busy, accent, onAction, canPresent }) {
  const [open, setOpen] = useState(false);
  const { navigateToLogin } = useAuth();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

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

  // Ending and restarting change the whole room, so they ask first. Restarting
  // the live event clears this run's votes, and carries the confirmation the
  // room requires for it.
  const endShow = () => {
    if (!window.confirm("End the show on the projector?")) return;
    onAction?.("end");
  };

  const restartGame = () => {
    if (
      !window.confirm(
        "Restart the game? This clears this run's votes and results and puts the welcome screen back up. Guests stay joined.",
      )
    )
      return;
    onAction?.("restart", undefined, true);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-40">
      {open ? (
        <div
          data-testid="projector-controls"
          className="pointer-events-auto absolute bottom-14 right-3 z-[95] w-[252px] rounded-2xl border border-white/15 bg-black/90 p-2.5 shadow-2xl backdrop-blur-md"
        >
          <div className="mb-2 flex items-center justify-between px-0.5">
            <span className="text-[9px] uppercase tracking-[0.22em] text-white/40">
              {canPresent ? "Presenter" : "Controls"}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Hide controls"
              className="rounded-full p-0.5 text-white/40 transition hover:text-white"
            >
              <X size={13} />
            </button>
          </div>

          {canPresent ? (
            <>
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

              <div className="mt-2 flex gap-1.5 border-t border-white/10 pt-2">
                {live ? (
                  <button
                    type="button"
                    onClick={endShow}
                    disabled={!!busy}
                    data-testid="projector-end"
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[9px] uppercase tracking-[0.1em] text-white/55 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-40"
                  >
                    <Square size={11} />
                    End show
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={restartGame}
                  disabled={!!busy}
                  data-testid="projector-restart"
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[9px] uppercase tracking-[0.1em] text-white/55 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-40"
                >
                  <RefreshCw size={11} />
                  Restart
                </button>
              </div>
            </>
          ) : (
            <div className="px-0.5 pb-0.5">
              <p className="text-[11px] leading-relaxed text-white/70">
                Sign in as an event admin to start and control the show.
              </p>
              <button
                type="button"
                onClick={navigateToLogin}
                className="mt-2 w-full rounded-lg px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em]"
                style={{ background: accent || "#c9a45f", color: "#12241b" }}
              >
                Sign in
              </button>
            </div>
          )}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Hide presenter controls" : "Show presenter controls"}
        title={open ? "Hide presenter controls" : "Show presenter controls"}
        data-testid="projector-controls-trigger"
        className="pointer-events-auto absolute bottom-3 right-3 z-[95] flex items-center gap-1.5 rounded-full border border-white/25 bg-black/75 px-3 py-1.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-white/80 shadow-lg backdrop-blur transition hover:bg-black/90 hover:text-white"
      >
        {canPresent ? <SlidersHorizontal size={12} /> : <Lock size={12} />}
        {open ? "Hide" : "Controls"}
      </button>
    </div>
  );
}