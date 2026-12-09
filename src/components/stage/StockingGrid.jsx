import { useMemo } from "react";
import { Image } from "@/components/ui/image";
import { REVEAL_FILL_MS, buildRevealPlan, fillAt } from "@/lib/reveal";

const GAP = 1.2;
const cqh = (value) => `${((Number(value) || 0) / 1080) * 100}cqh`;

function share(votes, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(1, votes / total));
}

/**
 * One stocking per nominee: the empty art with the full art clipped from the
 * bottom to that nominee's share. With `revealMs` the fill follows the seeded
 * plan and the numbers count up; without it (Admin preview) it shows the
 * finished result. Names stay on screen the whole time.
 */
export default function StockingGrid({
  template,
  nominees,
  total,
  assets,
  color,
  subSize,
  supportSize,
  revealMs = null,
  seed = "",
}) {
  const count = nominees.length;
  const plan = useMemo(() => buildRevealPlan(count, seed), [count, seed]);
  if (!count) return null;

  const empty = assets.find((asset) => asset.id === template.stocking_empty_id);
  const full = assets.find((asset) => asset.id === template.stocking_full_id);

  const available = 100 - template.stocking_x - 2;
  const needed = count * template.stocking_w + (count - 1) * GAP;
  const width = needed > available ? (available - (count - 1) * GAP) / count : template.stocking_w;

  const animating = typeof revealMs === "number";
  const elapsed = animating ? Math.max(0, Math.min(revealMs, REVEAL_FILL_MS)) : REVEAL_FILL_MS;

  const support = Number(supportSize) || subSize;
  const nameSize = cqh(subSize);
  const voteSize = cqh(support * 0.9);
  const percentSize = cqh(support);

  return (
    <>
      {nominees.map((nominee, index) => {
        const settled = !animating || elapsed >= REVEAL_FILL_MS;
        const progress = settled ? 1 : fillAt(plan[index], elapsed);
        const filled = share(nominee.votes, total) * progress;
        const votes = settled ? nominee.votes : Math.round((nominee.votes || 0) * progress);
        const percent = settled ? nominee.percent : Math.round((nominee.percent || 0) * progress);

        return (
          <div
            key={nominee.id}
            className="absolute"
            style={{
              left: `${template.stocking_x + index * (width + GAP)}%`,
              top: `${template.stocking_y}%`,
              width: `${width}%`,
            }}
          >
            <div className="relative w-full" style={{ height: `${template.stocking_h}cqh` }}>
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
                  style={{ clipPath: `inset(${(100 - filled * 100).toFixed(2)}% 0 0 0)` }}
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
              className="mt-[1.2cqh]"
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
              <div style={{ fontSize: percentSize, fontWeight: 700, marginTop: "0.2cqh" }}>
                {percent}%
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}