import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { SectionCard } from "@/components/admin/AdminFields";
import GuestPicker from "@/components/loadtest/GuestPicker";
import ModePicker from "@/components/loadtest/ModePicker";
import ResumeBanner from "@/components/loadtest/ResumeBanner";
import RunProgress from "@/components/loadtest/RunProgress";
import useLoadTest from "@/hooks/useLoadTest";
import {
  createTestLink,
  getDiagnostics,
  getTestLink,
  loadTestAction,
  setSimEnabled,
} from "@/lib/test-fns";

const BTN =
  "rounded-xl px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition disabled:opacity-40";
const SOFT =
  "rounded-xl border border-white/15 px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-white/70 transition hover:text-white disabled:opacity-40";

export const Route = createFileRoute("/_authed/load-test")({
  head: () => ({ meta: [{ title: "Load test | Next Gen Xmas Party" }] }),
  component: LoadTestPage,
});

function LoadTestPage() {
  const { user } = Route.useRouteContext();
  if (user?.role !== "admin") return <AdminsOnly />;
  return <LoadTestWorkspace />;
}

function AdminsOnly() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0a1712] px-6">
      <div className="max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
        <h1 className="font-heading text-xl text-[#f7efdd]">Admins only</h1>
        <p className="mt-2 text-sm text-white/45">
          The load test opens virtual guests on the event. Ask an app admin for access.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-full border border-white/15 px-4 py-2 text-xs uppercase tracking-[0.2em] text-white/70 transition hover:text-white"
        >
          Back to the welcome screen
        </Link>
      </div>
    </main>
  );
}

function LoadTestWorkspace() {
  const loadLink = useServerFn(getTestLink);
  const toggle = useServerFn(setSimEnabled);
  const mint = useServerFn(createTestLink);
  const act = useServerFn(loadTestAction);
  const diag = useServerFn(getDiagnostics);

  const call = useCallback((payload) => act({ data: payload.data }), [act]);
  const { count, setCount, mode, setMode, snap, running, saved, start, resume, discard, stop } =
    useLoadTest(call);

  const [gate, setGate] = useState(null);
  const [server, setServer] = useState(null);
  const [busy, setBusy] = useState("");
  const [url, setUrl] = useState("");

  const refresh = useCallback(() => {
    loadLink()
      .then(setGate)
      .catch(() => {});
    diag()
      .then(setServer)
      .catch(() => {});
  }, [loadLink, diag]);

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 5000);
    return () => window.clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (!gate?.token) return;
    setUrl(`${window.location.origin}/load-test-link/${gate.token}`);
  }, [gate?.token]);

  const enabled = !!gate?.enabled;

  const setEnabled = async (next) => {
    setBusy("gate");
    try {
      await toggle({ data: { enabled: next } });
      if (!next) stop();
      toast.success(
        next
          ? "Simulation enabled. Virtual guests may run now."
          : "Simulation stopped. The test show is ended and every guest loop is off.",
      );
      refresh();
    } catch {
      toast.error("That did not reach the server. Try again.");
    } finally {
      setBusy("");
    }
  };

  const makeLink = async () => {
    setBusy("link");
    try {
      const result = await mint({ data: {} });
      if (result?.token) {
        setUrl(`${window.location.origin}/load-test-link/${result.token}`);
        toast.success("Test link created. It lasts 12 hours.");
      }
      refresh();
    } catch {
      toast.error("Could not create the link. Try again.");
    } finally {
      setBusy("");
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

  const onStart = () => {
    if (!enabled) {
      toast.error("Switch the simulation on first.");
      return;
    }
    start();
  };

  const onResume = () => {
    if (!enabled) {
      toast.error("Switch the simulation on first.");
      return;
    }
    resume();
  };

  return (
    <main className="min-h-screen bg-[#0a1712] pb-20">
      <div className="sticky top-0 z-20 border-b border-white/10 bg-[#0a1712]/92 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <Link
              to="/admin"
              className="text-[10px] uppercase tracking-[0.26em] text-white/35 transition hover:text-white/70"
            >
              &larr; Event admin
            </Link>
            <span aria-hidden="true" className="text-white/15">
              |
            </span>
            <h1 className="font-heading text-base text-[#f7efdd]">Load test</h1>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] ${
              enabled ? "bg-emerald-400/15 text-emerald-300" : "bg-white/10 text-white/45"
            }`}
          >
            {enabled ? "Simulation on" : "Simulation off"}
          </span>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-5 px-4 pt-6 sm:px-8">
        <SectionCard
          title="The gate"
          description="Virtual guests only run while this is on. Switching it off ends the test show at once."
        >
          <div className="flex flex-wrap items-center gap-2">
            {enabled ? (
              <button
                type="button"
                onClick={() => setEnabled(false)}
                disabled={!!busy}
                className={`${BTN} bg-red-500/90 text-white hover:bg-red-500`}
                data-testid="loadtest-stop"
              >
                {busy === "gate" ? "Stopping…" : "Emergency stop"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEnabled(true)}
                disabled={!!busy}
                className={`${BTN} bg-[#c9a45f] text-[#12241b]`}
                data-testid="loadtest-enable"
              >
                {busy === "gate" ? "Enabling…" : "Enable simulation"}
              </button>
            )}
            <span className="text-[11px] text-white/35">
              {enabled
                ? "Any tester holding the link can start a run right now."
                : "Nothing can start a run while this is off."}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-white/30">
            The run only ever touches the isolated test event: its own show state, guests, ballots
            and results. The real party's records are never read or written.
          </p>
        </SectionCard>

        <SectionCard
          title="Run the simulation"
          description="One browser tab opens every virtual guest. Each one joins, beats, syncs and votes through the same public calls a phone uses."
        >
          <ResumeBanner
            saved={running ? null : saved}
            onResume={onResume}
            onDiscard={discard}
            disabled={running || !enabled}
          />
          <ModePicker value={mode} onChange={setMode} disabled={running} />
          <GuestPicker value={count} onChange={setCount} disabled={running} />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onStart}
              disabled={running || !enabled}
              className={`${BTN} bg-[#c9a45f] text-[#12241b]`}
              data-testid="loadtest-start"
            >
              {running ? "Running…" : `Start ${count} guests · ${mode === "realistic" ? "realistic" : "accelerated"}`}
            </button>
            <button
              type="button"
              onClick={stop}
              disabled={!running}
              className={SOFT}
              data-testid="loadtest-halt"
            >
              Stop this run
            </button>
          </div>
          <RunProgress snap={snap} server={server} />
        </SectionCard>

        <SectionCard
          title="Server confirmation"
          description="Durable shared totals, reconciled against persisted ballots at the end. This is not a server-instance cache."
        >
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-white/45">
            <span>Guests joined: {server?.run?.joins ?? 0}</span>
            <span>Vote submissions: {server?.run?.attempts ?? 0}</span>
            <span>Counted votes: {server?.uniqueVotes ?? 0}</span>
            <span>Failed votes: {server?.run?.votesFail ?? 0}</span>
            <span>Rate-limit errors: {server?.run?.rateLimited ?? 0}</span>
            <span>Repeats merged: {server?.run?.duplicates ?? 0}</span>
          </div>
          {server?.closing ? <p className="text-xs text-muted-foreground" role="status">Closing checkpoint: {server.closing.stage}. Automatic recovery is active; confirmed votes remain saved.</p> : null}
          {server?.limits?.length ? (
            <ul className="space-y-1" data-testid="loadtest-limits">
              {server.limits.map((item) => (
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
            <p className="text-[11px] text-emerald-300/80">No endpoint was refused.</p>
          )}
        </SectionCard>

        <SectionCard
          title="Tester link"
          description="A temporary address you can send to someone outside the app. It only works while the gate above is on."
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={makeLink}
              disabled={!!busy}
              className={SOFT}
              data-testid="loadtest-link"
            >
              {busy === "link" ? "Creating…" : gate?.token ? "Replace the link" : "Create a link"}
            </button>
            {url ? (
              <button type="button" onClick={copy} className={SOFT}>
                Copy link
              </button>
            ) : null}
          </div>
          {url ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="break-all font-mono text-[11px] text-[#f7efdd]/80">{url}</p>
              <p className="mt-1.5 text-[11px] text-white/30">
                {gate?.expiresAt
                  ? `Valid until ${new Date(gate.expiresAt).toLocaleString("en-US")}`
                  : "Valid for 12 hours"}
                {" · "}
                anyone with it can run a simulation while the gate is on.
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-white/30">
              No link yet. Creating one replaces any earlier link.
            </p>
          )}
        </SectionCard>
      </div>
    </main>
  );
}