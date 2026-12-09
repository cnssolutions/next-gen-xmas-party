import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { base44 } from "@/api/base44Client";
import HeroMedia from "@/components/event/HeroMedia";
import BallotFlow from "@/components/guest/BallotFlow";
import { fontStack } from "@/lib/eventSettings";
import { newId } from "@/lib/awards";
import { getGuestContext } from "@/lib/show-fns";

const BALLOT_KEY = "ngx-ballot";

export default function GuestApp({ settings }) {
  const loadContext = useServerFn(getGuestContext);
  const [context, setContext] = useState(null);
  const [browserKey, setBrowserKey] = useState("");
  const [error, setError] = useState("");
  const keyRef = useRef("");

  const refresh = useCallback(async () => {
    const current = keyRef.current;
    if (!current) return;
    try {
      const result = await loadContext({ data: { browser_key: current } });
      setContext(result);
      setError("");
    } catch {
      setError("We could not reach the party. Refresh the page to try again.");
    }
  }, [loadContext]);

  useEffect(() => {
    let stored = "";
    try {
      stored = window.localStorage.getItem("ngx-ballot") || "";
    } catch {
      // storage can be blocked
    }
    if (!stored) {
      stored = `ballot-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      try {
        window.localStorage.setItem("ngx-ballot", stored);
      } catch {
        // ignore
      }
    }
    keyRef.current = stored;
    setBrowserKey(stored);
    refresh();
  }, [refresh]);

  useEffect(() => {
    let unsubscribe = () => {};
    try {
      unsubscribe = base44.entities.ShowState.subscribe(() => refresh());
    } catch {
      // live updates are a bonus
    }
    return () => unsubscribe();
  }, [refresh]);

  const accent = settings?.accent_color || "#c9a45f";
  const color = settings?.text_color || "#f7efdd";
  const font = settings?.font_family;

  return (
    <main className="relative min-h-screen w-full overflow-hidden bg-[#07120e]">
      <HeroMedia
        videoUrl={settings?.video_url}
        posterUrl={settings?.poster_url}
        className="absolute inset-0 h-full w-full"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(5,14,10,0.78) 0%, rgba(5,14,10,0.58) 42%, rgba(5,14,10,0.92) 100%)",
        }}
      />

      <div className="relative z-10 flex min-h-screen items-center justify-center px-5 py-12">
        {error ? (
          <Card accent={accent} color={color}>
            <p className="text-sm opacity-75">{error}</p>
          </Card>
        ) : !context || !browserKey ? (
          <Card accent={accent} color={color}>
            <p className="text-sm opacity-60">Opening your ballot…</p>
          </Card>
        ) : context.submitted ? (
          <Card accent={accent} color={color}>
            <Eyebrow accent={accent} />
            <h1 className="text-3xl font-semibold leading-tight">Your ballot is in</h1>
            <p className="mt-3 text-sm opacity-70">
              Thanks for voting. Winners are revealed on the big screen during the ceremony.
            </p>
          </Card>
        ) : context.votingStatus === "open" && context.awards.length ? (
          <Card accent={accent} color={color} wide>
            <Eyebrow accent={accent} />
            <BallotFlow awards={context.awards} browserKey={browserKey} settings={settings} onSubmitted={refresh} />
          </Card>
        ) : (
          <Card accent={accent} color={color}>
            <Eyebrow accent={accent} />
            <h1 className="text-4xl font-semibold leading-tight">{settings?.join_heading}</h1>
            <p className="mt-4 text-base leading-relaxed opacity-75">{settings?.join_message}</p>
            <span
              className="mt-6 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em]"
              style={{ borderColor: `${accent}66`, color: accent }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
              {context.votingStatus === "closed" ? "Voting has closed" : "Waiting for voting to open"}
            </span>
            <p className="mt-4 text-xs opacity-40">
              Keep this page open. The ballot appears here the moment the host opens voting.
            </p>
          </Card>
        )}
      </div>
    </main>
  );
}

function Eyebrow({ accent }) {
  return (
    <div className="mb-5 flex items-center justify-center gap-3">
      <span className="h-px w-8" style={{ background: `${accent}80` }} />
      <span className="text-[10px] uppercase tracking-[0.3em]" style={{ color: accent }}>
        Next Gen Xmas Party
      </span>
      <span className="h-px w-8" style={{ background: `${accent}80` }} />
    </div>
  );
}

function Card({ children, accent, color, wide = false }) {
  return (
    <div
      className={`w-full rounded-3xl border border-white/10 bg-[#0a1a13]/80 px-6 py-10 text-center backdrop-blur-sm ${
        wide ? "max-w-lg" : "max-w-md"
      }`}
      style={{ color }}
    >
      {children}
    </div>
  );
}