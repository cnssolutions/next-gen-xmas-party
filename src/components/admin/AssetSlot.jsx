import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Image } from "@/components/ui/image";
import { createAsset } from "@/lib/studio-fns";

function kindOf(type) {
  if (String(type).startsWith("video")) return "video";
  if (String(type).startsWith("audio")) return "audio";
  return "image";
}

function Preview({ asset }) {
  if (!asset) {
    return (
      <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-white/15">
        <span className="text-[10px] uppercase tracking-[0.16em] text-white/25">Nothing yet</span>
      </div>
    );
  }
  if (asset.kind === "video") {
    return (
      <video
        src={asset.url}
        muted
        loop
        autoPlay
        playsInline
        className="h-24 w-full rounded-lg bg-black/40 object-contain"
      />
    );
  }
  if (asset.kind === "audio") {
    return <audio controls src={asset.url} className="w-full" />;
  }
  return (
    <div className="flex h-24 items-center justify-center rounded-lg bg-white/[0.04]">
      <Image src={asset.url} alt="" fittingType="fit" className="h-full w-full object-contain" />
    </div>
  );
}

/** Upload, preview, replace, remove or reuse one studio asset. */
export default function AssetSlot({ label, kind = "image", value, assets, onChange, onCreated, hint, allowVideo = false }) {
  const createAssetFn = useServerFn(createAsset);
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const current = assets.find((asset) => asset.id === value) || null;
  const options = assets.filter((asset) =>
    allowVideo ? asset.kind !== "audio" : asset.kind === kind,
  );

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const uploaded = await base44.integrations.Core.UploadPublicFile({ file });
      const created = await createAssetFn({
        data: { name: file.name.slice(0, 100), kind: kindOf(file.type), url: uploaded.file_url },
      });
      onCreated?.(created.asset);
      onChange(created.asset.id);
      toast.success("Uploaded.");
    } catch {
      toast.error("That upload did not work. Try a different file.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/45">{label}</p>
          {hint ? <p className="mt-1 text-xs text-white/30">{hint}</p> : null}
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-white/60 transition hover:text-white disabled:opacity-40"
          >
            {busy ? "Uploading" : current ? "Replace" : "Upload"}
          </button>
          {current ? (
            <button
              type="button"
              onClick={() => onChange("")}
              className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-white/35 transition hover:text-red-300"
            >
              Remove
            </button>
          ) : null}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={
          allowVideo ? "image/*,video/*" : kind === "image" ? "image/*" : kind === "video" ? "video/*" : "audio/*"
        }
        className="hidden"
        onChange={(event) => upload(event.target.files?.[0])}
      />

      <Preview asset={current} />

      {options.length > 0 ? (
        <select
          value={value || ""}
          onChange={(event) => onChange(event.target.value)}
          className="mt-2 w-full rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#f7efdd] outline-none focus:border-[#c9a45f]/60"
        >
          <option value="" className="bg-[#0b1a14]">
            None
          </option>
          {options.map((asset) => (
            <option key={asset.id} value={asset.id} className="bg-[#0b1a14]">
              {asset.name || asset.url.slice(-24)}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}