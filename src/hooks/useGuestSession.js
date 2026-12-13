import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { base44 } from "@/api/base44Client";
import { clearLeft, deviceKey, leaveNow, markLeft, wasLeft } from "@/lib/presence";
import { joinUntilConfirmed, withRetry } from "@/lib/retry";
import { screenFromRecord } from "@/lib/guestScreen";
import { getGuestContext, joinEvent, presenceBeat, reportGuestIssue } from "@/lib/show-fns";

/** How often a device says "still here". Jittered per device, so no bursts. */
const BEAT_MS = 18000;
/**
 * How often the screen asks the server anything at all.
 *
 * It normally never needs to: the show state arrives over the live socket and
 * the phone draws the next question, the closed vote or a restart from that one
 * record. This clock is only the safety net for a phone whose socket never
 * connected, so it is deliberately slow — a room of 75 phones on this interval
 * costs about two calls a second between them, and no extra database reads.
 */
const POLL_MS = 40000;

/**
 * The guest connection. One live subscription carries show changes, a cheap
 * heartbeat keeps presence fresh, and a full sync only runs when something
 * actually changed. Failures back off instead of hammering the server, and the
 * last good screen stays on display while it recovers.
 *
 * `event` is "live" for the party and "test" for the isolated test event, which
 * runs this exact code on its own rows.
 */
export default function useGuestSession(event = "live") {
  const syncFn = useServerFn(getGuestContext);
  const beatFn = useServerFn(presenceBeat);
  const joinFn = useServerFn(joinEvent);
  const issueFn = useServerFn(reportGuestIssue);

  const [context, setContext] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [joinError, setJoinError] = useState("");
  const [joining, setJoining] = useState(false);
  // Kept outside the form, so the name survives every retry and a return to it.
  const [pendingName, setPendingName] = useState("");

  const keyRef = useRef("");
  const joinedRef = useRef(false);
  const runIdRef = useRef("");
  const failsRef = useRef(0);
  const reportedRef = useRef(false);
  const lastSyncRef = useRef(0);
  const offsetRef = useRef(0);
  const aliveRef = useRef(true);
  const syncTimer = useRef(null);
  const inFlight = useRef(false);
  const queued = useRef(false);
  const startedAt = useRef(0);
  const syncRef = useRef(() => Promise.resolve());
  // One join loop at a time, and the name it is joining with.
  const joinLoop = useRef(false);
  const nameRef = useRef("");
  // A departure the guest chose, and a counter that invalidates any reply that
  // was already in the air when it happened.
  const leftRef = useRef(false);
  const epochRef = useRef(0);

  const sync = useCallback(
    async (fresh = false, allowWhileLeft = false) => {
      const key = keyRef.current;
      if (!key) return;
      // A guest who left on purpose stays on the name screen: no polls, no
      // retries, nothing that could pull them back into the party. The one
      // exception is the single read that rebuilds that screen after a refresh.
      if (leftRef.current && !allowWhileLeft) return;
      // A request that never answers on a bad phone signal must not lock the
      // screen for good: after a few seconds the next poll is allowed through.
      if (inFlight.current && Date.now() - startedAt.current < 9000) {
        // A change that lands mid-request is remembered instead of dropped, so a
        // host tap can never wait for the next poll.
        queued.current = true;
        return;
      }
      inFlight.current = true;
      startedAt.current = Date.now();
      // Anything that answers after the guest left is dropped, not drawn.
      const epoch = epochRef.current;
      try {
        const result = await withRetry(() =>
          syncFn({
            data: {
              browser_key: key,
              fresh,
              // A phone that believes it has joined asks the server to look for
              // its own row if the room's shared list has not caught up yet.
              hint: joinedRef.current,
              event,
            },
          }),
        );
        if (!aliveRef.current || epoch !== epochRef.current) return;
        failsRef.current = 0;
        reportedRef.current = false;
        lastSyncRef.current = Date.now();
        // The server answers with this guest's real row, looking it up directly
        // when the shared list is a moment behind, so the screen always follows it.
        if (result) {
          // The server keeps a departed guest's row and their votes, so it still
          // calls that device joined. Only a deliberate join may say otherwise.
          const joined = !!result.joined && !leftRef.current;
          joinedRef.current = joined;
          // The room's clock, so the phone closes a question's vote at the same
          // instant the server does instead of waiting for a read.
          if (Number.isFinite(result.serverNow)) {
            offsetRef.current = result.serverNow - Date.now();
          }
          const newRun = runIdRef.current && result.runId !== runIdRef.current;
          runIdRef.current = result.runId || "";
          setContext(current => current && !newRun ? { ...result, joined, myPicks: { ...current.myPicks, ...result.myPicks }, myPick: result.currentAward ? result.myPick || current.myPicks?.[result.currentAward.uid] || "" : "" } : { ...result, joined });
        }
        setStatus("connected");
      } catch {
        if (!aliveRef.current || epoch !== epochRef.current) return;
        failsRef.current += 1;
        // One missed poll keeps the last good screen and still reads as connected;
        // only a run of failures is worth telling the guest about.
        if (failsRef.current > 3) setStatus("offline");
        else if (failsRef.current > 1) setStatus("reconnecting");
        // The test event's diagnostics count phones that lost the connection.
        if (failsRef.current === 3 && !reportedRef.current) {
          reportedRef.current = true;
          issueFn({ data: { event } }).catch(() => {});
        }
      } finally {
        inFlight.current = false;
        if (queued.current && aliveRef.current) {
          queued.current = false;
          syncRef.current(true);
        }
      }
    },
    [syncFn, issueFn, event],
  );

  syncRef.current = sync;

  /** Coalesces bursts, and spreads the room out with a little jitter. */
  const syncSoon = useCallback((delay, fresh = false) => {
    if (syncTimer.current) window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      syncTimer.current = null;
      syncRef.current(fresh);
    }, delay);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    // A device that left on purpose opens on the name screen, even after a
    // refresh: one read rebuilds that screen, and nothing joins on its own.
    leftRef.current = wasLeft();
    const key = deviceKey();
    keyRef.current = key;
    syncRef.current(false, leftRef.current);

    // Nothing is sent on the way out. A phone fires the same "page is closing"
    // event when the screen locks or another app is opened, and dropping the
    // guest then would ask a guest who is still at the party to type their name
    // again. The heartbeat window covers real departures, and Leave is the only
    // deliberate goodbye.

    let unsubscribe = () => {};
    const key_wanted = event === "test" ? "test" : "live";
    try {
      unsubscribe = base44.entities.ShowState.subscribe((pushed) => {
        if (!pushed?.data || pushed.type === "delete") return;
        if (pushed.data.key !== key_wanted) return;
        // The record that just arrived is the whole answer: the screen redraws
        // from it — new question, closed vote, restart — without asking the
        // server for anything at all.
        setContext((current) =>
          current ? { ...current, ...screenFromRecord(pushed.data, current) } : current,
        );
      });
    } catch {
      // the slow safety sync still covers a socket that never connected
    }

    const beat = window.setInterval(
      () => {
        if (!keyRef.current) return;
        if (joinedRef.current) {
          beatFn({ data: { browser_key: keyRef.current, event } }).catch(() => {});
        }
      },
      BEAT_MS + Math.random() * 5000,
    );

    // The safety net for a socket that never connected: one slow read, never a
    // clock that a room full of phones all hit at once.
    const poll = window.setInterval(() => {
      if (leftRef.current) return;
      if (document.visibilityState !== "visible") return;
      syncRef.current();
    }, POLL_MS + Math.random() * 600);

    // The question's own timer, run on the phone: a vote window that runs out is
    // shut on screen at the same instant the server shuts it, with no request.
    const clock = window.setInterval(() => {
      setContext((current) => {
        if (!current || current.votingStatus !== "open") return current;
        const closesAt = Number(current.votingClosesAt) || 0;
        if (!closesAt || Date.now() + offsetRef.current < closesAt) return current;
        return { ...current, votingStatus: "closed", currentAward: null };
      });
    }, 2000);

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Coming back to the page always re-reads, so a phone never shows a stale
      // screen until someone tells the guest to reload.
      if (Date.now() - lastSyncRef.current > 20000) syncSoon(250);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      aliveRef.current = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(beat);
      window.clearInterval(poll);
      window.clearInterval(clock);
      if (syncTimer.current) window.clearTimeout(syncTimer.current);
      unsubscribe();
    };
  }, [beatFn, syncSoon, event]);

  const join = useCallback(
    async (name) => {
      const key = keyRef.current;
      // A second tap, or a retry already in flight, must never open a parallel
      // request and turn a busy room into another burst.
      if (!key || joinLoop.current) return false;
      joinLoop.current = true;
      nameRef.current = name;
      setPendingName(name);
      setJoining(true);
      setJoinError("");
      // Anything already in flight belongs to the screen before this attempt.
      epochRef.current += 1;
      const epoch = epochRef.current;
      try {
        // Waited out, not handed back: the guest keeps the connecting screen while
        // a busy window, a deferral or a dropped signal clears.
        const result = await joinUntilConfirmed(
          () => joinFn({ data: { browser_key: key, display_name: nameRef.current, event } }),
          { isCancelled: () => !aliveRef.current },
        );
        if (epoch !== epochRef.current) return false;
        if (!result?.ok) {
          // Only a real refusal is shown to the guest — joining being closed is
          // not something another try can change.
          setJoinError(
            result?.reason === "closed"
              ? "The host has closed new guests for now."
              : "The party is not taking guests right now.",
          );
          setStatus("connected");
          return false;
        }
        // Confirmed by the room, so this device is a guest again and the
        // departure marker goes. The same browser key means the same participant
        // row and the same ballot: no duplicate guest, no duplicate vote.
        leftRef.current = false;
        clearLeft();
        joinedRef.current = true;
        if (result.context) {
          runIdRef.current = result.context.runId || "";
          setContext(result.context);
          lastSyncRef.current = Date.now();
        } else {
          syncRef.current();
        }
        failsRef.current = 0;
        setStatus("connected");
        return true;
      } catch {
        // The loop only ends here when the page went away or the browser is
        // refused outright; the name is kept for the next attempt.
        if (aliveRef.current) {
          setJoinError("We could not add you. Try again in a moment.");
          setStatus("offline");
        }
        return false;
      } finally {
        joinLoop.current = false;
        setJoining(false);
      }
    },
    [joinFn, event],
  );

  /** Leave the party: out of the count now, back to the join form. */
  const leave = useCallback(async () => {
    const key = keyRef.current;
    // Everything running for this guest stops here. The counter invalidates a
    // reply that was already on its way, and the departure marker keeps the
    // timers — and the server's own "still joined" answer — from walking the
    // guest back into the party. Only an explicit join clears it.
    epochRef.current += 1;
    leftRef.current = true;
    markLeft();
    joinedRef.current = false;
    setJoinError("");
    setStatus("connected");
    // Straight back to the name screen, keeping the lineup and the picks already
    // made. The guest's row and every vote they cast stay on the server untouched.
    setContext((current) =>
      current ? { ...current, joined: false, currentAward: null, awards: [] } : current,
    );
    await leaveNow(key, event);
  }, [event]);

  return {
    context,
    key: keyRef.current,
    status,
    join,
    leave,
    joining,
    joinError,
    pendingName,
    // Read live, so an in-flight retry loop stops the instant the guest leaves.
    hasLeft: () => leftRef.current,
    refresh: () => sync(),
    updateContext: setContext,
  };
}