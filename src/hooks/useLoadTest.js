import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getGuestContext, joinEvent, presenceBeat, submitBallot } from "@/lib/show-fns";
import { createLoadTest } from "@/lib/loadTestRunner";

/**
 * The browser side of a load test: one runner per page, driving the virtual
 * guests with the guest page's own server calls. The page supplies `call`, the
 * test-show action endpoint (the admin's own, or the one opened by a test link).
 */
export default function useLoadTest(call) {
  const [count, setCount] = useState(50);
  const [mode, setMode] = useState("realistic");
  const [snap, setSnap] = useState(null);
  const [running, setRunning] = useState(false);

  const joinFn = useServerFn(joinEvent);
  const beatFn = useServerFn(presenceBeat);
  const pollFn = useServerFn(getGuestContext);
  const voteFn = useServerFn(submitBallot);

  const runnerRef = useRef(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      runnerRef.current?.stop();
      runnerRef.current = null;
    };
  }, []);

  const start = useCallback(async () => {
    if (runnerRef.current) runnerRef.current.stop();
    const runner = createLoadTest({
      count,
      mode,
      call,
      guests: { join: joinFn, beat: beatFn, poll: pollFn, vote: voteFn },
      onUpdate: (next) => {
        if (aliveRef.current) setSnap(next);
      },
    });
    runnerRef.current = runner;
    setRunning(true);
    try {
      await runner.start();
    } finally {
      if (aliveRef.current) setRunning(false);
    }
  }, [count, mode, call, joinFn, beatFn, pollFn, voteFn]);

  const stop = useCallback(() => {
    runnerRef.current?.stop();
    setRunning(false);
  }, []);

  return { count, setCount, mode, setMode, snap, running, start, stop };
}