import { useEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import { createMusicPlayer, musicTracks } from "@/lib/musicPlayer";

/**
 * The projector's only music player. It is created once per projector page and
 * from then on only changes play state or volume, so changing awards, slides,
 * phases or playback mode never restarts the current track.
 */
export default function ShowMusic({ settings, showActive, paused, muted }) {
  const tracks = musicTracks(settings);
  const trackKey = tracks.map((track) => track.url).join("|");
  const volume = muted ? 0 : (Number(settings?.bgm_volume) || 0) / 100;

  const playerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    const player = createMusicPlayer();
    playerRef.current = player;
    setReady(true);
    return () => {
      player.destroy();
      playerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (ready) playerRef.current?.setTracks(tracks);
    // The track list is only re-applied when the actual URLs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, trackKey]);

  useEffect(() => {
    if (ready) playerRef.current?.setVolume(volume);
  }, [ready, volume]);

  useEffect(() => {
    if (!ready) return;
    playerRef.current?.setLoop(settings?.playlist_loop !== false);
    playerRef.current?.setShuffle(!!settings?.playlist_shuffle);
  }, [ready, settings?.playlist_loop, settings?.playlist_shuffle]);

  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player || !unlocked) return;
    if (!showActive) player.stop();
    else if (paused) player.pause();
    else player.play();
  }, [ready, unlocked, showActive, paused]);

  if (!tracks.length || unlocked) return null;

  return (
    <button
      type="button"
      onClick={() => {
        playerRef.current?.setTracks(tracks);
        playerRef.current?.unlock();
        setUnlocked(true);
      }}
      className="absolute left-1/2 top-4 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#c9a45f]/60 bg-black/70 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#f7efdd] shadow-[0_10px_40px_rgba(0,0,0,0.6)] backdrop-blur transition hover:border-[#c9a45f] hover:bg-black/85"
    >
      <Volume2 size={15} /> Enable show audio
    </button>
  );
}