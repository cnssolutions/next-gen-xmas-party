import { useEffect, useRef } from "react";

/**
 * A pausable countdown that restarts whenever `key` changes.
 * Pausing keeps the time left, so resuming continues where it stopped.
 */
export default function useTimeline(active, key, ms, onDone) {
  const remaining = useRef(ms);
  const callback = useRef(onDone);
  callback.current = onDone;

  useEffect(() => {
    remaining.current = ms;
  }, [key, ms]);

  useEffect(() => {
    if (!active) return;
    const left = remaining.current;
    const started = Date.now();
    const id = setTimeout(() => {
      remaining.current = 0;
      callback.current?.();
    }, Math.max(0, left));
    return () => {
      clearTimeout(id);
      remaining.current = Math.max(0, left - (Date.now() - started));
    };
  }, [active, key]);
}