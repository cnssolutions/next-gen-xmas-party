import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import GuestPicker from "@/components/loadtest/GuestPicker";
import RunProgress from "@/components/loadtest/RunProgress";
import useLoadTest from "@/hooks/useLoadTest";
import { checkTestLink, linkLoadTestAction } from "@/lib/test-fns";

const BTN =
  "rounded-xl px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition disabled:opacity-40";
const SOFT =
  "rounded-xl border border-white/15 px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-white/70 transition hover:text-white disabled:opacity-40";

export const Route = createFileRoute("/load-test-link/$token")({
  head: () => ({
    meta: [
      { title: "Load test | Next Gen Xmas Party" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TesterPage,
});

/** The page a shared test link opens. No account needed, only the token. */
function TesterPage() {
  const { token } = Route.useParams();
  const check = useServerFn(checkTestLink);
  const act = useServerFn(linkLoadTestAction);

  const [info, setInfo] = useState(null);
  const call = useCallback((payload) => act({ data: { token, ...payload.data } }), [act, token]);
  const { count, setCount, snap, running, start, stop } = useLoadTest(call);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      check({ data: { token } })
        .then((result) => {
          if (alive) setInfo(result);
        })
        .catch(() => {
          if (alive) setInfo({ valid: false, enabled: false });
        });
    };
    refresh();
    const id = window.setInterval(refresh, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [check, token]);

  const ready = !!info?.valid && !!info?.enabled;

  return (
    <main className="min-h-screen bg-[#0a1712] px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <p className="text-[10px] uppercase tracking-[0.26em] text-[#c9a45f]">Next Gen Xmas Party</p>
        <h1 className="mt-1 font-heading text-2xl text-[#f7efdd]">Browser load test</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/40">
          This page opens virtual guests on the isolated test event. They join, sync and vote through
          the same calls a real phone uses, so the run measures the real thing.
        </p>

        {!info ? (
          <p className="mt-8 text-sm text-white/40">Checking this link…</p>
        ) : !info.valid ? (
          <Notice
            title="This link does not work"
            body="It has expired or was replaced. Ask the host for a new one."
          />
        ) : !info.enabled ? (
          <Notice
            title="The host has not switched the simulation on"
            body="This page checks every few seconds and unlocks on its own once the host enables it."
          />
        ) : (
          <div className="mt-6 space-y-4 rounded-2xl border border-white/10 bg-white/[0.035] p-5 sm:p-6">
            <GuestPicker value={count} onChange={setCount} disabled={running} />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={start}
                disabled={running}
                className={`${BTN} bg-[#c9a45f] text-[#12241b]`}
              >
                {running ? "Running…" : `Start ${count} guests`}
              </button>
              <button type="button" onClick={stop} disabled={!running} className={SOFT}>
                Stop this run
              </button>
            </div>
            <RunProgress snap={snap} server={null} />
          </div>
        )}

        {info?.valid && info?.expiresAt ? (
          <p className="mt-6 text-[11px] text-white/25">
            This link stops working on {new Date(info.expiresAt).toLocaleString("en-US")}.
          </p>
        ) : null}
      </div>
    </main>
  );
}

function Notice({ title, body }) {
  return (
    <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.035] p-6">
      <h2 className="font-heading text-lg text-[#f7efdd]">{title}</h2>
      <p className="mt-1.5 text-sm text-white/40">{body}</p>
    </div>
  );
}