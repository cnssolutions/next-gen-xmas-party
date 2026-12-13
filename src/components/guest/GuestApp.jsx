import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import HeroMedia from "@/components/event/HeroMedia";
import BallotFlow from "@/components/guest/BallotFlow";
import JoinForm from "@/components/guest/JoinForm";
import JoiningScreen from "@/components/guest/JoiningScreen";
import LiveVote from "@/components/guest/LiveVote";
import WaitingActions from "@/components/guest/WaitingActions";
import useGuestSession from "@/hooks/useGuestSession";
import { retryWithin, withRetry } from "@/lib/retry";
import { fontStack } from "@/lib/eventSettings";
import { renameGuest, submitBallot } from "@/lib/show-fns";

const STATUS_LABEL = {
  connecting: "Connecting…",
  connected: "Connected",
  reconnecting: "Reconnecting…",
  offline: "Offline · retrying",
};

export default function GuestApp({ settings, event = "live" }) {
  const { context, key, status, join, leave, joining, joinError, pendingName, hasLeft, refresh, updateContext } =
    useGuestSession(event);
  const submitFn = useServerFn(submitBallot);
  const renameFn = useServerFn(renameGuest);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  // The screen's newest context, so a retry can tell whether its question is still
  // the one on air without waiting for a re-render.
  const liveRef = useRef(context);
  useEffect(() => {
    liveRef.current = context;
  }, [context]);

  const vote = async (nomineeId) => {
    const award = context?.currentAward;
    if (!award) return;
    // The question stays votable on the server for its own window, so a tap keeps
    // trying for as long as that window is open instead of giving up after three
    // quick tries. Every attempt sends the identical pick, a vote for a question
    // that has moved on is never sent again, and a real refusal is never retried.
    const closesAt = Number(context?.votingClosesAt) || 0;
    const budgetMs = closesAt
      ? Math.min(25000, Math.max(6000, closesAt - Date.now() + 1500))
      : 20000;
    setBusy(true);
    setNotice("");
    try {
      const result = await retryWithin(
        () =>
          submitFn({
            data: {
              browser_key: key,
              picks: [{ award_id: award.uid, nominee_id: nomineeId }],
              run_id: context?.runId,
              event,
            },
          }),
        {
          budgetMs,
          base: 700,
          shouldStop: () => {
            const now = liveRef.current;
            // A guest who left stops trying at once; nothing more is sent for them.
            return (
              hasLeft() || !now || now.votingStatus !== "open" || now.currentAward?.uid !== award.uid
            );
          },
        },
      );
      if (!result.ok) {
        setNotice(
          result.pending ? "Your vote is waiting to be saved. Keep this page open; another tap will not count twice." : result.reason === "closed" ? "Voting just closed." : "That vote did not save. Tap again.",
        );
      } else {
        // The answer is in: the confirmation is drawn from the server's own reply,
        // with no follow-up read behind it.
        updateContext((current) =>
          current
            ? {
                ...current,
                myPick: result.myPicks?.[award.uid] || nomineeId,
                myPicks: { ...current.myPicks, ...(result.myPicks || { [award.uid]: nomineeId }) },
                ballotStatus: "submitted",
              }
            : current,
        );
      }
    } catch {
      setNotice("That vote did not save. Tap again.");
    } finally {
      setBusy(false);
    }
  };

  const pick = async (awardId, nomineeId) => {
    updateContext((current) =>
      current ? { ...current, myPicks: { ...current.myPicks, [awardId]: nomineeId } } : current,
    );
    setNotice("");
    setBusy(true);
    try {
      await withRetry(() =>
        submitFn({
          data: {
            browser_key: key,
            picks: [{ award_id: awardId, nominee_id: nomineeId }],
            final: false,
            event,
          },
        }),
      );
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
      const result = await retryWithin(
        () => submitFn({ data: { browser_key: key, picks, final: true, event } }),
        { budgetMs: 20000, base: 700 },
      );
      if (!result.ok) {
        setNotice(result.reason === "closed" ? "Pre-voting has closed." : "Nothing picked yet.");
      } else {
        updateContext((current) => (current ? { ...current, ballotStatus: "submitted" } : current));
      }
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

  const rename = async (next) => {
    setBusy(true);
    setNotice("");
    try {
      const result = await renameFn({ data: { browser_key: key, display_name: next, event } });
      if (result?.context) {
        updateContext(result.context);
        return true;
      }
      setNotice("That name did not save. Try again.");
      return false;
    } catch {
      setNotice("That name did not save. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Name changes and leaving are only offered before the ceremony starts.
  const actions = context && !context.started ? (
    <WaitingActions
      name={context.name}
      accent={accent}
      busy={busy}
      onRename={rename}
      onLeave={leave}
    />
  ) : null;

  const body = () => {
    if (!context) {
      if (status === "connecting") {
        return (
          <p className="text-sm opacity-60" data-testid="guest-connecting">
            Opening your ballot…
          </p>
        );
      }
      return (
        // Cream on the dark card, so this screen is readable instead of a
        // near-black heading on a near-black panel.
        <div style={{ fontFamily: font, color }}>
          <h1 className="text-2xl font-semibold">
            {status === "offline" ? "No connection yet" : "One moment…"}
          </h1>
          <p className="mt-2 text-sm opacity-70">
            {status === "offline"
              ? "We could not reach the party. Check your signal and tap Retry."
              : "We are trying to reach the party again."}
          </p>
          <button
            type="button"
            onClick={refresh}
            data-testid="guest-retry"
            className="mt-5 rounded-full px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em]"
            style={{ background: accent, color: "#12241b" }}
          >
            Retry
          </button>
        </div>
      );
    }

    if (!context.joined) {
      // From the first tap until the room confirms it: one screen, and no second
      // press while a busy window clears.
      if (joining) return <JoiningScreen name={pendingName} {...style} />;
      return (
        <JoinForm
          joiningOpen={context.joiningOpen}
          busy={joining}
          error={joinError}
          status={status}
          initialName={pendingName}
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
          actions={actions}
          title={context.votingStatus === "closed" ? "Pre-voting is closed" : `You’re in, ${context.name}!`}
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
        actions={actions}
        title={context.votingStatus === "closed" ? "Voting is closed" : `You’re in, ${context.name}!`}
        message={
          context.votingStatus === "closed"
            ? "Watch the big screen for the results."
            : "Keep this page open. The next question appears here the moment the host opens it."
        }
      />
    );
  };

  return (
    <main
      className="relative flex min-h-screen w-full flex-col overflow-hidden bg-[#07120e]"
      data-testid="guest-app"
      data-event={event}
    >
      {/* Phones keep the whole scene, sign included, at the top and centre the
          card on the fireplace below it. Wider screens fill the page with it. */}
      <div className="relative aspect-video w-full shrink-0 md:absolute md:inset-0 md:aspect-auto md:h-full">
        <HeroMedia
          videoUrl={settings?.video_url}
          posterUrl={settings?.poster_url}
          className="absolute inset-0 h-full w-full"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(5,14,10,0.45) 0%, rgba(5,14,10,0.3) 46%, rgba(7,18,14,0.98) 100%)",
          }}
        />
      </div>

      <div className="relative z-10 flex flex-1 items-center justify-center px-5 py-8">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0a1a13]/85 px-6 py-9 text-center backdrop-blur-sm">
          <Eyebrow accent={accent} />
          {body()}
          {notice ? (
            <p className="mt-4 text-xs text-amber-300" data-testid="guest-notice">
              {notice}
            </p>
          ) : null}
          {/* Never claim a connection the screen does not have. */}
          <StatusPill
            status={!context && status === "connected" ? "connecting" : status}
            accent={accent}
          />
        </div>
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

function StatusPill({ status, accent }) {
  const offline = status === "offline";
  const working = status === "connecting" || status === "reconnecting";
  return (
    <p
      className="mt-6 flex items-center justify-center gap-2 text-[10px] uppercase tracking-[0.2em]"
      style={{ color: offline ? "#f0a5a5" : working ? accent : "rgba(255,255,255,0.35)" }}
      data-testid="guest-status"
      data-status={status}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: offline ? "#f0a5a5" : working ? accent : "#6ee7b7" }}
      />
      {STATUS_LABEL[status] || "Connected"}
    </p>
  );
}

function Waiting({ accent, color, font, name, title, message, actions }) {
  return (
    <div style={{ fontFamily: font, color }} data-testid="guest-waiting">
      <h1 className="text-3xl font-semibold leading-tight" data-testid="guest-waiting-title">
        {title}
      </h1>
      <p className="mt-3 text-sm opacity-70">{message}</p>
      <span
        className="mt-6 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em]"
        style={{ borderColor: `${accent}66`, color: accent }}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
        {name ? `Joined as ${name}` : "Waiting"}
      </span>
      {actions}
    </div>
  );
}