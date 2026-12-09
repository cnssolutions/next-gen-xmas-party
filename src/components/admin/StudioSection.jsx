import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import CeremonyStage from "@/components/stage/CeremonyStage";
import AssetSlot from "@/components/admin/AssetSlot";
import { SectionCard } from "@/components/admin/AdminFields";
import { saveTemplate } from "@/lib/show-fns";
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_KEYS,
  TEMPLATE_LABELS,
  normalizeTemplate,
  templateMap,
} from "@/lib/awards";

function Num({ label, value, onChange, step = 1 }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-white/40">{label}</span>
      <input
        type="number"
        step={step}
        value={Math.round(Number(value) * 10) / 10}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1.5 text-xs text-[#f7efdd] outline-none focus:border-[#c9a45f]/60"
      />
    </label>
  );
}

function sampleScene(key, longName) {
  const names = longName
    ? ["Steffi & Rachel", "Asher Montgomery", "Georgie"]
    : ["Steffi", "Asher", "Georgie", "Rachel"];
  const votes = [8, 6, 4, 2];
  const nominees = names.map((name, index) => ({ id: `sample-${index}`, name }));
  const total = votes.slice(0, names.length).reduce((sum, value) => sum + value, 0);
  return {
    question: "Most likely to show up with a coffee in their hand?",
    nominees,
    winnerName: names[0],
    result: {
      results_title: "Coffee in hand",
      total_votes: total,
      tie: false,
      nominees: names.map((name, index) => ({
        id: `sample-${index}`,
        name,
        votes: votes[index],
        percent: Math.round((votes[index] / total) * 100),
      })),
    },
  };
}

export default function StudioSection({ settings, templates, assets, onAssets, onTemplates }) {
  const saveTemplateFn = useServerFn(saveTemplate);
  const [draft, setDraft] = useState(() => templateMap(templates));
  const [activeKey, setActiveKey] = useState("question");
  const [selected, setSelected] = useState("text");
  const [longName, setLongName] = useState(false);
  const [saving, setSaving] = useState(false);

  const template = draft[activeKey];
  const scene = useMemo(() => sampleScene(activeKey, longName), [activeKey, longName]);

  const patch = (changes) => {
    setDraft((current) => ({
      ...current,
      [activeKey]: normalizeTemplate({ ...current[activeKey], ...changes }, activeKey),
    }));
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveTemplateFn({ data: { template } });
      toast.success("Template saved. Every award that uses it is updated.");
      onTemplates?.();
    } catch {
      toast.error("Could not save this template.");
    } finally {
      setSaving(false);
    }
  };

  const addAsset = (asset) => onAssets?.((current) => [...current, asset]);

  return (
    <SectionCard
      title="Overlay and media studio"
      description="One 16:9 stage shared with the projector. Drag the artwork or the live text, or type exact positions."
    >
      <div className="flex flex-wrap gap-1.5">
        {TEMPLATE_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setActiveKey(key);
              setSelected("text");
            }}
            className={`rounded-full px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] transition ${
              activeKey === key
                ? "bg-[#c9a45f] text-[#12241b]"
                : "border border-white/12 text-white/45 hover:text-white"
            }`}
          >
            {TEMPLATE_LABELS[key]}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-[0.14em] text-white/30">
          {selected === "art" ? "Artwork selected" : selected === "stockings" ? "Stockings selected" : "Live text selected"}
        </p>
        <button
          type="button"
          onClick={() => setLongName((value) => !value)}
          className="rounded-full border border-white/15 px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-white/50 transition hover:text-white"
        >
          {longName ? "Long duo preview" : "Sample name"}
        </button>
      </div>

      <div className="overflow-hidden rounded-xl ring-1 ring-white/10">
        <div className="relative w-full" style={{ aspectRatio: "16 / 9" }}>
          <CeremonyStage
            settings={settings}
            template={template}
            phase={activeKey}
            question={scene.question}
            nominees={scene.nominees}
            winnerName={scene.winnerName}
            result={scene.result}
            assets={assets}
            showTree={false}
            edit={{ selected, onSelect: setSelected, onPatch: patch }}
          />
        </div>
      </div>

      {activeKey === "results" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <AssetSlot
            label="Empty stocking"
            kind="image"
            value={template.stocking_empty_id}
            assets={assets}
            onChange={(id) => patch({ stocking_empty_id: id })}
            onCreated={addAsset}
            hint="Transparent PNG"
          />
          <AssetSlot
            label="Full stocking"
            kind="image"
            value={template.stocking_full_id}
            assets={assets}
            onChange={(id) => patch({ stocking_full_id: id })}
            onCreated={addAsset}
            hint="Clipped from the bottom by vote share"
          />
        </div>
      ) : null}

      <AssetSlot
        label={activeKey === "results" ? "Decorative overlay" : "Artwork / overlay"}
        kind="image"
        allowVideo
        value={template.art_asset_id}
        assets={assets}
        onChange={(id) => patch({ art_asset_id: id })}
        onCreated={addAsset}
        hint="Transparent PNG or a one-shot MP4"
      />

      <div>
        <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-white/40">Artwork</p>
        <div className="grid grid-cols-3 gap-2">
          <Num label="X %" value={template.art_x} onChange={(v) => patch({ art_x: v })} />
          <Num label="Y %" value={template.art_y} onChange={(v) => patch({ art_y: v })} />
          <Num label="Width %" value={template.art_w} onChange={(v) => patch({ art_w: v })} />
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-white/40">Live text</p>
        <div className="grid grid-cols-3 gap-2">
          <Num label="X %" value={template.text_x} onChange={(v) => patch({ text_x: v })} />
          <Num label="Y %" value={template.text_y} onChange={(v) => patch({ text_y: v })} />
          <Num label="Width %" value={template.text_w} onChange={(v) => patch({ text_w: v })} />
          <Num label="Text size" value={template.text_size} onChange={(v) => patch({ text_size: v })} />
          <Num label="Sub size" value={template.sub_size} onChange={(v) => patch({ sub_size: v })} />
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-white/40">
              Colour
            </span>
            <input
              type="color"
              value={template.text_color}
              onChange={(event) => patch({ text_color: event.target.value })}
              className="h-[30px] w-full cursor-pointer rounded-lg border border-white/12 bg-transparent p-0.5"
            />
          </label>
        </div>
      </div>

      {activeKey === "results" ? (
        <div>
          <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-white/40">Stockings</p>
          <div className="grid grid-cols-4 gap-2">
            <Num label="X %" value={template.stocking_x} onChange={(v) => patch({ stocking_x: v })} />
            <Num label="Y %" value={template.stocking_y} onChange={(v) => patch({ stocking_y: v })} />
            <Num label="Width %" value={template.stocking_w} onChange={(v) => patch({ stocking_w: v })} />
            <Num label="Height" value={template.stocking_h} onChange={(v) => patch({ stocking_h: v })} />
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-[0.14em] text-white/35">Align</span>
        {["left", "center", "right"].map((align) => (
          <button
            key={align}
            type="button"
            onClick={() => patch({ text_align: align })}
            className={`rounded-full px-3 py-1 text-[10px] uppercase tracking-[0.12em] transition ${
              template.text_align === align
                ? "bg-[#c9a45f] text-[#12241b]"
                : "border border-white/12 text-white/45 hover:text-white"
            }`}
          >
            {align}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setDraft((current) => ({ ...current, [activeKey]: { ...DEFAULT_TEMPLATES[activeKey] } }))}
          className="ml-auto rounded-full border border-white/15 px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-white/45 transition hover:text-white"
        >
          Reset to default
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded-full bg-[#c9a45f] px-4 py-1.5 text-[11px] font-semibold text-[#12241b] transition hover:brightness-105 disabled:opacity-40"
        >
          {saving ? "Saving…" : `Save ${TEMPLATE_LABELS[activeKey].toLowerCase()}`}
        </button>
      </div>
    </SectionCard>
  );
}