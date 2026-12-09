import { useRef, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Image } from "@/components/ui/image";
import { RangeField, SectionCard, SelectField, ToggleRow } from "@/components/admin/AdminFields";
import HostBar from "@/components/admin/HostBar";

function NumField({ label, value, onChange, suffix = "s" }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-white/40">
        {label} {suffix ? `(${suffix})` : ""}
      </span>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-sm text-[#f7efdd] outline-none focus:border-[#c9a45f]/60"
      />
    </label>
  );
}

function UrlSlot({ label, kind, value, assets, onChange, hint }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const options = assets.filter((asset) => asset.kind === kind);

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const uploaded = await base44.integrations.Core.UploadPublicFile({ file });
      onChange(uploaded.file_url);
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
            {busy ? "Uploading" : value ? "Replace" : "Upload"}
          </button>
          {value ? (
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
        accept={kind === "audio" ? "audio/*" : "image/*"}
        className="hidden"
        onChange={(event) => upload(event.target.files?.[0])}
      />

      {value ? (
        kind === "audio" ? (
          <audio controls src={value} className="w-full" />
        ) : (
          <div className="flex h-20 items-center justify-center rounded-lg bg-white/[0.04]">
            <Image src={value} alt="" fittingType="fit" className="h-full w-full object-contain" />
          </div>
        )
      ) : (
        <div className="flex h-16 items-center justify-center rounded-lg border border-dashed border-white/15">
          <span className="text-[10px] uppercase tracking-[0.16em] text-white/25">Nothing yet</span>
        </div>
      )}

      {options.length ? (
        <select
          value={value || ""}
          onChange={(event) => onChange(event.target.value)}
          className="mt-2 w-full rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#f7efdd] outline-none focus:border-[#c9a45f]/60"
        >
          <option value="" className="bg-[#0b1a14]">
            None
          </option>
          {options.map((asset) => (
            <option key={asset.id} value={asset.url} className="bg-[#0b1a14]">
              {asset.name || asset.url.slice(-24)}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

export default function ShowSection({ draft, update, assets, summary, onChanged, dirty }) {
  const [testing, setTesting] = useState(false);

  const testAudio = () => {
    if (!draft.bgm_url) {
      toast.error("Add background music first.");
      return;
    }
    const audio = new Audio(draft.bgm_url);
    audio.volume = draft.bgm_volume / 100;
    setTesting(true);
    audio.play().catch(() => toast.error("This browser blocked the audio preview."));
    setTimeout(() => {
      audio.pause();
      setTesting(false);
    }, 4000);
  };

  const revealOptions = [
    { value: "", label: "No default reveal artwork" },
    ...assets
      .filter((asset) => asset.kind === "image" || asset.kind === "video")
      .map((asset) => ({ value: asset.id, label: asset.name || asset.url.slice(-24) })),
  ];

  return (
    <div className="space-y-5">
      {dirty ? (
        <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-2.5 text-xs text-amber-200/90">
          You have unsaved settings. Save them before starting a rehearsal so the projector uses them.
        </p>
      ) : null}
      <HostBar summary={summary} onChanged={onChanged} />

      <SectionCard
        title="How the show runs"
        description="Manual slideshow waits for your press. Timer runs the whole ceremony by itself."
      >
        <SelectField
          label="Playback mode"
          value={draft.mode}
          onChange={(value) => update({ mode: value })}
          options={[
            { value: "timer", label: "Timer, runs automatically" },
            { value: "manual", label: "Manual slideshow, one press at a time" },
          ]}
        />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <NumField label="Nominees" value={draft.t_nominees} onChange={(v) => update({ t_nominees: v })} />
          <NumField label="Suspense" value={draft.t_suspense} onChange={(v) => update({ t_suspense: v })} />
          <NumField label="Reveal" value={draft.t_reveal} onChange={(v) => update({ t_reveal: v })} />
          <NumField label="Applause" value={draft.t_applause} onChange={(v) => update({ t_applause: v })} />
          <NumField label="Results" value={draft.t_results} onChange={(v) => update({ t_results: v })} />
          <NumField
            label="Name appears"
            value={draft.t_winner_delay}
            onChange={(v) => update({ t_winner_delay: v })}
          />
        </div>
        <p className="text-xs text-white/30">
          The winner’s name fades in this many seconds after each reveal starts, over your reveal video.
        </p>
        <p className="text-xs text-white/30">
          Poll results always run the 8 second stocking fill plus a 5 second hold, so the projector uses at
          least 13 seconds here.
        </p>
        <SelectField
          label="Default reveal artwork"
          value={draft.default_reveal_asset_id}
          onChange={(value) => update({ default_reveal_asset_id: value })}
          options={revealOptions}
        />
      </SectionCard>

      <SectionCard title="Sound" description="Plays on the projector only.">
        <UrlSlot
          label="Background music"
          kind="audio"
          value={draft.bgm_url}
          assets={assets}
          onChange={(url) => update({ bgm_url: url })}
          hint="Loops under the whole ceremony"
        />
        <RangeField
          label="Music volume"
          value={draft.bgm_volume}
          min={0}
          max={100}
          suffix="%"
          onChange={(value) => update({ bgm_volume: value })}
        />
        <UrlSlot
          label="Winner sound"
          kind="audio"
          value={draft.winner_sound_url}
          assets={assets}
          onChange={(url) => update({ winner_sound_url: url })}
          hint="One cue per reveal"
        />
        <RangeField
          label="Winner sound volume"
          value={draft.winner_volume}
          min={0}
          max={100}
          suffix="%"
          onChange={(value) => update({ winner_volume: value })}
        />
        <button
          type="button"
          onClick={testAudio}
          disabled={testing}
          className="rounded-full border border-white/15 px-4 py-1.5 text-[11px] text-white/60 transition hover:text-white disabled:opacity-40"
        >
          {testing ? "Playing…" : "Test the music here"}
        </button>
      </SectionCard>

      <SectionCard
        title="Tree overlay"
        description="A transparent tree with 23 lights. Each results screen lights one more; the bonus question lights the star."
      >
        <ToggleRow
          label="Show the tree layer"
          hint="Turn off when the background already has a tree"
          checked={draft.tree_enabled}
          onChange={(value) => update({ tree_enabled: value })}
        />
        <UrlSlot
          label="Transparent tree"
          kind="image"
          value={draft.tree_url}
          assets={assets}
          onChange={(url) => update({ tree_url: url })}
          hint="PNG with transparency, sits on the right"
        />
      </SectionCard>
    </div>
  );
}