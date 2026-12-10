import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { base44 } from "@/api/base44Client";
import { deviceKey, leaveNow } from "@/lib/presence";
import { withRetry } from "@/lib/retry";
import { getGuestContext, joinEvent, presenceBeat } from "@/lib/show-fns";

/** How often a device says "still here". Jittered per device, so no bursts. */
const BEAT_MS = 18000;
/**
 * How often the screen asks what the show is doing. A host tap usually lands
 * through the live subscription first; this clock is the safety net for phones
 * whose socket never connected, so it stays short enough that a new question
 * appears on its own within a couple of seconds. Every read behind it is
 * cached on the server, so a shorter clock costs the database nothing.
 */
const POLL_MS = 2500;

/**
 * The guest connection. One live subscription carries show changes, a cheap
 * heartbeat keeps presence fresh, and a full sync only runs when something
 * actually changed. Failures back off instead of hammering the server, and the
 * last good screen stays on display while it recovers.
 */
export default function useGuestSession() {
  const syncFn = useServerFn(getGuestContext);
  const beatFn = useServerFn(presenceBeat);
  const joinFn = useServerFn(joinEvent);

  const [context, setContext] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [joinError, setJoinError] = useState("");
  const [joining, setJoining] = useState(false);

  const keyRef = useRef("");
  const joinedRef = useRef(false);
  const failsRef = useRef(0);
  const lastSyncRef = useRef(0);
  const aliveRef = useRef(true);
  const syncTimer = useRef(null);
  const inFlight = useRef(false);
  const queued = useRef(false);
  const startedAt = useRef(0);
  const syncRef = useRef(() => Promise.resolve());

  const sync = useCallback(
    async (fresh = false) => {
      const key = keyRef.current;
      if (!key) return;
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
      try {
        const result = await withRetry(() => syncFn({ data: { browser_key: key, fresh } }));
        if (!aliveRef.current) return;
        failsRef.current = 0;
        lastSyncRef.current = Date.now();
        // The server answers with this guest's real row, looking it up directly when
        // the shared list is a moment behind, so the screen always follows it.
        if (result) {
          joinedRef.current = !!result.joined;
          setContext(result);
        }
        setStatus("connected");
      } catch {
        if (!aliveRef.current) return;
        failsRef.current += 1;
        // One missed poll keeps the last good screen and still reads as connected;
        // only a run of failures is worth telling the guest about.
        if (failsRef.current > 3) setStatus("offline");
        else if (failsRef.current > 1) setStatus("reconnecting");
      } finally {
        inFlight.current = false;
        if (queued.current && aliveRef.current) {
          queued.current = false;
          syncRef.current(true);
        }
      }
    },
    [syncFn],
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
    const key = deviceKey();
    keyRef.current = key;
    syncRef.current();

    // Nothing is sent on the way out. A phone fires the same "page is closing"
    // event when the screen locks or another app is opened, and dropping the
    // guest then would ask a guest who is still at the party to type their name
    // again. The heartbeat window covers real departures, and Leave is the only
    // deliberate goodbye.

    let unsubscribe = () => {};
    try {
      unsubscribe = base44.entities.ShowState.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.key !== "live") return;
        // A restart or a new question lands on the phone almost at once, and the
        // read behind it skips the server's short cache so it is never stale.
        syncSoon(80 + Math.random() * 170, true);
      });
    } catch {
      // the heartbeat's safety refresh still covers it
    }

    const beat = window.setInterval(() => {
      if (!keyRef.current) return;
      if (joinedRef.current) {
        beatFn({ data: { browser_key: keyRef.current } }).catch(() => {});
      }
    }, BEAT_MS + Math.random() * 5000);

    // The show lives on the server, so the screen asks for it on a short clock:
    // a host action reaches every phone in a second or two, never minutes.
    const poll = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      syncRef.current();
    }, POLL_MS + Math.random() * 500);

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Coming back to the page always re-reads, so a phone never shows a stale
      // screen until someone tells the guest to reload.
      if (Date.now() - lastSyncRef.current > 4000) syncSoon(250);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      aliveRef.current = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(beat);
      window.clearInterval(poll);
      if (syncTimer.current) window.clearTimeout(syncTimer.current);
      unsubscribe();
    };
  }, [beatFn, syncSoon]);

  const join = useCallback(
    async (name) => {
      const key = keyRef.current;
      if (!key) return false;
      setJoining(true);
      setJoinError("");
      try {
        const result = await joinFn({ data: { browser_key: key, display_name: name } });
        if (!result?.ok) {
          setJoinError(
            result?.reason === "closed"
              ? "The host has closed new guests for now."
              : "We could not add you yet. Tap Retry.",
          );
          setStatus("connected");
          return false;
        }
        joinedRef.current = true;
        if (result.context) {
          setContext(result.context);
          lastSyncRef.current = Date.now();
        } else {
          syncRef.current();
        }
        failsRef.current = 0;
        setStatus("connected");
        return true;
      } catch {
        setJoinError("We could not reach the party. Check your signal, then tap Retry.");
        setStatus("offline");
        return false;
      } finally {
        setJoining(false);
      }
    },
    [joinFn],
  );

  /** Leave the party: out of the count now, back to the join form. */
  const leave = useCallback(async () => {
    const key = keyRef.current;
    joinedRef.current = false;
    setContext(null);
    setJoinError("");
    setStatus("connected");
    await leaveNow(key);
  }, []);

  return {
    context,
    key: keyRef.current,
    status,
    join,
    leave,
    joining,
    joinError,
    refresh: () => sync(),
    updateContext: setContext,
  };
}