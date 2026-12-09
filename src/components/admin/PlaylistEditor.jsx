import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Pause, Play, Square, Trash2, Upload } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { RangeField, ToggleRow } from "@/components/admin/AdminFields";
import { newId } from "@/lib/awards";
import { createMusicPlayer, musicTracks } from "@/lib/musicPlayer";

const small =
  "flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-white/60 transition hover:text-white disabled:opacity-30";
const icon =
  "flex h-6 w-6 items-center justify-center rounded-full border border-white/12 text-white/50 transition hover:text-white disabled:opacity-25";

/** The show playlist: upload, order, preview and play settings. */
export default function PlaylistEditor({ draft, update }) {
  const inputRef = useRef(null);
  const playerRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState({ status: "stopped", title: "" });

  const tracks = musicTracks(draft);
  const trackKey = tracks.map((track) => track.url).join("|");
  const playlist =
    Array.isArray(draft.playlist) && draft.playlist.length
      ? draft.playlist
      : draft.bgm_url
        ? [{ id: "legacy", title: "Show music", url: draft.bgm_url }]
        : [];

  useEffect(() => {
    const player = createMusicPlayer({ onState: setState });
    playerRef.current = player;
    return () => player.destroy();
  }, []);

  useEffect(() => {
    playerRef.current?.setTracks(tracks);
    // The list is only re-applied when the actual track URLs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);

  useEffect(() => {
    playerRef.current?.setVolume((Number(draft.bgm_volume) || 0) / 100);
  }, [draft.bgm_volume]);

  useEffect(() => {
    playerRef.current?.setLoop(draft.playlist_loop !== false);
    playerRef.current?.setShuffle(!!draft.playlist_shuffle);
  }, [draft.playlist_loop, draft.playlist_shuffle]);

  // Any edit writes the whole list, so a legacy single track becomes a track.
  const savePlaylist = (next) => update({ playlist: next, bgm_url: "" });

  const upload = async (files) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const added = [];
      for (const file of files) {
        const uploaded = await base44.integrations.Core.UploadPublicFile({ file });
        added.push({
          id: newId(),
          title: file.name.replace(/\.[^.]+$/, ""),
          url: uploaded.file_url,
        });
      }
      savePlaylist([...playlist, ...added]);
      toast.success(added.length > 1 ? `${added.length} tracks added.` : "Track added.");
    } catch {
      toast.error("That upload did not work. Try a different file.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const move = (from, to) => {
    if (to < 0 || to >= playlist.length) return;
    const next = [...playlist];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    savePlaylist(next);
  };

  const remove = (id) => savePlaylist(playlist.filter((track) => track.id !== id));

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/45">
            Background music playlist
          </p>
          <p className="mt-1 text-xs text-white/30">
            Plays through the whole show and carries on between awards.
          </p>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={small}
        >
          <Upload size={12} /> {busy ? "Uploading" : "Add tracks"}
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="audio/*"
        multiple
        className="hidden"
        onChange={(event) => upload([...(event.target.files || [])])}
      />

      {playlist.length ? (
        <ul className="space-y-1.5">
          {playlist.map((track, index) => (
            <li
              key={track.id}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-2.5 py-1.5"
            >
              <span className="w-4 text-[10px] text-white/30">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-[#f7efdd]">
                {track.title || `Track ${index + 1}`}
              </span>
              <button
                type="button"
                onClick={() => move(index, index - 1)}
                disabled={index === 0}
                className={icon}
                aria-label="Move up"
              >
                <ArrowUp size={12} />
              </button>
              <button
                type="button"
                onClick={() => move(index, index + 1)}
                disabled={index === playlist.length - 1}
                className={icon}
                aria-label="Move down"
              >
                <ArrowDown size={12} />
              </button>
              <button
                type="button"
                onClick={() => remove(track.id)}
                className={icon}
                aria-label="Remove"
              >
                <Trash2 size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex h-16 items-center justify-center rounded-lg border border-dashed border-white/15">
          <span className="text-[10px] uppercase tracking-[0.16em] text-white/25">No tracks yet</span>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => playerRef.current?.play()}
          disabled={!playlist.length}
          className={small}
        >
          <Play size={12} /> Play
        </button>
        <button
          type="button"
          onClick={() => playerRef.current?.pause()}
          disabled={!playlist.length}
          className={small}
        >
          <Pause size={12} /> Pause
        </button>
        <button
          type="button"
          onClick={() => playerRef.current?.stop()}
          disabled={!playlist.length}
          className={small}
        >
          <Square size={11} /> Stop
        </button>
        <span className="min-w-0 flex-1 truncate text-[11px] text-white/35">
          {state.status === "playing"
            ? state.title
            : state.status === "paused"
              ? `Paused · ${state.title}`
              : "Ready"}
        </span>
      </div>

      <RangeField
        label="Music volume"
        value={draft.bgm_volume}
        min={0}
        max={100}
        suffix="%"
        onChange={(value) => update({ bgm_volume: value })}
      />
      <ToggleRow
        label="Loop playlist"
        hint="Start again from the first track after the last one"
        checked={draft.playlist_loop !== false}
        onChange={(value) => update({ playlist_loop: value })}
      />
      <ToggleRow
        label="Shuffle"
        hint="Pick a random next track instead of the list order"
        checked={!!draft.playlist_shuffle}
        onChange={(value) => update({ playlist_shuffle: value })}
      />
    </div>
  );
}