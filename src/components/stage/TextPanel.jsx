const cqh = (px) => `${((Number(px) || 0) / 1080) * 100}cqh`;

function edge(accent, fallback) {
  return /^#[0-9a-f]{6}$/i.test(accent || "") ? `${accent}55` : fallback;
}

/**
 * The readable plate behind live text: a soft dark card for the question and a
 * radial glow for the winner, so the copy always reads over the fireplace.
 * At 0 opacity it renders nothing at all, leaving the scene untouched.
 */
export default function TextPanel({ variant = "card", opacity = 0, pad = 0, accent = "#c9a45f", children }) {
  const strength = Math.max(0, Math.min(100, Number(opacity) || 0)) / 100;
  if (!strength) return children;

  if (variant === "glow") {
    return (
      <div
        style={{
          padding: cqh(pad),
          borderRadius: "3cqh",
          background: `radial-gradient(115% 115% at 50% 45%, rgba(8,22,16,${(strength * 0.94).toFixed(2)}) 0%, rgba(8,22,16,${(strength * 0.6).toFixed(2)}) 58%, rgba(8,22,16,0) 100%)`,
        }}
      >
        {children}
      </div>
    );
  }

  return (
    <div
      style={{
        padding: cqh(pad),
        borderRadius: "2.4cqh",
        background: `linear-gradient(140deg, rgba(7,20,15,${(strength * 0.93).toFixed(2)}) 0%, rgba(10,26,19,${(strength * 0.7).toFixed(2)}) 100%)`,
        border: `1px solid ${edge(accent, "rgba(201,164,95,0.35)")}`,
        boxShadow: "0 2cqh 5cqh rgba(0,0,0,0.32)",
      }}
    >
      {children}
    </div>
  );
}