import { useEffect, useRef, useState } from "react";

/** How long one welcome stays on screen before it clears itself. */
const SHOW_MS = 6000;

/**
 * The big live count beside the QR, plus one short welcome at a time.
 *
 * The count and the message are independent: the number always shows the
 * devices that are here right now, and a name only ever appears while that
 * guest is part of that count. Each arrival is welcomed once, briefly, and a
 * heartbeat or a refresh can never repeat it.
 */
export default function GuestPresence({
  count = 0,
  names = [],
  accent = "#c9a45f",
  color = "#f7efdd",
  font,
  bigSize = "6cqw",
  labelSize = "1.4cqw",
  nameSize = "1.8cqw",
  align = "left",
}) {
  const list = Array.isArray(names) ? names.filter((guest) => guest && guest.id) : [];
  const key = list.map((guest) => guest.id).join("|");
  const shown = useRef(new Set());
  const queue = useRef([]);
  const [current, setCurrent] = useState(null);

  // A new arrival is queued once and welcomed once.
  useEffect(() => {
    const fresh = list.filter((guest) => !shown.current.has(guest.id));
    if (!fresh.length) return;
    fresh.forEach((guest) => {
      shown.current.add(guest.id);
      queue.current.push(guest);
    });
    setCurrent((held) => held || queue.current.shift() || null);
  }, [key]);

  // One message at a time: it shows briefly, then the next one follows.
  useEffect(() => {
    if (!current) {
      if (queue.current.length) setCurrent(queue.current.shift());
      return undefined;
    }
    const id = window.setTimeout(() => setCurrent(null), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [current, key]);

  // A guest who leaves or expires takes their message with them.
  useEffect(() => {
    const here = new Set(list.map((guest) => guest.id));
    queue.current = queue.current.filter((guest) => here.has(guest.id));
    if (current && !here.has(current.id)) setCurrent(null);
  }, [key]);

  const name = count > 0 && current ? current.name : "";

  return (
    <div
      style={{
        fontFamily: font,
        color,
        textAlign: align,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
      }}
    >
      <span
        style={{
          fontSize: bigSize,
          lineHeight: 1,
          fontWeight: 600,
          color: accent,
          letterSpacing: "-0.02em",
        }}
      >
        {count}
      </span>
      <span
        style={{
          marginTop: "0.35em",
          fontSize: labelSize,
          textTransform: "uppercase",
          letterSpacing: "0.18em",
          opacity: 0.75,
        }}
      >
        {count === 1 ? "guest here now" : "guests here now"}
      </span>
      <span
        className="animate-stage-rise"
        style={{ marginTop: "0.7em", fontSize: nameSize, opacity: name ? 0.9 : 0, minHeight: "1.4em" }}
        aria-live="polite"
      >
        {name ? (
          <>
            <span style={{ color: accent }}>{name}</span> joined the party!
          </>
        ) : null}
      </span>
    </div>
  );
}