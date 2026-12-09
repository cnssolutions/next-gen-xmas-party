import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { SectionCard } from "@/components/admin/AdminFields";
import { runLoadTest } from "@/lib/show-fns";

export default function LoadTestPanel() {
  const runTest = useServerFn(runLoadTest);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  const start = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const outcome = await runTest({ data: { sessions: 50 } });
      if (outcome?.ok === false) {
        setError(
          outcome.reason === "no_awards"
            ? "Add questions in the Awards tab before running the test."
            : "The test could not run.",
        );
        return;
      }
      setResult(outcome);
    } catch {
      setError("The test did not run. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      title="50-guest load test"
      description="A simulated test. It writes isolated test rows, runs them all at once, then deletes them again."
    >
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className="rounded-xl bg-[#c9a45f] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#12241b] transition disabled:opacity-40"
      >
        {busy ? "Running 50 sessions…" : "Run 50-guest test"}
      </button>

      {busy ? (
        <p className="text-xs text-white/45">
          Simulating 50 phones joining and submitting at the same time.
        </p>
      ) : null}

      {error ? <p className="text-xs text-red-300">{error}</p> : null}

      {result ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white/70">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Simulated test result</p>
          <p className="mt-1">
            {result.joined} of {result.sessions} sessions joined · {result.voted} ballots submitted ·{" "}
            {result.errors} errors · {(result.ms / 1000).toFixed(1)}s total
          </p>
          <p className="mt-1 text-white/40">
            Test rows are deleted; no real ballots, guests or results were touched.
          </p>
          {result.firstError ? (
            <p className="mt-1 text-red-300">First error: {result.firstError}</p>
          ) : null}
        </div>
      ) : null}
    </SectionCard>
  );
}