/**
 * The running numbers of one simulation.
 *
 * The counters are what this tab saw. The verification block is what the server
 * found on the table when the run ended — the saved ballots themselves — and that
 * is the only thing that decides whether the test passed.
 */
import DatabaseReads from "@/components/loadtest/DatabaseReads";

export default function RunProgress({ snap, server }) {
  const count = snap?.count || 0;
  const joined = snap?.joined || 0;
  const verify = Array.isArray(snap?.verify?.questions) ? snap.verify : null;
  const reasons = Object.entries(snap?.reasons || {});
  const failures = snap?.failures || [];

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
          {snap?.mode ? (
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] uppercase tracking-[0.14em] text-white/50">
              {snap.mode}
            </span>
          ) : null}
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
        <Stat label="Votes sent" value={snap?.voteAttempts ?? 0} />
        <Stat label="Confirmed saved" value={snap?.votesOk ?? 0} tone="good" />
        <Stat
          label="Refused"
          value={snap?.votesRefused ?? 0}
          tone={snap?.votesRefused ? "warn" : ""}
        />
        <Stat
          label="Failed"
          value={snap?.errors ?? 0}
          tone={snap?.errors ? "bad" : ""}
          hint={snap?.cancelled ? `${snap.cancelled} cancelled at stop` : ""}
        />
        <Stat
          label="Average vote"
          value={snap?.votesOk ? `${snap.avgVoteMs} ms` : "—"}
          hint={snap?.votesOk ? `p95 ${snap.p95VoteMs} ms` : ""}
        />
        <Stat label="Slowest vote" value={snap?.votesOk ? `${snap.maxVoteMs} ms` : "—"} />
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
        <Stat
          label="Sync failures"
          value={snap?.pollFail ?? 0}
          tone={snap?.pollFail ? "warn" : ""}
        />
        <Stat
          label="Missing votes"
          value={snap?.missingVotes ?? 0}
          tone={snap?.missingVotes ? "bad" : ""}
        />
        <Stat
          label="Rate-limited"
          value={snap?.rateLimited ?? 0}
          tone={snap?.rateLimited ? "bad" : ""}
          hint={snap?.errors ? `${snap.errors} other errors` : ""}
        />
      </div>

      {reasons.length ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">
            Why the server said no
          </p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-white/50">
            {reasons.map(([reason, times]) => (
              <span key={reason}>
                {reasonLabel(reason)}: {times}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Duplicate votes</p>
        <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-white/50">
          <span>Double taps sent: {snap?.dupSent ?? 0}</span>
          <span>Merged by the server: {verify?.server?.duplicates ?? snap?.dupOk ?? 0}</span>
        </div>
      </div>

      <VerifyBlock verify={verify} finished={!!snap?.finished} />
      <DatabaseReads report={snap?.reads || server?.reads || verify?.reads} />

      {failures.length ? (
        <div className="rounded-xl border border-red-400/20 bg-red-400/[0.06] p-3" data-testid="loadtest-failures">
          <p className="text-[10px] uppercase tracking-[0.16em] text-red-200/70">
            Failed requests (most recent last)
          </p>
          <ul className="mt-2 space-y-1">
            {failures.map((item, index) => (
              <li
                key={`${item.op}-${index}`}
                className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-red-100/70"
              >
                <span>{item.op}</span>
                <span className="text-white/40">
                  {item.status ? `HTTP ${item.status}` : "no status"} · {item.reason} · {item.ms} ms
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The run checked against the saved ballots. A run only passes when every
 * question the room answered holds a saved ballot from every guest.
 */
function VerifyBlock({ verify, finished }) {
  if (!verify) {
    return (
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">
          Verified against saved ballots
        </p>
        <p className="mt-1.5 text-[11px] text-white/35">
          {finished
            ? "No persisted-ballot check completed. This run is not verified. The recoverable event state has been retained."
            : "Every question, including unanswered questions, is checked against persisted ballots, durable totals and saved results."}
        </p>
      </div>
    );
  }

  const missing = verify.questions.filter((item) => item.voters !== verify.expected || !item.aggregateMatches || !item.resultMatches);

  return (
    <div
      className={`rounded-xl border p-3 ${
        verify.pass ? "border-emerald-400/30 bg-emerald-400/[0.07]" : "border-amber-400/30 bg-amber-400/[0.07]"
      }`}
      data-testid="loadtest-verify"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-[0.16em] text-white/40">
          Verified against saved ballots
        </p>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${
            verify.pass ? "bg-emerald-400/20 text-emerald-200" : "bg-amber-400/20 text-amber-200"
          }`}
        >
          {verify.pass ? "Passed" : "Needs attention"}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-white/50">
        <span>
          Saved ballots: <span className="text-[#f7efdd]">{verify.ballots}</span>
        </span>
        <span>
          Questions verified: <span className="text-[#f7efdd]">{verify.complete} / {verify.totalQuestions ?? verify.questions.length}</span>
        </span>
        <span>
          Guests expected per question: <span className="text-[#f7efdd]">{verify.expected}</span>
        </span>
        <span>Persisted votes: <span className="text-[#f7efdd]">{verify.savedVotes}</span></span>
        <span>Durable total: <span className="text-[#f7efdd]">{verify.aggregateVotes}</span></span>
        <span>Conflicting picks: <span className="text-[#f7efdd]">{verify.mismatchedPicks ?? 0}</span></span>
        <span>
          Server vote submissions: <span className="text-[#f7efdd]">{verify.server.attempts}</span>
        </span>
        <span>
          Rate-limit errors: <span className="text-[#f7efdd]">{verify.server.rateLimited}</span>
        </span>
      </div>

      {verify.questions.length ? (
        <ul className="mt-2 space-y-1">
          {verify.questions.map((item) => (
            <li key={item.uid} className="flex items-center justify-between gap-3 text-[11px]">
              <span className="truncate text-white/50">{item.question}</span>
              <span
                className={`font-mono ${
                  item.voters === verify.expected ? "text-emerald-300" : "text-amber-300"
                }`}
              >
                {item.voters} / {verify.expected} · total {item.aggregate ?? "?"} · result {item.resultVotes ?? "?"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[11px] text-amber-200/80">
          No ballot was saved for any question. Nothing was counted.
        </p>
      )}

      {missing.length ? (
        <p className="mt-2 text-[11px] text-amber-200/80">
          {missing.length} question(s) are missing saved votes.
        </p>
      ) : null}

      {verify.limits.length ? (
        <ul className="mt-2 space-y-0.5">
          {verify.limits.map((item) => (
            <li key={item.key} className="flex items-center justify-between text-[11px] text-amber-300/90">
              <span>{item.label} hit the limit</span>
              <span className="font-mono">{item.count}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const REASON_LABELS = {
  closed: "voting was closed",
  join: "guest not in the room",
  empty: "nothing to record",
  busy: "app at its rate limit",
  server: "server error",
  unknown: "no reason given",
};

const reasonLabel = (reason) => REASON_LABELS[reason] || reason;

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