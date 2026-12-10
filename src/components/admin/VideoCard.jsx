import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { unplayableReason } from "@/lib/backgrounds";
import { deleteBackgroundVideo, saveBackgroundVideo } from "@/lib/background-fns";

const BTN =
  "rounded-full border border-white/15 px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-white/55 transition hover:text-white disabled:opacity-40";
const INPUT =
  "w-full rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#f7efdd] placeholder:text-white/25 outline-none focus:border-[#c9a45f]/60";

/** One clip in the library: preview it, rename it, replace it or remove it. */
export default function VideoCard({ video, onSaved, onRemoved }) {
  const saveFn = useServerFn(saveBackgroundVideo);
  const removeFn = useServerFn(deleteBackgroundVideo);
  const inputRef = useRef(null);
  const [name, setName] = useState(video.name || "");
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);

  const rename = async () => {
    const next = name.trim().slice(0, 120);
    if (next === (video.name || "")) return;
    try {
      const result = await saveFn({ data: { id: video.id, name: next, url: video.url } });
      onSaved?.(result.video);
    } catch {
      toast.error("Could not rename that clip.");
    }
  };

  const replace = async (file) => {
    const reason = unplayableReason(file);
    if (reason) {
      toast.error(reason);
      return;
    }
    setBusy(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadPublicFile({ file });
      const result = await saveFn({
        data: { id: video.id, name: name.trim() || file.name.slice(0, 100), url: file_url },
      });
      setBroken(false);
      onSaved?.(result.video);
      toast.success("Clip replaced. The projector uses it from now on.");
    } catch {
      toast.error("That file could not be uploaded. Try a smaller clip.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async () => {
    if (
      !window.confirm(
        `Remove “${video.name || "this clip"}”? Any question using it falls back to the default background.`,
      )
    )
      return;
    setBusy(true);
    try {
      await removeFn({ data: { id: video.id } });
      onRemoved?.(video.id);
      toast.success("Clip removed.");
    } catch {
      toast.error("Could not remove that clip.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <div className="h-28 w-full overflow-hidden rounded-lg bg-black/50">
        <video
          key={video.url}
          src={video.url}
          muted
          loop
          autoPlay
          playsInline
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
      </div>

      {broken ? (
        <p className="mt-1.5 text-[11px] text-amber-300/85">
          This clip will not play in a browser. Replace it with an MP4 (H.264).
        </p>
      ) : null}

      <input
        value={name}
        placeholder="Name this clip"
        onChange={(event) => setName(event.target.value)}
        onBlur={rename}
        className={`${INPUT} mt-2`}
      />

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className={BTN}>
          {busy ? "Working…" : "Replace"}
        </button>
        <button type="button" onClick={remove} disabled={busy} className={`${BTN} hover:text-red-300`}>
          Remove
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(event) => replace(event.target.files?.[0])}
        />
      </div>
    </div>
  );
}