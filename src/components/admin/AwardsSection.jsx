import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { parseAwardList, newId } from "@/lib/awards";
import { normalizeAssignments } from "@/lib/backgrounds";
import { getLineup, saveAwards } from "@/lib/studio-fns";
import { SectionCard } from "@/components/admin/AdminFields";
import AwardRow from "@/components/admin/AwardRow";

const EXAMPLE = `Most likely to show up with a coffee in their hand?
1. Alex
2. Jordan
- Sam
- Riley

Most likely to pray the longest prayer?
Alex & Jordan
Sam`;

function clean(record) {
  return {
    uid: record.uid || newId(),
    question: record.question || "",
    results_title: record.results_title || "",
    enabled: record.enabled !== false,
    is_bonus: !!record.is_bonus,
    reveal_asset_id: record.reveal_asset_id || "",
    nominees: (record.nominees || []).map((nominee) => ({
      id: nominee.id || newId(),
      name: nominee.name || "",
    })),
    bg_videos: normalizeAssignments(record.bg_videos),
  };
}

export default function AwardsSection({ assets, videos = [], onSaved }) {
  const getLineupFn = useServerFn(getLineup);
  const saveAwardsFn = useServerFn(saveAwards);

  const [awards, setAwards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [expanded, setExpanded] = useState("");
  const [paste, setPaste] = useState("");
  const [parsed, setParsed] = useState(null);

  useEffect(() => {
    let alive = true;
    getLineupFn()
      .then((result) => {
        if (!alive) return;
        setAwards((result.awards || []).map(clean));
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setLoading(false);
        toast.error("Could not load the award lineup.");
      });
    return () => {
      alive = false;
    };
  }, [getLineupFn]);

  const patch = (uid, changes) => {
    setDirty(true);
    setAwards((current) =>
      current.map((award) => (award.uid === uid ? { ...award, ...changes } : award)),
    );
  };

  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= awards.length) return;
    setDirty(true);
    setAwards((current) => {
      const next = current.slice();
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const remove = (uid) => {
    setDirty(true);
    setAwards((current) => current.filter((award) => award.uid !== uid));
  };

  const applyImport = (mode) => {
    if (!parsed?.awards?.length) return;
    const incoming = parsed.awards.map((award) => clean(award));
    setAwards((current) => (mode === "replace" ? incoming : [...current, ...incoming]));
    setDirty(true);
    setParsed(null);
    setPaste("");
    toast.success(`${incoming.length} awards added. Review, then save the lineup.`);
  };

  const save = async () => {
    setSaving(true);
    try {
      const result = await saveAwardsFn({ data: { awards: awards.map(clean) } });
      setAwards((result.awards || []).map(clean));
      setDirty(false);
      toast.success("Lineup saved. The projector and the ballot use it now.");
      onSaved?.();
    } catch {
      toast.error("Could not save the lineup.");
    } finally {
      setSaving(false);
    }
  };

  const summary = useMemo(() => {
    const enabled = awards.filter((award) => award.enabled);
    return `${enabled.length} live of ${awards.length}`;
  }, [awards]);

  return (
    <div className="space-y-5">
      <SectionCard
        title="Paste a whole lineup"
        description="One blank line between awards. The first line is the question, every line under it is a choice."
      >
        <textarea
          rows={8}
          value={paste}
          placeholder={EXAMPLE}
          onChange={(event) => {
            setPaste(event.target.value);
            setParsed(null);
          }}
          className="w-full resize-y rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-sm text-[#f7efdd] placeholder:text-white/25 outline-none focus:border-[#c9a45f]/60"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setParsed(parseAwardList(paste))}
            className="rounded-full bg-[#c9a45f] px-4 py-1.5 text-[11px] font-semibold text-[#12241b] transition hover:brightness-105"
          >
            Preview import
          </button>
          <button
            type="button"
            onClick={() => setPaste(EXAMPLE)}
            className="rounded-full border border-white/15 px-4 py-1.5 text-[11px] text-white/55 transition hover:text-white"
          >
            Use the example
          </button>
        </div>

        {parsed ? (
          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.16em] text-white/40">
              {parsed.awards.length} awards ·{" "}
              {parsed.awards.reduce((sum, award) => sum + award.nominees.length, 0)} choices
            </p>

            {parsed.issues.length ? (
              <ul className="mt-2 space-y-1">
                {parsed.issues.map((issue, index) => (
                  <li key={index} className="text-xs text-amber-300/85">
                    {issue.message}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-emerald-300/70">Every block looks complete.</p>
            )}

            <div className="mt-3 space-y-1.5">
              {parsed.awards.map((award, index) => (
                <div key={award.uid} className="text-xs text-white/60">
                  <span className="text-white/30">{index + 1}.</span> {award.question}{" "}
                  <span className="text-white/35">({award.nominees.length})</span>
                  <span className="block pl-4 text-white/30">
                    {award.nominees.map((nominee) => nominee.name).join(", ")}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => applyImport("append")}
                disabled={!parsed.awards.length}
                className="rounded-full bg-[#c9a45f] px-4 py-1.5 text-[11px] font-semibold text-[#12241b] transition hover:brightness-105 disabled:opacity-40"
              >
                Add to the lineup
              </button>
              <button
                type="button"
                onClick={() => applyImport("replace")}
                disabled={!parsed.awards.length}
                className="rounded-full border border-white/15 px-4 py-1.5 text-[11px] text-white/55 transition hover:text-white disabled:opacity-40"
              >
                Replace the lineup
              </button>
            </div>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        title="Your lineup"
        description={`${summary}. Drag order with the arrows, open one to edit its choices.`}
      >
        <button
          type="button"
          onClick={() => {
            const award = clean({ question: "", nominees: [] });
            setAwards((current) => [...current, award]);
            setExpanded(award.uid);
            setDirty(true);
          }}
          className="w-full rounded-xl border border-dashed border-white/20 px-3 py-2 text-[11px] uppercase tracking-[0.16em] text-white/45 transition hover:border-[#c9a45f]/50 hover:text-[#c9a45f]"
        >
          Add one award manually
        </button>

        {loading ? (
          <p className="text-sm text-white/35">Loading the lineup…</p>
        ) : awards.length === 0 ? (
          <p className="text-sm text-white/35">
            Nothing yet. Paste a list above, or try the sample rehearsal without saving anything.
          </p>
        ) : (
          <div className="space-y-2">
            {awards.map((award, index) => (
              <AwardRow
                key={award.uid}
                award={award}
                index={index}
                total={awards.length}
                assets={assets}
                videos={videos}
                expanded={expanded === award.uid}
                onToggle={() => setExpanded(expanded === award.uid ? "" : award.uid)}
                onPatch={(changes) => patch(award.uid, changes)}
                onDelete={() => remove(award.uid)}
                onMove={(delta) => move(index, delta)}
              />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={save}
            disabled={!dirty || saving}
            className="rounded-full bg-[#c9a45f] px-5 py-2 text-xs font-semibold text-[#12241b] transition hover:brightness-105 disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save lineup"}
          </button>
          <span className={`text-[11px] ${dirty ? "text-amber-300/80" : "text-white/30"}`}>
            {dirty ? "Unsaved lineup changes" : "Lineup saved"}
          </span>
        </div>
      </SectionCard>
    </div>
  );
}