import { Image } from "@/components/ui/image";
import { REVEAL_FILL_MS, fillAt } from "@/lib/reveal";

const GAP = 1.2;
const cqh = (value) => `${((Number(value) || 0) / 1080) * 100}cqh`;

function share(votes, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(1, votes / total));
}

/**
 * One stocking per nominee: the empty art with the full art clipped from the
 * bottom to that nominee's share. Every stocking rises on the same ramp, so the
 * grid fills in parallel — the tallest share reaches the top, a small one stops
 * low. With `revealMs` the fill and the numbers count up together; without it
 * (Admin preview) the finished result shows at once. Names stay on screen the
 * whole time, and nobody is marked a winner until every stocking has settled.
 */
export default function StockingGrid({
  template,
  nominees,
  total,
  assets,
  color,
  accent = "#c9a45f",
  subSize,
  supportSize,
  revealMs = null,
}) {
  const count = nominees.length;
  if (!count) return null;

  const empty = assets.find((asset) => asset.id === template.stocking_empty_id);
  const full = assets.find((asset) => asset.id === template.stocking_full_id);

  const available = 100 - template.stocking_x - 2;
  const needed = count * template.stocking_w + (count - 1) * GAP;
  const width = needed > available ? (available - (count - 1) * GAP) / count : template.stocking_w;

  const animating = typeof revealMs === "number";
  const elapsed = animating ? Math.max(0, Math.min(revealMs, REVEAL_FILL_MS)) : REVEAL_FILL_MS;
  const settled = !animating || elapsed >= REVEAL_FILL_MS;
  // One shared ramp for every stocking: they rise together and settle together.
  const progress = settled ? 1 : fillAt(elapsed);
  const maxVotes = nominees.reduce((best, nominee) => Math.max(best, Number(nominee.votes) || 0), 0);

  const support = Number(supportSize) || subSize;
  const nameSize = cqh(subSize);
  const voteSize = cqh(support * 0.9);
  const percentSize = cqh(support);
  const badgeSize = cqh(support * 0.56);

  return (
    <>
      {nominees.map((nominee, index) => {
        const filled = share(nominee.votes, total) * progress;
        // Floor while filling, so no final number (and no leader) shows up
        // before every stocking settles on the saved result.
        const votes = settled ? nominee.votes : Math.floor((nominee.votes || 0) * progress);
        const percent = settled ? nominee.percent : Math.floor((nominee.percent || 0) * progress);
        const isWinner = settled && total > 0 && nominee.votes === maxVotes;

        return (
          <div
            key={nominee.id}
            className="absolute origin-bottom transition-transform duration-700"
            style={{
              left: `${template.stocking_x + index * (width + GAP)}%`,
              top: `${template.stocking_y}%`,
              width: `${width}%`,
              transform: isWinner ? "scale(1.06)" : "scale(1)",
            }}
          >
            <div className="relative w-full" style={{ height: `${template.stocking_h}cqh` }}>
              {isWinner ? (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(circle at 50% 58%, ${accent}66 0%, transparent 72%)`,
                  }}
                />
              ) : null}

              {isWinner ? (
                <div
                  className="absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-[1.4cqh] py-[0.35cqh] font-bold uppercase"
                  style={{
                    top: 0,
                    background: accent,
                    color: "#161009",
                    fontSize: badgeSize,
                    letterSpacing: "0.16em",
                    boxShadow: `0 0 2.4cqh ${accent}99`,
                  }}
                >
                  Winner
                </div>
              ) : null}

              {empty ? (
                <Image
                  src={empty.url}
                  alt=""
                  fittingType="fit"
                  className="absolute inset-0 h-full w-full object-contain"
                />
              ) : (
                <span className="absolute inset-0 rounded-lg border border-dashed border-white/20" />
              )}
              {full ? (
                <div
                  className="absolute inset-0"
                  style={{
                    clipPath: `inset(${(100 - filled * 100).toFixed(2)}% 0 0 0)`,
                    // The stage hands us the reveal time a few times a second;
                    // letting the browser interpolate in between keeps the rise
                    // continuous instead of stepping at that same rate.
                    transition: animating ? "clip-path 260ms linear" : "none",
                    willChange: animating ? "clip-path" : "auto",
                  }}
                >
                  <Image
                    src={full.url}
                    alt=""
                    fittingType="fit"
                    className="absolute inset-0 h-full w-full object-contain"
                  />
                </div>
              ) : null}
            </div>

            <div
              className="mt-[1.2cqh] transition-colors duration-500"
              style={{ color, textShadow: "0 2px 14px rgba(0,0,0,0.85)", lineHeight: 1.12 }}
            >
              <div
                style={{
                  fontSize: nameSize,
                  fontWeight: 600,
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {nominee.name}
              </div>
              <div style={{ fontSize: voteSize, opacity: 0.8, marginTop: "0.5cqh" }}>
                {votes} votes
              </div>
              <div
                style={{
                  fontSize: percentSize,
                  fontWeight: 700,
                  marginTop: "0.2cqh",
                  color: isWinner ? accent : color,
                }}
              >
                {percent}%
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}