export default function LiveVote({ award, myPick, busy, accent, font, color, onVote }) {
  if (!award) return null;

  return (
    <div className="w-full" style={{ fontFamily: font, color }}>
      <p className="text-[10px] uppercase tracking-[0.24em]" style={{ color: accent }}>
        Vote now
      </p>
      <h1 className="mt-3 text-2xl font-semibold leading-snug">{award.question}</h1>

      <div className="mt-5 space-y-2">
        {award.nominees.map((nominee) => {
          const chosen = nominee.id === myPick;
          return (
            <button
              key={nominee.id}
              type="button"
              disabled={busy}
              onClick={() => onVote(nominee.id)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-base transition disabled:opacity-60"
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

      <p className="mt-4 text-xs opacity-55">
        {myPick
          ? "Saved. You can change your answer until the host closes voting."
          : "Tap a name to vote. You can change it until voting closes."}
      </p>
    </div>
  );
}