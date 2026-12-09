import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { submitBallot } from "@/lib/show-fns";
import { fontStack } from "@/lib/eventSettings";

const PICK_STORE = "ngx-picks";

export default function BallotFlow({ awards, browserKey, settings, onSubmitted }) {
  const submit = useServerFn(submitBallot);
  const [step, setStep] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [picks, setPicks] = useState({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PICK_STORE);
      if (raw) setPicks(JSON.parse(raw));
    } catch {
      // start fresh
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(PICK_STORE, JSON.stringify(picks));
    } catch {
      // storage can be blocked
    }
  }, [picks]);

  const award = awards[step];
  const answered = awards.filter((item) => picks[item.uid]).length;
  const font = fontStack(settings?.font_family);
  const accent = settings?.accent_color || "#c9a45f";
  const color = settings?.text_color || "#f7efdd";

  const choose = (nomineeId) => setPicks((current) => ({ ...current, [award.uid]: nomineeId }));

  const send = async () => {
    setSubmitting(true);
    try {
      const payload = awards
        .map((item) => ({ award_id: item.uid, nominee_id: picks[item.uid] }))
        .filter((pick) => pick.nominee_id);

      const result = await submit({ data: { browser_key: browserKey, picks: payload } });
      if (!result.ok) {
        toast.error(
          result.reason === "closed" ? "Voting has closed." : "Pick at least one answer first.",
        );
        return;
      }
      try {
        window.localStorage.removeItem(PICK_STORE);
      } catch {
        // ignore
      }
      onSubmitted();
    } catch {
      toast.error("Your ballot did not send. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (reviewing) {
    return (
      <div className="w-full max-w-md" style={{ fontFamily: font, color }}>
        <h2 className="text-2xl font-semibold">Ready to send?</h2>
        <p className="mt-1 text-sm opacity-60">
          You can only submit once. {answered} of {awards.length} answered.
        </p>

        <div className="mt-5 space-y-2">
          {awards.map((item, index) => {
            const chosen = item.nominees.find((nominee) => nominee.id === picks[item.uid]);
            return (
              <button
                key={item.uid}
                type="button"
                onClick={() => {
                  setStep(index);
                  setReviewing(false);
                }}
                className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-4 py-3 text-left transition hover:border-white/25"
              >
                <span className="block text-[11px] uppercase tracking-[0.14em] opacity-45">
                  {index + 1}. {item.question}
                </span>
                <span className="mt-1 block text-sm" style={{ color: chosen ? accent : "#f7efdd" }}>
                  {chosen ? chosen.name : "No pick yet, tap to choose"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={() => setReviewing(false)}
            className="rounded-full border border-white/20 px-5 py-3 text-xs uppercase tracking-[0.16em] opacity-70"
          >
            Back
          </button>
          <button
            type="button"
            onClick={send}
            disabled={submitting || answered === 0}
            className="flex-1 rounded-full px-5 py-3 text-sm font-semibold transition disabled:opacity-40"
            style={{ background: accent, color: "#12241b" }}
          >
            {submitting ? "Sending…" : "Submit my ballot"}
          </button>
        </div>
      </div>
    );
  }

  if (!award) return null;

  return (
    <div className="w-full max-w-md" style={{ fontFamily: font, color }}>
      <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.16em] opacity-50">
        <span>
          Question {step + 1} of {awards.length}
        </span>
        <span>{answered} answered</span>
      </div>
      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/12">
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${((step + 1) / awards.length) * 100}%`,
            background: accent,
          }}
        />
      </div>

      <h2 className="mt-5 text-2xl font-semibold leading-snug">{award.question}</h2>

      <div className="mt-5 space-y-2.5">
        {award.nominees.map((nominee) => {
          const selected = picks[award.uid] === nominee.id;
          return (
            <button
              key={nominee.id}
              type="button"
              onClick={() => choose(nominee.id)}
              className="w-full rounded-2xl border px-4 py-4 text-left text-lg transition active:scale-[0.99]"
              style={{
                borderColor: selected ? accent : "rgba(255,255,255,0.14)",
                background: selected ? `${accent}26` : "rgba(255,255,255,0.05)",
                color: selected ? accent : color,
                fontWeight: selected ? 600 : 500,
              }}
            >
              {nominee.name}
            </button>
          );
        })}
      </div>

      <div className="mt-6 flex gap-2">
        <button
          type="button"
          onClick={() => setStep((value) => Math.max(0, value - 1))}
          disabled={step === 0}
          className="rounded-full border border-white/20 px-5 py-3 text-xs uppercase tracking-[0.16em] opacity-70 disabled:opacity-25"
        >
          Back
        </button>
        <button
          type="button"
          onClick={() => {
            if (step + 1 < awards.length) setStep(step + 1);
            else setReviewing(true);
          }}
          disabled={!picks[award.uid]}
          className="flex-1 rounded-full px-5 py-3 text-sm font-semibold transition disabled:opacity-40"
          style={{ background: accent, color: "#12241b" }}
        >
          {step + 1 < awards.length ? "Next" : "Review my ballot"}
        </button>
      </div>
    </div>
  );
}