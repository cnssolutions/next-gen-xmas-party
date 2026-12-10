import { newId } from "@/lib/awards";
import AwardBackgrounds from "@/components/admin/AwardBackgrounds";

const inputClass =
  "w-full rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-sm text-[#f7efdd] placeholder:text-white/25 outline-none focus:border-[#c9a45f]/60";

export default function AwardRow({
  award,
  index,
  total,
  assets,
  videos = [],
  expanded,
  onToggle,
  onPatch,
  onDelete,
  onMove,
}) {
  const setNominee = (id, name) =>
    onPatch({ nominees: award.nominees.map((n) => (n.id === id ? { ...n, name } : n)) });

  const addNominee = () =>
    onPatch({ nominees: [...award.nominees, { id: newId(), name: "" }] });

  const removeNominee = (id) =>
    onPatch({ nominees: award.nominees.filter((n) => n.id !== id) });

  const media = assets.filter((asset) => asset.kind === "image" || asset.kind === "video");

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.025]">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="w-6 shrink-0 text-center text-[11px] text-white/30">{index + 1}</span>
        <button type="button" onClick={onToggle} className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm text-[#f7efdd]">
            {award.question || "Untitled question"}
          </span>
          <span className="mt-0.5 block text-[11px] text-white/35">
            {award.nominees.length} choices
            {award.is_bonus ? " · bonus, plays last" : ""}
            {award.enabled ? "" : " · hidden"}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onMove(-1)}
            disabled={index === 0}
            className="rounded px-1.5 py-1 text-xs text-white/40 transition hover:text-white disabled:opacity-20"
            aria-label="Move up"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={() => onMove(1)}
            disabled={index === total - 1}
            className="rounded px-1.5 py-1 text-xs text-white/40 transition hover:text-white disabled:opacity-20"
            aria-label="Move down"
          >
            ↓
          </button>
          <button
            type="button"
            onClick={() => onPatch({ enabled: !award.enabled })}
            className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] transition ${
              award.enabled
                ? "border-[#c9a45f]/50 text-[#c9a45f]"
                : "border-white/15 text-white/35"
            }`}
          >
            {award.enabled ? "On" : "Off"}
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="space-y-3 border-t border-white/10 px-3 py-3">
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-white/40">
              Question
            </span>
            <textarea
              rows={2}
              value={award.question}
              onChange={(event) => onPatch({ question: event.target.value })}
              className={`${inputClass} resize-y`}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-white/40">
              Results title
            </span>
            <input
              value={award.results_title}
              placeholder="Short title on the results screen"
              onChange={(event) => onPatch({ results_title: event.target.value })}
              className={inputClass}
            />
          </label>

          <div>
            <span className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-white/40">
              Choices
            </span>
            <div className="space-y-1.5">
              {award.nominees.map((nominee) => (
                <div key={nominee.id} className="flex gap-1.5">
                  <input
                    value={nominee.name}
                    placeholder="Name"
                    onChange={(event) => setNominee(nominee.id, event.target.value)}
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() => removeNominee(nominee.id)}
                    className="shrink-0 rounded-lg border border-white/10 px-2 text-xs text-white/35 transition hover:text-red-300"
                    aria-label="Remove choice"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={addNominee}
              className="mt-2 rounded-full border border-white/15 px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-white/55 transition hover:text-white"
            >
              Add choice
            </button>
          </div>

          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-white/40">
              Reveal artwork for this award
            </span>
            <select
              value={award.reveal_asset_id || ""}
              onChange={(event) => onPatch({ reveal_asset_id: event.target.value })}
              className={inputClass}
            >
              <option value="" className="bg-[#0b1a14]">
                Use the default reveal
              </option>
              {media.map((asset) => (
                <option key={asset.id} value={asset.id} className="bg-[#0b1a14]">
                  {asset.name || asset.url.slice(-24)}
                </option>
              ))}
            </select>
          </label>

          <AwardBackgrounds award={award} videos={videos} onPatch={onPatch} />

          <div className="flex items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-white/55">
              <input
                type="checkbox"
                checked={award.is_bonus}
                onChange={(event) => onPatch({ is_bonus: event.target.checked })}
                className="h-3.5 w-3.5 accent-[#c9a45f]"
              />
              Bonus question, plays last
            </label>
            <button
              type="button"
              onClick={onDelete}
              className="rounded-full border border-white/10 px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-white/35 transition hover:text-red-300"
            >
              Delete
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}