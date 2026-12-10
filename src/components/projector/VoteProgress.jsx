/**
 * How the room is doing on the question on air: how many of the people in the
 * room have answered, and the seconds left before voting closes by itself.
 * Every screen reads the same server deadline, so they all flip together.
 */
export default function VoteProgress({
  votes = 0,
  voters = 0,
  closesAt = 0,
  now = 0,
  accent = "#c9a45f",
  closed = false,
}) {
  const left = closesAt ? Math.max(0, Math.ceil((closesAt - now) / 1000)) : 0;
  const allIn = voters > 0 && votes >= voters;

  let note = "";
  if (closed) note = "voting closed";
  else if (allIn) note = "all in";
  else if (closesAt) note = `${left}s left`;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
      <div className="flex items-center gap-2.5 rounded-full border border-white/15 bg-black/65 px-4 py-1.5 backdrop-blur">
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/85">
          {votes} / {voters} voted
        </span>
        {note ? (
          <span className="text-[10px] uppercase tracking-[0.18em] text-white/45">{note}</span>
        ) : null}
      </div>
    </div>
  );
}