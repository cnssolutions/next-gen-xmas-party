import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getHostSummary, hostAction } from "@/lib/show-fns";
import HostPreview from "@/components/host/HostPreview";
import HostRemote from "@/components/host/HostRemote";
import MasterMusicControl from "@/components/admin/MasterMusicControl";
import { getEventSettings } from "@/lib/server-fns";
import { failureText, withRetry } from "@/lib/retry";
import { phaseElapsedMs, toPublicState } from "@/lib/showState";
import { phaseSeconds } from "@/lib/eventSettings";
import { base44 } from "@/api/base44Client";

/**
 * The host screen asks for the room's numbers this often. The show itself arrives
 * over the live socket, so this poll only refreshes counts and names.
 */
const POLL_MS = 8000;

const BTN =
  "rounded-xl px-4 py-3 text-xs font-semibold uppercase tracking-[0.14em] transition disabled:opacity-40";
const SOFT =
  "rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-xs uppercase tracking-[0.14em] text-white/70 transition hover:text-white disabled:opacity-40";
const GOLD = "bg-[#c9a45f] text-[#12241b] hover:brightness-105";

export default function HostConsole() {
  const summaryFn = useServerFn(getHostSummary);
  const settingsFn = useServerFn(getEventSettings);
  const act = useServerFn(hostAction);

  const [summary, setSummary] = useState(null);
  const [pushed, setPushed] = useState(null);
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState("");
  const [lastOk, setLastOk] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const offset = useRef(0);
  const firing = useRef(0);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    // One request at a time: a slow answer must never stack up behind itself.
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const result = await withRetry(() => summaryFn());
      offset.current = (result.serverNow || Date.now()) - Date.now();
      setSummary(result);
      setLastOk(Date.now());
    } catch {
      // the header keeps showing the last good state and tries again shortly
    } finally {
      inFlight.current = false;
    }
  }, [summaryFn]);

  useEffect(() => {
    refresh();
    settingsFn().then((result) => setSettings(result.settings)).catch(() => {});
    const poll = window.setInterval(refresh, POLL_MS);
    const tick = window.setInterval(() => setNow(Date.now()), 500);

    // The show state arrives over the live socket: the header, the preview and the
    // auto-advance clock follow a tap without spending a database read.
    let unsubscribe = () => {};
    try {
      unsubscribe = base44.entities.ShowState.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.key !== "live") return;
        setPushed(toPublicState(event.data));
      });
    } catch {
      // the poll still covers it
    }

    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
      unsubscribe();
    };
  }, [refresh, settingsFn]);

  const run = useCallback(
    async (action, value) => {
      if (action === "end" && !window.confirm("End the show on the projector?")) return;
      if (
        action === "restart" &&
        !window.confirm(
          "Restart the game? This clears this run's votes and results and puts the welcome screen back up. Guests stay joined.",
        )
      )
        return;
      if (
        action === "clear_guests" &&
        !window.confirm("Remove every guest from the list? The votes they cast in this run go too.")
      )
        return;
      if (
        action === "clear_event" &&
        !window.confirm("Clear every ballot, participant and result? This cannot be undone.")
      )
        return;
      setBusy(action);
      try {
        // A dropped tap must never stop the show: one silent retry, but a
        // refusal from the server is respected instead of hammered.
        const destructive = ["restart", "clear_guests", "clear_event"].includes(action);
        const result = await withRetry(() => act({ data: { action, value, ...(destructive ? { confirm: "LIVE" } : {}) } }));
        if (result?.ok === false) {
          toast.error(
            result.reason === "no_awards"
              ? "Add questions in Admin first."
              : result.reason === "no_egg"
                ? "No clip is set to “when I press Play Easter egg” for this moment."
                : "That did not work.",
          );
        } else if (result?.pending) {
          toast.info(result.message || "Closing is saved and will resume automatically.");
        } else if (result?.message) {
          toast.success(result.message);
        }
        await refresh();
      } catch (error) {
        // Say what actually happened instead of a blanket "no answer", so a busy
        // server and a signed-out browser are told apart.
        toast.error(failureText(error, action === "restart" ? "Restart" : "That tap"));
      } finally {
        setBusy("");
      }
    },
    [act, refresh],
  );

  // The pushed record is always the newest thing the server has written.
  const state = pushed || summary?.state;
  const auto = settings?.mode === "timer";

  /* Auto mode: the host page advances the ceremony on the saved timings. */
  useEffect(() => {
    if (!state || !settings || !auto || state.paused || state.showKind !== "live") return;
    if (busy || summary?.closing) return;
    if (Date.now() - firing.current < 4000) return;
    const elapsed = phaseElapsedMs(state, now + offset.current);
    const total = phaseSeconds(settings, state.phase) * 1000;

    if (state.phase === "question" && elapsed >= total && state.votingStatus !== "waiting") {
      if (state.votingMode === "live" || state.votingStatus === "open") {
        // Closing live voting also tallies and reveals, so the timer needs one tap.
        firing.current = Date.now();
        run("close_voting");
      } else if (state.votingStatus === "closed") {
        firing.current = Date.now();
        run("reveal");
      }
    } else if (state.phase === "results" && elapsed >= total) {
      firing.current = Date.now();
      run("next");
    }
  }, [state, settings, auto, busy, now, run, summary?.closing]);

  // Two missed polls still counts as live: a slow answer is not a lost connection.
  const connected = Date.now() - lastOk < 12000;
  const counts = summary?.counts || { joined: 0, complete: 0, current: 0 };
  const lineup = summary?.lineup || [];
  const index = state?.index || 0;
  const current = lineup[Math.min(index, Math.max(0, lineup.length - 1))];

  return (
    <main className="min-h-screen bg-[#08130f] px-4 pb-16 pt-4 text-[#f7efdd]">
      <div className="mx-auto max-w-2xl">
        <header className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.28em] text-[#c9a45f]">Next Gen Xmas Party</p>
            <h1 className="font-heading text-xl">Host controls</h1>
          </div>
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.14em]">
            <span
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                connected ? "bg-emerald-400/15 text-emerald-300" : "bg-red-400/15 text-red-300"
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              {connected ? "Live" : "Reconnecting"}
            </span>
          </div>
        </header>

        <HostPreview
          state={state}
          settings={settings}
          presence={summary?.presence || null}
          now={now}
          offsetMs={offset.current}
          votes={counts.current ?? 0}
          voters={counts.active ?? 0}
          votingClosesAt={summary?.votingClosesAt || 0}
        />

        <HostRemote state={state} busy={!!busy || !!summary?.closing} onAction={run} />
        {summary?.closing ? <p className="mt-3 text-sm text-muted-foreground" role="status">Closing is saved. Results will appear when persistence resumes; this question is not lost.</p> : null}

        <section className="mt-4 grid grid-cols-2 gap-2 text-xs">
          <Chip label="Joining" value={state?.joiningOpen ? "Open" : "Closed"} good={state?.joiningOpen} />
          <Chip
            label="Voting"
            value={state?.votingStatus === "open" ? "Open" : state?.votingStatus === "closed" ? "Closed" : "Not open"}
            good={state?.votingStatus === "open"}
          />
          <Chip
            label="Guests here now"
            value={String(counts.active ?? 0)}
            good={(counts.active ?? 0) > 0}
          />
          <Chip
            label={state?.votingMode === "pre" ? "Ballots in" : "Votes this question"}
            value={
              state?.votingMode === "pre"
                ? `${counts.complete ?? 0} / ${counts.active ?? 0}`
                : `${counts.current ?? 0} / ${counts.active ?? 0}`
            }
          />
          <Chip label="Joined in total" value={String(counts.joined)} />
          <Chip
            label="Music"
            value={
              state?.musicStopped
                ? "Stopped"
                : state?.musicPaused
                  ? "Paused"
                  : state?.musicMuted
                    ? "Muted"
                    : "Playing"
            }
            good={!state?.musicMuted && !state?.musicPaused && !state?.musicStopped}
          />
        </section>

        <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-white/40">Now</p>
          <p className="mt-1 text-sm leading-snug">
            {state?.showKind === "live"
              ? `${index + 1} of ${lineup.length}: ${current?.question || "No question"}`
              : "Waiting on the welcome screen"}
          </p>
          <p className="mt-1 text-[11px] text-white/40">
            {state?.showKind === "live"
              ? `${state.phase === "results" ? "Results reveal" : "Question"} · ${
                  state.paused ? "paused" : auto ? "auto" : "manual"
                }`
              : auto
                ? "Auto mode drives the show once you start it"
                : "Manual mode: you press each step"}
          </p>
        </section>

        <section className="mt-4 space-y-2">
          {state?.votingMode === "pre" && state?.votingStatus === "closed" ? (
            <button
              type="button"
              onClick={() => run("reveal")}
              disabled={!!busy}
              className={`${BTN} ${GOLD} w-full`}
            >
              Reveal these results
            </button>
          ) : null}

          <MasterMusicControl state={state} onChanged={refresh} />

          <button
            type="button"
            onClick={() => run("restart")}
            disabled={!!busy}
            className={`${BTN} mt-2 w-full ${SOFT}`}
          >
            Restart game
          </button>
        </section>

        <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-white/40">Guest access</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => run("set_joining", !state?.joiningOpen)}
              disabled={!!busy}
              className={`${BTN} ${SOFT}`}
            >
              {state?.joiningOpen ? "Close new joins" : "Allow new joins"}
            </button>
            <button
              type="button"
              onClick={() => run("set_voting_mode", state?.votingMode === "pre" ? "live" : "pre")}
              disabled={!!busy}
              className={`${BTN} ${SOFT}`}
            >
              Use {state?.votingMode === "pre" ? "live voting" : "pre-voting"}
            </button>
            <button
              type="button"
              onClick={() => run("set_welcome_messages", !state?.welcomeMessages)}
              disabled={!!busy}
              className={`${BTN} ${SOFT}`}
            >
              Welcome messages: {state?.welcomeMessages ? "on" : "off"}
            </button>
            <Link to="/admin" className={`${BTN} ${SOFT} text-center`}>
              Admin
            </Link>
          </div>
        </section>

        <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] uppercase tracking-[0.2em] text-white/40">
              Guests here now ({counts.active ?? 0}) · {counts.joined} joined
            </p>
            <div className="flex items-center gap-2">
              <p className="text-[10px] uppercase tracking-[0.14em] text-white/30">
                Names only, never votes
              </p>
              {counts.joined ? (
                <button
                  type="button"
                  onClick={() => run("clear_guests")}
                  disabled={!!busy}
                  className="rounded-full border border-white/15 px-2.5 py-1 text-[9px] uppercase tracking-[0.14em] text-white/45 transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
                >
                  Clear all
                </button>
              ) : null}
            </div>
          </div>
          <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
            {(summary?.participants || []).length ? (
              summary.participants.map((person) => (
                <div
                  key={person.id}
                  className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: person.active ? "#6ee7b7" : "rgba(255,255,255,0.25)" }}
                    />
                    <span className="truncate">{person.name}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-[10px] uppercase tracking-[0.14em] text-white/40">
                      {person.status === "submitted"
                        ? "Submitted"
                        : person.status === "draft"
                          ? "In progress"
                          : "Not started"}
                    </span>
                    <button
                      type="button"
                      onClick={() => run("remove_guest", person.id)}
                      disabled={!!busy}
                      aria-label={`Remove ${person.name}`}
                      title="Remove this guest"
                      className="rounded-full p-1 text-white/25 transition hover:bg-red-400/10 hover:text-red-300 disabled:opacity-40"
                    >
                      <X size={13} />
                    </button>
                  </span>
                </div>
              ))
            ) : (
              <p className="py-3 text-center text-xs text-white/35">No one has joined yet.</p>
            )}
          </div>
        </section>

        <p className="mt-5 text-center text-[11px] text-white/30">
          Keep this page open on your phone.{" "}
          <Link to="/projector" target="_blank" className="underline">
            Projector
          </Link>
        </p>
      </div>
    </main>
  );
}

function Chip({ label, value, good }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
      <p className="text-[9px] uppercase tracking-[0.16em] text-white/35">{label}</p>
      <p
        className={`mt-0.5 text-sm ${
          good === undefined ? "text-white/80" : good ? "text-emerald-300" : "text-amber-300"
        }`}
      >
        {value}
      </p>
    </div>
  );
}