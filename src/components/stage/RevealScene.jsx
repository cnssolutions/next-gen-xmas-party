const cqh = (px) => `${((Number(px) || 0) / 1080) * 100}cqh`;

function halo(accent) {
  return /^#[0-9a-f]{6}$/i.test(accent || "") ? `${accent}42` : "rgba(201,164,95,0.26)";
}

/**
 * The winner slide: eyebrow, award title, gold rule and a large winner name on
 * a warm halo. Uploaded reveal art sits behind this block, never over it.
 */
export default function RevealScene({ template, title, winnerName, color, accent, font }) {
  const ruleAlign =
    template.text_align === "center" ? "center" : template.text_align === "right" ? "flex-end" : "flex-start";
  const gap = Number(template.line_gap) || 0;

  return (
    <div
      style={{
        position: "relative",
        fontFamily: font,
        color,
        textAlign: template.text_align,
        textShadow: "0 2px 18px rgba(0,0,0,0.5)",
      }}
    >
      <span
        aria-hidden="true"
        className="animate-stage-glow"
        style={{
          position: "absolute",
          inset: "-16%",
          background: `radial-gradient(closest-side, ${halo(accent)}, transparent 72%)`,
          filter: "blur(10px)",
          zIndex: 0,
        }}
      />

      <div style={{ position: "relative", zIndex: 1 }}>
        <div
          style={{
            fontSize: cqh(template.support_size),
            letterSpacing: "0.28em",
            textTransform: "uppercase",
            color: accent,
            fontWeight: 600,
          }}
        >
          And the winner is
        </div>

        {title ? (
          <div
            style={{
              fontSize: cqh(template.sub_size),
              opacity: 0.85,
              marginTop: cqh(gap * 0.8),
              lineHeight: 1.2,
              overflowWrap: "break-word",
            }}
          >
            {title}
          </div>
        ) : null}

        <div style={{ display: "flex", justifyContent: ruleAlign, margin: `${cqh(gap)} 0` }}>
          <span
            style={{ display: "block", width: cqh(88), height: cqh(4), borderRadius: cqh(2), background: accent }}
          />
        </div>

        {winnerName ? (
          <div
            key={winnerName}
            className="animate-stage-rise"
            style={{
              fontSize: cqh(template.text_size),
              fontWeight: 700,
              lineHeight: 1.02,
              letterSpacing: "-0.015em",
              overflowWrap: "break-word",
              textShadow: "0 4px 30px rgba(0,0,0,0.65)",
            }}
          >
            {winnerName}
          </div>
        ) : null}
      </div>
    </div>
  );
}