import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Volume2, VolumeX } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { normalizeSettings } from "@/lib/eventSettings";
import { getServerTime } from "@/lib/server-fns";
import { getShowState } from "@/lib/show-fns";
import * as music from "@/lib/musicSync";

/** Only a desktop computer plays the playlist; phones and tablets stay silent. */
function playsHere() {
  const ua = navigator.userAgent || "";
  const phone = /Android|iPhone|iPod|Windows Phone|Opera Mini|IEMobile|Mobile/i.test(ua);
  const tablet =
    /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return !phone && !tablet;
}

/** The two screens that carry sound: the welcome page and the projector. */
function onStage(pathname) {
  return pathname === "/" || pathname === "/projector";
}

/**
 * The room's music. It is mounted once for the whole app, so moving between the
 * admin, the host and the projector never restarts or silences it: the saved
 * play, pause, stop and mute in the event drive every screen.
 */
export default function MusicPlayer() {
  const [desktop, setDesktop] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    setDesktop(playsHere());
  }, []);

  if (!desktop || !onStage(pathname)) return null;
  // The projector's rehearsal and demo bar runs along the bottom, so the sound
  // pill sits above it instead of on top of its buttons.
  return <MusicEngine raised={pathname === "/projector"} />;
}

function MusicEngine({ raised = false }) {
  const [settings, setSettings] = useState(null);
  const [room, setRoom] = useState(null);
  const [state, setState] = useState(music.getState());
  const serverTime = useServerFn(getServerTime);
  const loadShow = useServerFn(getShowState);

  useEffect(() => music.subscribe(setState), []);

  // A mute chosen on this device outlives the page it was chosen on.
  useEffect(() => {
    music.restoreLocalMuted();
  }, []);

  // Leaving the stage goes quiet here; the saved room state brings it back.
  useEffect(() => () => music.pause(), []);

  // One clock for every screen, so the track position is never guessed.
  useEffect(() => {
    serverTime()
      .then((ms) => {
        if (Number.isFinite(ms)) music.setClockOffset(ms - Date.now());
      })
      .catch(() => {});
  }, [serverTime]);

  // Play, pause, stop and mute come from the shared show state, live.
  useEffect(() => {
    let alive = true;
    let unsubscribe = () => {};

    const apply = (s) => {
      if (!alive || !s) return;
      const next = {
        muted: !!s.musicMuted,
        paused: !!s.musicPaused,
        pausedAt: Number(s.musicPausedAt) || 0,
        shift: Number(s.musicShiftMs) || 0,
        stopped: !!s.musicStopped,
      };
      music.setMuted(next.muted);
      music.setRoomStopped(next.stopped);
      music.setRoomPause(next.paused, next.pausedAt, next.shift);
      setRoom(next);
    };

    loadShow()
      .then((result) => {
        if (!alive || !result?.state) return;
        if (Number.isFinite(result.serverNow)) {
          music.setClockOffset(result.serverNow - Date.now());
        }
        apply(result.state);
      })
      .catch(() => {});

    try {
      unsubscribe = base44.entities.ShowState.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.key !== "live") return;
        apply(event.data);
      });
    } catch {
      // the loaded state still applies the room's play, pause and mute
    }

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [loadShow]);

  useEffect(() => {
    let alive = true;
    const apply = (record) => {
      if (!alive || !record) return;
      setSettings(normalizeSettings(record));
    };

    base44.entities.EventSettings.filter({ config_key: "main" })
      .then((rows) => {
        const list = Array.isArray(rows) ? rows : rows?.items || [];
        apply(list[0]);
      })
      .catch(() => {});

    let unsubscribe = () => {};
    try {
      unsubscribe = base44.entities.EventSettings.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.config_key !== "main") return;
        apply(event.data);
      });
    } catch {
      // the loaded playlist still plays without live updates
    }

    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!settings) return;
    music.setVolume((Number(settings.bgm_volume) || 0) / 100);
    music.configure(music.musicTracks(settings), !!settings.playlist_shuffle);
  }, [settings]);

  // Playback is exactly what the saved room state says, so a pause or stop made
  // anywhere in the app is already in force the moment a screen opens.
  useEffect(() => {
    if (!settings || !room) return;
    if (!music.musicTracks(settings).length) return;
    if (room.stopped) music.stop();
    else music.play();
  }, [room, settings]);

  // The first tap or key press is what lets a browser start audio at all.
  useEffect(() => {
    if (!state.blocked) return undefined;
    const retry = () => music.play();
    window.addEventListener("pointerdown", retry);
    window.addEventListener("keydown", retry);
    return () => {
      window.removeEventListener("pointerdown", retry);
      window.removeEventListener("keydown", retry);
    };
  }, [state.blocked]);

  if (!state.total) return null;

  const silent = state.localMuted || state.muted || state.roomPaused || state.stopped;
  const label = state.blocked
    ? "Enable sound"
    : state.stopped
      ? "Music stopped"
      : state.roomPaused
        ? "Music paused"
        : state.localMuted
          ? "Unmute sound"
          : state.muted
            ? "Muted by host"
            : "Mute sound";

  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        if (state.blocked) {
          music.play();
          return;
        }
        music.setLocalMuted(!state.localMuted);
      }}
      className={`fixed ${
        raised ? "bottom-16" : "bottom-4"
      } right-4 z-[90] flex items-center gap-2 rounded-full border border-[#c9a45f]/70 bg-black/80 px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#f3dfae] shadow-[0_10px_40px_rgba(0,0,0,0.6)] backdrop-blur transition hover:bg-black/90`}
    >
      {silent ? <VolumeX size={15} /> : <Volume2 size={15} />}
      {label}
    </button>
  );
}