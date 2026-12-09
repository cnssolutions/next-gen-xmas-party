import { useEffect, useRef, useState } from "react";

/**
 * Live guest count plus a short welcome message when someone new joins.
 * Only the display name is ever shown, never a choice or a vote.
 */
export default function LiveJoinFeed({
  participants = 0,
  recentJoins = [],
  enabled = true,
  accent = "#c9a45f",
  className = "absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 pb-5",
}) {
  const seen = useRef(null);
  const [toasts, setToasts] = useState([]);

  // A guest who leaves or expires takes their message with them, and an empty
  // room never shows a name.
  useEffect(() => {
    const here = new Set((Array.isArray(recentJoins) ? recentJoins : []).map((join) => join.id));
    setToasts((current) => (participants > 0 ? current.filter((t) => here.has(t.id)) : []));
  }, [recentJoins, participants]);

  useEffect(() => {
    const list = Array.isArray(recentJoins) ? recentJoins : [];
    if (seen.current === null) {
      seen.current = new Set(list.map((join) => join.id));
      return;
    }
    const fresh = list.filter((join) => !seen.current.has(join.id));
    list.forEach((join) => seen.current.add(join.id));
    if (!fresh.length || !enabled) return;

    setToasts((current) => [...current, ...fresh].slice(-3));
    fresh.forEach((join) => {
      window.setTimeout(() => {
        setToasts((current) => current.filter((item) => item.id !== join.id));
      }, 5200);
    });
  }, [recentJoins, enabled]);

  // Nobody in the room, no welcome: the message follows the count.
  useEffect(() => {
    if (participants > 0) return;
    setToasts((current) => (current.length ? [] : current));
  }, [participants]);

  return (
    <div className={`pointer-events-none ${className}`}>
      {toasts.map((join) => (
        <div
          key={join.id}
          className="rounded-full border border-white/15 bg-[#0a1a13]/90 px-5 py-2 text-sm text-[#f7efdd] shadow-lg backdrop-blur"
          style={{ borderColor: `${accent}55` }}
        >
          <span style={{ color: accent }}>{join.name}</span> joined the party!
        </div>
      ))}
      <div
        className="flex items-center gap-2 rounded-full border px-4 py-1.5 text-[11px] uppercase tracking-[0.2em] text-white/70"
        style={{ borderColor: `${accent}44` }}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
        {participants} {participants === 1 ? "guest" : "guests"} here now
      </div>
    </div>
  );
}