import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import HeroMedia from "@/components/event/HeroMedia";
import BallotFlow from "@/components/guest/BallotFlow";
import JoinForm from "@/components/guest/JoinForm";
import LiveVote from "@/components/guest/LiveVote";
import { fontStack } from "@/lib/eventSettings";
import { getGuestContext, joinEvent, submitBallot } from "@/lib/show-fns";

const KEY_STORE = "ngx-ballot";
const NAME_STORE = "ngx-name";

export default function GuestApp({ settings }) {
  const loadContext = useServerFn(getGuestContext);
  const joinFn = useServerFn(joinEvent);
  const submitFn = useServerFn(submitBallot);

  const [context, setContext] = useState(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const keyRef = useRef("");

  const refresh = useCallback(async () => {
    const key = keyRef.current;
    if (!key) return;
    try {
      const result = await loadContext({ data: { browser_key: key } });
      setContext(result);
      setError("");
    } catch {
      setError("We lost the party. Check your signal and try again.");
    } finally {
      setReady(true);
    }
  }, [loadContext]);

  useEffect(() => {
    let key = "";
    try {
      key = window.localStorage.getItem(KEY_STORE) || "";
      if (!key) {
        key = `ballot-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
        window.localStorage.setItem(KEY_STORE, key);
      }
    } catch {
      key = `ballot-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    }
    keyRef.current = key;
    refresh();
  }, [refresh]);

  useEffect(() => {
    const id = window.setInterval(refresh, 4000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const join = async (name) => {
    setBusy(true);
    setError("");
    try {
      const result = await joinFn({ data: { browser_key: keyRef.current, display_name: name } });
      if (!result.ok) {
        setError(
          result.reason === "closed"
            ? "The host has closed new guests for now."
            : "We could not add you. Try again.",
        );
        return;
      }
      try {
        window.localStorage.setItem(NAME_STORE, name);
      } catch {
        // storage can be blocked
      }
      await refresh();
    } catch {
      setError("We could not reach the party. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const vote = async (nomineeId) => {
    const award = context?.currentAward;
    if (!award) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await submitFn({
        data: {
          browser_key: keyRef.current,
          picks: [{ award_id: award.uid, nominee_id: nomineeId }],
        },
      });
      if (!result.ok) {
        setNotice(
          result.reason === "closed" ? "Voting just closed." : "That vote did not save. Tap again.",
        );
      }
      await refresh();
    } catch {
      setNotice("That vote did not save. Tap again.");
    } finally {
      setBusy(false);
    }
  };

  const pick = async (awardId, nomineeId) => {
    setContext((current) =>
      current ? { ...current, myPicks: { ...current.myPicks, [awardId]: nomineeId } } : current,
    );
    setNotice("");
    setBusy(true);
    try {
      await submitFn({
        data: {
          browser_key: keyRef.current,
          picks: [{ award_id: awardId, nominee_id: nomineeId }],
          final: false,
        },
      });
    } catch {
      setNotice("That answer did not save. Tap it again.");
    } finally {
      setBusy(false);
    }
  };

  const finishBallot = async () => {
    setBusy(true);
    setNotice("");
    try {
      const picks = Object.entries(context?.myPicks || {}).map(([award_id, nominee_id]) => ({
        award_id,
        nominee_id,
      }));
      const result = await submitFn({
        data: { browser_key: keyRef.current, picks, final: true },
      });
      if (!result.ok) {
        setNotice(result.reason === "closed" ? "Pre-voting has closed." : "Nothing picked yet.");
      }
      await refresh();
    } catch {
      setNotice("Your ballot did not send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const accent = settings?.accent_color || "#c9a45f";
  const color = settings?.text_color || "#f7efdd";
  const font = fontStack(settings?.font_family);
  const style = { accent, color, font };

  const body = () => {
    if (!ready && !context) return <p className="text-sm opacity-60">Opening your ballot…</p>;

    if (!context) {
      return (
        <div>
          <p className="text-sm opacity-80">{error || "We could not open the ballot."}</p>
          <button
            type="button"
            onClick={refresh}
            className="mt-5 rounded-full px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em]"
            style={{ background: accent, color: "#12241b" }}
          >
            Try again
          </button>
        </div>
      );
    }

    if (!context.joined) {
      return (
        <JoinForm
          joiningOpen={context.joiningOpen}
          busy={busy}
          error={error}
          onJoin={join}
          {...style}
        />
      );
    }

    if (context.votingMode === "pre") {
      if (context.votingStatus === "open") {
        return (
          <BallotFlow
            awards={context.awards}
            myPicks={context.myPicks}
            status={context.ballotStatus}
            busy={busy}
            onPick={pick}
            onSubmit={finishBallot}
            {...style}
          />
        );
      }
      return (
        <Waiting
          accent={accent}
          color={color}
          font={font}
          name={context.name}
          title={context.votingStatus === "closed" ? "Pre-voting is closed" : "You’re in"}
          message={
            context.votingStatus === "closed"
              ? "Thanks for voting. Winners are revealed on the big screen one question at a time."
              : "Keep this page open. Your ballot appears here the moment the host opens pre-voting."
          }
        />
      );
    }

    if (context.votingStatus === "open" && context.currentAward) {
      return (
        <div>
          <LiveVote
            award={context.currentAward}
            myPick={context.myPick}
            busy={busy}
            onVote={vote}
            {...style}
          />
        </div>
      );
    }

    return (
      <Waiting
        accent={accent}
        color={color}
        font={font}
        name={context.name}
        title={context.votingStatus === "closed" ? "Voting is closed" : "You’re in"}
        message={
          context.votingStatus === "closed"
            ? "Watch the big screen for the results."
            : "Keep this page open. The next question appears here the moment the host opens it."
        }
      />
    );
  };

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
            "linear-gradient(180deg, rgba(5,14,10,0.8) 0%, rgba(5,14,10,0.6) 42%, rgba(5,14,10,0.94) 100%)",
        }}
      />

      <div className="relative z-10 flex min-h-screen items-center justify-center px-5 py-12">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0a1a13]/85 px-6 py-9 text-center backdrop-blur-sm">
          <Eyebrow accent={accent} />
          {body()}
          {context && (error || notice) ? (
            <p className="mt-4 text-xs text-amber-300">{error || notice}</p>
          ) : null}
          {context?.joined ? (
            <p className="mt-7 text-[10px] uppercase tracking-[0.24em] opacity-35">
              {context.name} · Next Gen Xmas Party
            </p>
          ) : null}
        </div>
      </div>
    </main>
  );
}

function Waiting({ accent, color, font, name, title, message }) {
  return (
    <div style={{ fontFamily: font, color }}>
      <h1 className="text-3xl font-semibold leading-tight">{title}</h1>
      <p className="mt-3 text-sm opacity-70">{message}</p>
      <span
        className="mt-6 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em]"
        style={{ borderColor: `${accent}66`, color: accent }}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
        {name ? `Joined as ${name}` : "Waiting"}
      </span>
    </div>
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