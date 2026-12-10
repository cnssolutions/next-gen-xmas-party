import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getGuestContext, joinEvent, presenceBeat, submitBallot } from "@/lib/show-fns";
import { createLoadTest } from "@/lib/loadTestRunner";
import { clearCheckpoint, readCheckpoint, writeCheckpoint } from "@/lib/loadTestCheckpoint";

/**
 * The browser side of a load test: one runner per page, driving the virtual
 * guests with the guest page's own server calls. The page supplies `call`, the
 * test-show action endpoint (the admin's own, or the one opened by a test link).
 *
 * The run writes itself to the device as it goes, so a refresh offers to carry on
 * where it stopped instead of starting a second run over the first one's votes.
 */
export default function useLoadTest(call) {
  const [count, setCount] = useState(50);
  const [mode, setMode] = useState("realistic");
  const [snap, setSnap] = useState(null);
  const [running, setRunning] = useState(false);
  const [saved, setSaved] = useState(null);

  const joinFn = useServerFn(joinEvent);
  const beatFn = useServerFn(presenceBeat);
  const pollFn = useServerFn(getGuestContext);
  const voteFn = useServerFn(submitBallot);

  const runnerRef = useRef(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    // A run interrupted by a refresh is offered back with its own guest count and
    // mode, so resuming continues it rather than starting something new.
    const interrupted = readCheckpoint();
    if (interrupted) {
      setSaved(interrupted);
      if (interrupted.count) setCount(interrupted.count);
      if (interrupted.mode) setMode(interrupted.mode);
    }
    return () => {
      aliveRef.current = false;
      // The tab is going away, not the run: keep its record for the next load.
      runnerRef.current?.stop({ keep: true });
      runnerRef.current = null;
    };
  }, []);

  const launch = useCallback(
    async (resumeFrom) => {
      runnerRef.current?.stop({ keep: !!resumeFrom });
      const runner = createLoadTest({
        count: resumeFrom?.count || count,
        mode: resumeFrom?.mode || mode,
        call,
        guests: { join: joinFn, beat: beatFn, poll: pollFn, vote: voteFn },
        resume: resumeFrom,
        onCheckpoint: (record) => {
          if (record) writeCheckpoint(record);
          else clearCheckpoint();
          if (aliveRef.current) setSaved(record);
        },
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
    },
    [count, mode, call, joinFn, beatFn, pollFn, voteFn],
  );

  const start = useCallback(() => {
    clearCheckpoint();
    setSaved(null);
    return launch(null);
  }, [launch]);

  const resume = useCallback(() => launch(saved), [launch, saved]);

  const discard = useCallback(() => {
    clearCheckpoint();
    setSaved(null);
  }, []);

  const stop = useCallback(() => {
    runnerRef.current?.stop();
    setRunning(false);
  }, []);

  return { count, setCount, mode, setMode, snap, running, saved, start, resume, discard, stop };
}