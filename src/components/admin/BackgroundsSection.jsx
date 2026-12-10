import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { SectionCard } from "@/components/admin/AdminFields";
import VideoCard from "@/components/admin/VideoCard";
import { unplayableReason } from "@/lib/backgrounds";
import { saveBackgroundVideo } from "@/lib/background-fns";

const INPUT =
  "w-full rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-sm text-[#f7efdd] outline-none focus:border-[#c9a45f]/60";

/**
 * The projector's background clip library, plus the default that fills any
 * moment without its own assignment. Guest phones and the host copy never load
 * these; only the projector screen does.
 */
export default function BackgroundsSection({ videos, onVideos, draft, update }) {
  const saveFn = useServerFn(saveBackgroundVideo);
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file) => {
    const reason = unplayableReason(file);
    if (reason) {
      toast.error(reason);
      return;
    }
    setBusy(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadPublicFile({ file });
      const result = await saveFn({
        data: { name: file.name.replace(/\.[^.]+$/, "").slice(0, 120), url: file_url },
      });
      onVideos?.((current) => [...current, result.video]);
      toast.success("Clip added. Assign it to a moment in Awards.");
    } catch {
      toast.error("That file could not be uploaded. Try a smaller clip.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const saved = (video) =>
    onVideos?.((current) => current.map((item) => (item.id === video.id ? video : item)));
  const removed = (id) => onVideos?.((current) => current.filter((item) => item.id !== id));

  return (
    <div className="space-y-5">
      <SectionCard
        title="Background videos"
        description="Short clips that play behind the ceremony on the projector only, muted, so they never touch the music or the sound effects."
      >
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="w-full rounded-xl border border-dashed border-white/20 px-3 py-2 text-[11px] uppercase tracking-[0.16em] text-white/45 transition hover:border-[#c9a45f]/50 hover:text-[#c9a45f] disabled:opacity-40"
        >
          {busy ? "Uploading…" : "Upload a clip"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(event) => upload(event.target.files?.[0])}
        />

        {videos.length ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {videos.map((video) => (
              <VideoCard key={video.id} video={video} onSaved={saved} onRemoved={removed} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-white/35">
            Nothing yet. Add a clip such as Santa placing a present, the Grinch stealing it, or Santa
            eating cookies.
          </p>
        )}

        <p className="text-xs text-white/30">
          MP4 (H.264) plays everywhere. Files are stored publicly, so anyone with the link can open
          them. Rename a clip by typing and clicking away.
        </p>
      </SectionCard>

      <SectionCard
        title="Default background"
        description="Fills every moment a question does not have its own clip for. Leave it on the fireplace to keep tonight's welcome video running underneath."
      >
        <select
          value={draft.default_bg_video_id || ""}
          onChange={(event) => update({ default_bg_video_id: event.target.value })}
          className={INPUT}
        >
          <option value="" className="bg-[#0b1a14]">
            None — keep the fireplace video
          </option>
          {videos.map((video) => (
            <option key={video.id} value={video.id} className="bg-[#0b1a14]">
              {video.name || "Untitled clip"}
            </option>
          ))}
        </select>
        <p className="text-xs text-white/30">
          Saved with “Save changes” in the header, like the other settings. Per-question clips are set
          on each award in the Awards tab.
        </p>
      </SectionCard>
    </div>
  );
}