const cqh = (px) => `${((Number(px) || 0) / 1080) * 100}cqh`;

/**
 * The question slide: a gold rule, the question, then the nominees in a grid
 * that goes two-up at four names and shrinks for long names and big lineups.
 */
export default function QuestionScene({ template, question, nominees, color, accent, font }) {
  const list = nominees || [];
  const names = list.map((nominee) => nominee.name || "");
  const count = names.length;
  const longest = names.reduce((best, name) => Math.max(best, name.length), 0);

  let cols = count >= 4 ? 2 : 1;
  if (longest > 20 && count < 6) cols = 1;
  const rows = Math.max(1, Math.ceil(count / cols));
  let fit = rows > 4 ? Math.max(0.5, 4 / rows) : 1;
  if (longest > 20) fit *= 0.86;
  const nameSize = Math.max(16, template.sub_size * fit);

  const ruleAlign =
    template.text_align === "center" ? "center" : template.text_align === "right" ? "flex-end" : "flex-start";
  const gap = Number(template.line_gap) || 0;

  return (
    <div
      style={{
        fontFamily: font,
        color,
        textAlign: template.text_align,
        textShadow: "0 2px 18px rgba(0,0,0,0.55)",
      }}
    >
      <div style={{ display: "flex", justifyContent: ruleAlign, marginBottom: cqh(gap * 0.9) }}>
        <span
          style={{ display: "block", width: cqh(64), height: cqh(4), borderRadius: cqh(2), background: accent }}
        />
      </div>

      <div
        style={{
          fontSize: cqh(template.text_size),
          fontWeight: 600,
          lineHeight: 1.1,
          letterSpacing: "-0.01em",
          overflowWrap: "break-word",
        }}
      >
        {question}
      </div>

      {count ? (
        <>
          <div
            style={{
              fontSize: cqh(template.support_size),
              letterSpacing: "0.26em",
              textTransform: "uppercase",
              color: accent,
              fontWeight: 600,
              marginTop: cqh(gap * 1.5),
            }}
          >
            Nominees
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              columnGap: cqh(gap * 1.5),
              rowGap: cqh(gap * 0.7),
              marginTop: cqh(gap * 0.5),
            }}
          >
            {list.map((nominee, index) => (
              <div
                key={nominee.id || index}
                style={{
                  fontSize: cqh(nameSize),
                  fontWeight: 500,
                  lineHeight: 1.16,
                  overflowWrap: "break-word",
                }}
              >
                {nominee.name}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}