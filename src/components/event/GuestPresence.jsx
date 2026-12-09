import { useEffect, useState } from "react";

/**
 * The big live count beside the QR, plus the last few names that joined.
 * Sizes arrive as container units so it reads the same on a phone and a wall.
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
  const [index, setIndex] = useState(0);
  const key = names.join("|");

  useEffect(() => {
    if (names.length < 2) {
      setIndex(0);
      return undefined;
    }
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % names.length);
    }, 3600);
    return () => window.clearInterval(id);
  }, [key, names.length]);

  const name = names[index % Math.max(1, names.length)] || "";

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
      {name ? (
        <span
          key={name}
          className="animate-stage-rise"
          style={{ marginTop: "0.7em", fontSize: nameSize, opacity: 0.9 }}
        >
          <span style={{ color: accent }}>{name}</span> joined the party!
        </span>
      ) : null}
    </div>
  );
}