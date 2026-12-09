import { useRef, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Image } from "@/components/ui/image";
import { SectionCard } from "@/components/admin/AdminFields";
import { DEFAULT_POSTER_URL, DEFAULT_VIDEO_URL } from "@/lib/eventSettings";

function MediaCard({ title, hint, kind, url, defaultValue, onChange }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const isDefault = !!url && url === defaultValue;
  const status = !url ? "None selected" : isDefault ? "Original artwork" : "Your upload";

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadPublicFile({ file });
      onChange(file_url);
      toast.success(`${title} updated`);
    } catch {
      toast.error("That file could not be uploaded. Try a smaller one.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-[#f7efdd]">{title}</p>
          <p className="mt-0.5 text-xs text-white/35">{hint}</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/12 px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-white/45">
          {status}
        </span>
      </div>

      <div className="mt-3 h-28 w-full overflow-hidden rounded-lg bg-black/40">
        {url ? (
          kind === "video" ? (
            <video
              key={url}
              src={url}
              muted
              loop
              autoPlay
              playsInline
              className="h-full w-full object-cover"
            />
          ) : (
            <Image key={url} src={url} alt="" fittingType="fill" className="h-full w-full object-cover" />
          )
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-white/25">
            Nothing selected
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="rounded-full bg-[#c9a45f] px-3.5 py-1.5 text-xs font-semibold text-[#12241b] transition hover:brightness-105 disabled:opacity-60"
        >
          {busy ? "Uploading…" : url ? "Replace" : "Upload"}
        </button>
        {url && !isDefault ? (
          <button
            type="button"
            onClick={() => onChange("")}
            className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs text-white/60 transition hover:text-white"
          >
            Remove
          </button>
        ) : null}
        {url !== defaultValue ? (
          <button
            type="button"
            onClick={() => onChange(defaultValue)}
            className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs text-white/60 transition hover:text-white"
          >
            Use original
          </button>
        ) : null}
        <input
          ref={inputRef}
          type="file"
          accept={kind === "video" ? "video/*" : "image/*"}
          onChange={handleFile}
          className="hidden"
        />
      </div>
    </div>
  );
}

export default function MediaSection({ draft, update }) {
  return (
    <SectionCard
      title="Fireplace media"
      description="Saved once and reused on the home page, the projector and the guest page."
    >
      <MediaCard
        title="Welcome video"
        hint="Muted, looping background loop."
        kind="video"
        url={draft.video_url}
        defaultValue={DEFAULT_VIDEO_URL}
        onChange={(v) => update({ video_url: v })}
      />
      <MediaCard
        title="Fallback image"
        hint="Poster while the video loads, and the still if playback fails."
        kind="image"
        url={draft.poster_url}
        defaultValue={DEFAULT_POSTER_URL}
        onChange={(v) => update({ poster_url: v })}
      />
      <p className="text-xs text-white/30">
        Files are stored publicly, so any guest with the link can open them. Keep the still image
        frame the same as the video for a seamless swap.
      </p>
    </SectionCard>
  );
}