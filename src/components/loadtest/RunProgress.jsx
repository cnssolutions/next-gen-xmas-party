/**
 * The running numbers of one simulation. Everything here comes from the browser
 * that is driving the guests, except the server block, which is the test event's
 * own count of what it actually received.
 */
export default function RunProgress({ snap, server }) {
  const count = snap?.count || 0;
  const joined = snap?.joined || 0;
  const sent = snap?.sent || 0;
  const counted = typeof server?.uniqueVotes === "number" ? server.uniqueVotes : null;
  const repeats = server?.run?.duplicates || 0;
  const doubleCounted = counted !== null && sent > 0 && counted > sent;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] ${
              snap?.running
                ? "bg-emerald-400/15 text-emerald-300"
                : snap?.finished
                  ? "bg-white/10 text-white/50"
                  : "bg-white/10 text-white/40"
            }`}
          >
            {snap?.running ? "Running" : snap?.finished ? "Finished" : "Idle"}
          </span>
          <span className="text-[11px] text-white/45">{snap?.stage || "Not started."}</span>
        </div>
        {snap?.total ? (
          <span className="font-mono text-[11px] text-white/35">
            {snap.round || 0} / {snap.total} questions
          </span>
        ) : null}
      </div>

      <div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-[#c9a45f] transition-all"
            style={{ width: `${count ? Math.round((joined / count) * 100) : 0}%` }}
          />
        </div>
        <p className="mt-1.5 text-[11px] text-white/35">
          {joined} of {count} virtual guests joined
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Votes sent" value={sent} />
        <Stat label="Votes confirmed" value={snap?.votesOk ?? 0} tone="good" />
        <Stat
          label="Votes failed"
          value={snap?.votesFail ?? 0}
          tone={snap?.votesFail ? "bad" : ""}
        />
        <Stat
          label="Rate-limit errors"
          value={snap?.rateLimited ?? 0}
          tone={snap?.rateLimited ? "warn" : ""}
        />
        <Stat
          label="Average vote"
          value={snap?.votesOk ? `${snap.avgVoteMs} ms` : "—"}
          hint={snap?.votesOk ? `p95 ${snap.p95VoteMs} ms` : ""}
        />
        <Stat
          label="Slowest vote"
          value={snap?.votesOk ? `${snap.maxVoteMs} ms` : "—"}
        />
        <Stat
          label="Join failures"
          value={snap?.joinFail ?? 0}
          tone={snap?.joinFail ? "bad" : ""}
          hint={snap?.joinOk ? `${snap.avgJoinMs} ms average` : ""}
        />
        <Stat
          label="Screen syncs"
          value={snap?.polls ?? 0}
          hint={snap?.pollFail ? `${snap.pollFail} failed` : ""}
        />
      </div>

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Duplicate votes</p>
        <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-white/50">
          <span>Double taps sent: {snap?.dupSent ?? 0}</span>
          <span>Merged by the server: {repeats}</span>
          {counted !== null ? <span>Counted votes: {counted}</span> : null}
        </div>
        {counted !== null ? (
          <p className={`mt-1.5 text-[11px] ${doubleCounted ? "text-red-300" : "text-emerald-300/80"}`}>
            {doubleCounted
              ? `${counted - sent} vote(s) were counted twice.`
              : "No vote was counted twice."}
          </p>
        ) : null}
      </div>

      {snap?.errors ? (
        <p className="text-[11px] text-amber-300/80">
          {snap.errors} request(s) failed for a reason other than the app's limit.
        </p>
      ) : null}
    </div>
  );
}

function Stat({ label, value, hint, tone = "" }) {
  const color =
    tone === "good"
      ? "text-emerald-300"
      : tone === "bad"
        ? "text-red-300"
        : tone === "warn"
          ? "text-amber-300"
          : "text-[#f7efdd]";
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
      <p className="text-[9px] uppercase tracking-[0.14em] text-white/35">{label}</p>
      <p className={`mt-1 font-heading text-xl ${color}`}>{value}</p>
      {hint ? <p className="text-[10px] text-white/30">{hint}</p> : null}
    </div>
  );
}