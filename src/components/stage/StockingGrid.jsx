import { Image } from "@/components/ui/image";

const GAP = 2;

function share(votes, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(1, votes / total));
}

/**
 * One stocking per nominee: the empty art with the full art clipped from the
 * bottom to the nominee's share of the vote. Names and numbers always render.
 */
export default function StockingGrid({ template, nominees, total, assets, color, subSize }) {
  const count = nominees.length;
  if (!count) return null;

  const empty = assets.find((asset) => asset.id === template.stocking_empty_id);
  const full = assets.find((asset) => asset.id === template.stocking_full_id);

  const available = 100 - template.stocking_x - 2;
  const needed = count * template.stocking_w + (count - 1) * GAP;
  const width = needed > available ? (available - (count - 1) * GAP) / count : template.stocking_w;

  return (
    <>
      {nominees.map((nominee, index) => {
        const filled = share(nominee.votes, total);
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
              className="mt-[1.2cqh] leading-tight"
              style={{ color, fontSize: `${(subSize / 1080) * 100}cqh` }}
            >
              <div className="truncate font-semibold">{nominee.name}</div>
              <div style={{ opacity: 0.72 }}>
                {nominee.votes} votes · {nominee.percent}%
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}