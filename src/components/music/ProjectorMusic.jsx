import { useEffect, useState } from "react";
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

/**
 * The projector's music. It is mounted on the projector page alone, so no other
 * screen loads an audio player, and it is removed when the projector closes.
 */
export default function ProjectorMusic() {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    setAllowed(playsHere());
  }, []);

  if (!allowed) return null;
  return <MusicEngine />;
}

function MusicEngine() {
  const [settings, setSettings] = useState(null);
  const [state, setState] = useState(music.getState());
  const [roomReady, setRoomReady] = useState(false);
  const serverTime = useServerFn(getServerTime);
  const loadShow = useServerFn(getShowState);

  useEffect(() => music.subscribe(setState), []);

  // Closing or leaving the projector stops its music for good.
  useEffect(() => () => music.release(), []);

  // One clock for the projector, so the track position is never guessed.
  useEffect(() => {
    serverTime()
      .then((ms) => {
        if (Number.isFinite(ms)) music.setClockOffset(ms - Date.now());
      })
      .catch(() => {});
  }, [serverTime]);

  // The host's mute and pause come from the shared show state, live.
  useEffect(() => {
    let alive = true;
    let unsubscribe = () => {};

    const apply = (muted, paused, pausedAt, shift) => {
      music.setMuted(!!muted);
      music.setRoomPause(!!paused, Number(pausedAt) || 0, Number(shift) || 0);
    };

    loadShow()
      .then((result) => {
        if (!alive || !result?.state) return;
        if (Number.isFinite(result.serverNow)) {
          music.setClockOffset(result.serverNow - Date.now());
        }
        apply(
          result.state.musicMuted,
          result.state.musicPaused,
          result.state.musicPausedAt,
          result.state.musicShiftMs,
        );
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setRoomReady(true);
      });

    loadShow()
      .then((result) => {
        if (!alive || !result) return;
        if (Number.isFinite(result.serverNow)) {
          music.setClockOffset(result.serverNow - Date.now());
        }
        if (result.state) apply(result.state);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setRoomReady(true);
      });

    try {
      unsubscribe = base44.entities.ShowState.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.key !== "live") return;
        apply(
          event.data.music_muted,
          event.data.music_paused,
          event.data.music_paused_at,
          event.data.music_shift_ms,
        );
      });
    } catch {
      // the initial read still applies the host's mute and pause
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
    const list = music.musicTracks(settings);
    music.setVolume((Number(settings.bgm_volume) || 0) / 100);
    music.configure(list, !!settings.playlist_shuffle);
  }, [settings]);

  // Playback starts only once the room's mute and pause are known, so a paused
  // or muted room never gets a burst of sound on load.
  useEffect(() => {
    if (!roomReady || !settings) return;
    if (music.musicTracks(settings).length) music.play();
  }, [roomReady, settings]);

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

  const silent = state.localMuted || state.muted || state.roomPaused;
  const label = state.blocked
    ? "Enable sound"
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
      className="fixed bottom-4 right-4 z-[90] flex items-center gap-2 rounded-full border border-[#c9a45f]/70 bg-black/80 px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#f3dfae] shadow-[0_10px_40px_rgba(0,0,0,0.6)] backdrop-blur transition hover:bg-black/90"
    >
      {silent ? <VolumeX size={15} /> : <Volume2 size={15} />}
      {label}
    </button>
  );
}