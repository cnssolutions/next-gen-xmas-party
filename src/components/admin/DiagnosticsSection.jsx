import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { SectionCard } from "@/components/admin/AdminFields";
import { getDiagnostics, resetTestEvent, startTestEvent, testAction } from "@/lib/test-fns";

const BTN =
  "rounded-xl px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition disabled:opacity-40";
const SOFT =
  "rounded-xl border border-white/15 px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-white/70 transition hover:text-white disabled:opacity-40";

/** The published test event's own address, never a preview or localhost. */
function testGuestUrl() {
  if (typeof window === "undefined") return "/join?event=test";
  return `${window.location.origin}/join?event=test`;
}

export default function DiagnosticsSection() {
  const loadDiag = useServerFn(getDiagnostics);
  const startTest = useServerFn(startTestEvent);
  const resetTest = useServerFn(resetTestEvent);
  const act = useServerFn(testAction);

  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const [url, setUrl] = useState("/join?event=test");

  useEffect(() => {
    setUrl(testGuestUrl());
  }, []);

  const refresh = useCallback(() => {
    loadDiag()
      .then(setData)
      .catch(() => {});
  }, [loadDiag]);

  // Only while this tab is open: the panel is the only reader.
  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 5000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const run = async (label, call) => {
    setBusy(label);
    try {
      const result = await call();
      if (result?.ok === false) {
        toast.error(
          result.reason === "no_awards"
            ? "Add questions in the Awards tab first."
            : "That did not work. Try again.",
        );
      }
    } catch {
      toast.error("That did not reach the server. Try again.");
    } finally {
      setBusy("");
      refresh();
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Test link copied.");
    } catch {
      toast.error("Copy the link from the field instead.");
    }
  };

  const run_ = data?.run || {};
  const state = data?.state || {};
  const running = run_.status === "running";

  return (
    <div className="space-y-5">
      <SectionCard
        title="Isolated test event"
        description="Real phones, the real guest page, the real join and vote code — on guests, ballots and results of its own."
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] ${
              running ? "bg-emerald-400/15 text-emerald-300" : "bg-white/10 text-white/50"
            }`}
          >
            {running ? "Test running" : "Test idle"}
          </span>
          <span className="text-[11px] text-white/40">
            {state.showKind === "live"
              ? `Question ${(state.index || 0) + 1} · ${state.phase === "results" ? "results" : "question"} · voting ${state.votingStatus}`
              : "The test show is not started."}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => run("start", () => startTest({ data: {} }))}
            disabled={!!busy}
            className={`${BTN} bg-[#c9a45f] text-[#12241b]`}
          >
            {busy === "start" ? "Starting…" : "Start fresh test event"}
          </button>
          <button
            type="button"
            onClick={() => run("reset", () => resetTest({ data: {} }))}
            disabled={!!busy}
            className={SOFT}
          >
            Reset and empty it
          </button>
          <Link
            to="/load-test"
            className="inline-flex items-center rounded-xl border border-[#c9a45f]/40 bg-[#c9a45f]/10 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f3dfae] transition hover:bg-[#c9a45f]/20"
          >
            Open the load-test page
          </Link>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Test guest link</p>
          <p className="mt-1 break-all font-mono text-[11px] text-[#f7efdd]/80" data-testid="test-guest-url">
            {url}
          </p>
          <button type="button" onClick={copy} className={`${SOFT} mt-2`}>
            Copy link
          </button>
          <p className="mt-2 text-[11px] leading-relaxed text-white/35">
            Point your browser automation at this address. Every guest control carries a stable
            identifier: <span className="text-white/55">guest-name-input</span>,{" "}
            <span className="text-white/55">guest-join-submit</span>,{" "}
            <span className="text-white/55">guest-waiting</span>,{" "}
            <span className="text-white/55">vote-panel</span>,{" "}
            <span className="text-white/55">vote-option-0</span>,{" "}
            <span className="text-white/55">vote-submit</span> and{" "}
            <span className="text-white/55">vote-confirmed</span>. Open a fresh browser context per
            session so each one gets its own guest.
          </p>
        </div>

        <p className="text-[11px] leading-relaxed text-white/35">
          Guest screens use live updates plus a slow safety sync. Their polling and heartbeat calls
          read durable event state without listing guests or ballots. Pending writes and closing
          checkpoints survive interruptions and resume after the request window resets.
        </p>
      </SectionCard>

      <SectionCard
        title="Test show controls"
        description="The host's own actions, pointed at the test event. These never move the real show."
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => run("live", () => act({ data: { action: "start_live" } }))}
            disabled={!!busy}
            className={`${BTN} bg-[#c9a45f] text-[#12241b]`}
          >
            Start test show
          </button>
          <button
            type="button"
            onClick={() => run("open", () => act({ data: { action: "open_voting" } }))}
            disabled={!!busy}
            className={SOFT}
          >
            Open voting
          </button>
          <button
            type="button"
            onClick={() => run("close", () => act({ data: { action: "close_voting" } }))}
            disabled={!!busy}
            className={SOFT}
          >
            Close and reveal
          </button>
          <button
            type="button"
            onClick={() => run("next", () => act({ data: { action: "next" } }))}
            disabled={!!busy}
            className={SOFT}
          >
            Next question
          </button>
        </div>
      </SectionCard>

      <SectionCard
        title="Live diagnostics"
        description="Refreshes every 5 seconds while this tab is open, and costs almost nothing itself."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Active participants" value={data?.active ?? "—"} tone="good" />
          <Stat label="Joined devices" value={data?.joined ?? "—"} />
          <Stat
            label="Vote submissions"
            value={run_.attempts ?? "—"}
            hint="every tap the server received"
          />
          <Stat
            label="Counted votes"
            value={data?.uniqueVotes ?? "—"}
            tone="good"
            hint="one per device per question"
          />
          <Stat label="Votes this question" value={data?.currentVotes ?? "—"} />
          <Stat label="Votes failed" value={run_.votesFail ?? "—"} tone={run_.votesFail ? "bad" : ""} />
          <Stat label="Request errors" value={run_.errors ?? "—"} tone={run_.errors ? "bad" : ""} />
          <Stat
            label="Rate-limit errors"
            value={run_.rateLimited ?? "—"}
            tone={run_.rateLimited ? "warn" : ""}
          />
          <Stat
            label="Connection failures"
            value={run_.connFail ?? "—"}
            tone={run_.connFail ? "warn" : ""}
          />
          <Stat
            label="Vote response"
            value={run_.votesOk ? `${run_.avgMs} ms` : "—"}
            hint={run_.maxMs ? `slowest ${run_.maxMs} ms` : ""}
          />
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">
            Where a rate limit was hit
          </p>
          {data?.limits?.length ? (
            <ul className="mt-2 space-y-1" data-testid="diagnostics-limits">
              {data.limits.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between text-[11px] text-amber-300/90"
                >
                  <span>{item.label}</span>
                  <span className="font-mono">{item.count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[11px] text-emerald-300/80" data-testid="diagnostics-limits">
              None. No request was refused by the app's allowance.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-4 text-[11px] text-white/35">
          <span>Guest joins: {run_.joins ?? 0}</span>
          <span>Join refusals: {run_.joinFail ?? 0}</span>
          <span>Screen polls: {run_.polls ?? 0}</span>
          <span>Failed polls: {run_.pollFail ?? 0}</span>
          {run_.startedAt ? (
            <span>Started {new Date(run_.startedAt).toLocaleString("en-US")}</span>
          ) : null}
        </div>
        <p className="text-[11px] leading-relaxed text-white/30">
          Counters and totals are stored by the event's durable coordinator, shared across every
          server instance. Final verification checks every saved ballot and question result.
        </p>
      </SectionCard>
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