import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Volume2, VolumeX } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { normalizeSettings } from "@/lib/eventSettings";
import { getServerTime } from "@/lib/server-fns";
import { getShowState } from "@/lib/show-fns";
import * as music from "@/lib/musicSync";

/**
 * The app's only music player. It lives above every page, so the welcome page,
 * the join screen, the projector and the admin all hear the same synced loop.
 * The sound button sits above every overlay, so anyone can mute or unmute at
 * any moment, including mid-show on a phone.
 */
export default function GlobalMusic() {
  const [settings, setSettings] = useState(null);
  const [state, setState] = useState(music.getState());
  const serverTime = useServerFn(getServerTime);
  const loadShow = useServerFn(getShowState);

  useEffect(() => music.subscribe(setState), []);

  // One clock for every device, so no screen can drift from the others.
  useEffect(() => {
    serverTime()
      .then((ms) => {
        if (Number.isFinite(ms)) music.setClockOffset(ms - Date.now());
      })
      .catch(() => {});
  }, [serverTime]);

  // The host's mute button silences every screen without stopping the track.
  // A live subscription carries it, so nothing polls for it.
  useEffect(() => {
    let alive = true;
    let unsubscribe = () => {};

    loadShow()
      .then((result) => {
        if (!alive || !result) return;
        if (Number.isFinite(result.serverNow)) {
          music.setClockOffset(result.serverNow - Date.now());
        }
        music.setMuted(!!result.state?.musicMuted);
        music.setRoomPause(
          !!result.state?.musicPaused,
          Number(result.state?.musicPausedAt) || 0,
          Number(result.state?.musicShiftMs) || 0,
        );
      })
      .catch(() => {});

    try {
      unsubscribe = base44.entities.ShowState.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.key !== "live") return;
        music.setMuted(!!event.data.music_muted);
        music.setRoomPause(
          !!event.data.music_paused,
          Number(event.data.music_paused_at) || 0,
          Number(event.data.music_shift_ms) || 0,
        );
      });
    } catch {
      // the initial read still applies the host's mute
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
      // live updates are a bonus; the loaded playlist still plays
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
    music.configure(list, !!settings.playlist_shuffle).then(() => {
      if (list.length) music.play();
    });
  }, [settings]);

  // The first tap or key press anywhere is what lets a browser start audio.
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

  // Returning to a hidden tab can leave the clock ahead of the audio.
  useEffect(() => {
    const resync = () => {
      if (document.visibilityState !== "visible") return;
      if (music.getState().playing) music.play();
    };
    document.addEventListener("visibilitychange", resync);
    return () => document.removeEventListener("visibilitychange", resync);
  }, []);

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