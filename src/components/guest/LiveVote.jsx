import { useEffect, useState } from "react";

/**
 * One question, one tap, one submit. Nothing is sent until Submit is pressed,
 * and once the answer is in it stays in.
 */
export default function LiveVote({ award, myPick, busy, accent, font, color, onVote }) {
  const [selected, setSelected] = useState(null);
  const submitted = !!myPick;

  useEffect(() => {
    setSelected(null);
  }, [award?.uid]);

  if (!award) return null;

  const chosen = submitted ? myPick : selected;

  return (
    <div
      className="w-full"
      style={{ fontFamily: font, color }}
      data-testid="vote-panel"
      data-award={award.uid}
      data-state={submitted ? "submitted" : "open"}
    >
      <p className="text-[10px] uppercase tracking-[0.24em]" style={{ color: accent }}>
        {submitted ? "Answer sent" : "Vote now"}
      </p>
      <h1 className="mt-3 text-2xl font-semibold leading-snug" data-testid="vote-question">
        {award.question}
      </h1>

      <div className="mt-5 space-y-2">
        {award.nominees.map((nominee, index) => {
          const picked = nominee.id === chosen;
          return (
            <button
              key={nominee.id}
              type="button"
              disabled={busy || submitted}
              onClick={() => setSelected(nominee.id)}
              data-testid={`vote-option-${index}`}
              data-nominee-id={nominee.id}
              data-selected={picked ? "true" : "false"}
              className="flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-base transition disabled:opacity-80"
              style={{
                borderColor: picked ? accent : "rgba(255,255,255,0.14)",
                background: picked ? "rgba(201,164,95,0.16)" : "rgba(255,255,255,0.04)",
              }}
            >
              <span>{nominee.name}</span>
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]"
                style={{ borderColor: picked ? accent : "rgba(255,255,255,0.25)" }}
              >
                {picked ? "✓" : ""}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={!selected || busy || submitted}
        onClick={() => onVote(selected)}
        data-testid="vote-submit"
        data-state={submitted ? "submitted" : "open"}
        className="mt-5 w-full rounded-full px-5 py-3.5 text-sm font-semibold uppercase tracking-[0.16em] transition disabled:opacity-40"
        style={{ background: accent, color: "#12241b" }}
      >
        {submitted ? "Submitted" : busy ? "Sending…" : "Submit answer"}
      </button>

      <p
        className="mt-3 text-xs opacity-55"
        data-testid={submitted ? "vote-confirmed" : "vote-hint"}
      >
        {submitted ? "You’re done. Watch the big screen." : "Tap a name, then submit."}
      </p>
    </div>
  );
}