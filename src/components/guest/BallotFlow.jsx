import { useEffect, useState } from "react";

export default function BallotFlow({
  awards,
  myPicks,
  status,
  busy,
  accent,
  font,
  color,
  onPick,
  onSubmit,
}) {
  const [step, setStep] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [editing, setEditing] = useState(status !== "submitted");

  useEffect(() => {
    if (status === "submitted") setEditing(false);
  }, [status]);

  const picks = myPicks || {};
  const answered = awards.filter((award) => picks[award.uid]).length;
  const done = status === "submitted" && !editing;

  if (done) {
    return (
      <div className="w-full" style={{ fontFamily: font, color }} data-testid="ballot-confirmed">
        <h1 className="text-3xl font-semibold leading-tight">Your ballot is in</h1>
        <p className="mt-3 text-sm opacity-70">
          {answered} of {awards.length} answered. Winners are revealed on the big screen during the
          ceremony.
        </p>
        <p className="mt-2 text-xs opacity-45">
          You can change your answers until the host closes pre-voting.
        </p>
        <button
          type="button"
          onClick={() => {
            setEditing(true);
            setReviewing(false);
            setStep(0);
          }}
          className="mt-6 rounded-full border border-white/20 px-5 py-2.5 text-xs uppercase tracking-[0.16em] opacity-80"
        >
          Change my answers
        </button>
      </div>
    );
  }

  if (reviewing) {
    return (
      <div className="w-full" style={{ fontFamily: font, color }}>
        <h2 className="text-2xl font-semibold">Ready to send?</h2>
        <p className="mt-1 text-sm opacity-60">
          {answered} of {awards.length} answered. You can still change them until pre-voting closes.
        </p>

        <div className="mt-5 space-y-2">
          {awards.map((award, index) => {
            const chosen = award.nominees.find((nominee) => nominee.id === picks[award.uid]);
            return (
              <button
                key={award.uid}
                type="button"
                onClick={() => {
                  setStep(index);
                  setReviewing(false);
                }}
                className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-4 py-3 text-left transition hover:border-white/25"
              >
                <span className="block text-[11px] uppercase tracking-[0.14em] opacity-45">
                  {index + 1}. {award.question}
                </span>
                <span
                  className="mt-1 block text-sm"
                  style={{ color: chosen ? accent : "rgba(247,239,221,0.6)" }}
                >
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
            onClick={onSubmit}
            disabled={busy || answered === 0}
            data-testid="ballot-submit"
            className="flex-1 rounded-full px-5 py-3 text-sm font-semibold transition disabled:opacity-40"
            style={{ background: accent, color: "#12241b" }}
          >
            {busy ? "Sending…" : status === "submitted" ? "Update my ballot" : "Submit my ballot"}
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] opacity-40">
          Your progress is saved as you go. Close the page and come back any time before voting
          closes.
        </p>
      </div>
    );
  }

  const award = awards[step];
  if (!award) return null;
  const last = step === awards.length - 1;

  return (
    <div className="w-full" style={{ fontFamily: font, color }}>
      <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.16em] opacity-50">
        <span>
          Question {step + 1} of {awards.length}
        </span>
        <span>{answered} answered</span>
      </div>

      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${(answered / awards.length) * 100}%`, background: accent }}
        />
      </div>

      <h1 className="mt-5 text-2xl font-semibold leading-snug">{award.question}</h1>

      <div className="mt-5 space-y-2">
        {award.nominees.map((nominee, index) => {
          const chosen = picks[award.uid] === nominee.id;
          return (
            <button
              key={nominee.id}
              type="button"
              disabled={busy}
              onClick={() => onPick(award.uid, nominee.id)}
              data-testid={`ballot-option-${index}`}
              data-nominee-id={nominee.id}
              data-selected={chosen ? "true" : "false"}
              className="flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-base transition disabled:opacity-60"
              style={{
                borderColor: chosen ? accent : "rgba(255,255,255,0.14)",
                background: chosen ? "rgba(201,164,95,0.16)" : "rgba(255,255,255,0.04)",
              }}
            >
              <span>{nominee.name}</span>
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]"
                style={{ borderColor: chosen ? accent : "rgba(255,255,255,0.25)" }}
              >
                {chosen ? "✓" : ""}
              </span>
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
          onClick={() => (last ? setReviewing(true) : setStep((value) => value + 1))}
          className="flex-1 rounded-full px-5 py-3 text-sm font-semibold transition"
          style={{ background: accent, color: "#12241b" }}
        >
          {last ? "Review my ballot" : "Next question"}
        </button>
      </div>

      <button
        type="button"
        onClick={() => setReviewing(true)}
        className="mt-3 w-full text-center text-[11px] uppercase tracking-[0.16em] opacity-40"
      >
        Skip ahead and review
      </button>
    </div>
  );
}