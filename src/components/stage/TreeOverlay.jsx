import { Image } from "@/components/ui/image";
import { TREE_LIGHTS, TREE_STAR } from "@/lib/awards";

/** Optional transparent tree with 23 lights climbing it, plus the bonus star. */
export default function TreeOverlay({ url, lights = 0, star = false }) {
  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 w-[27%]">
      {url ? (
        <Image
          src={url}
          alt=""
          fittingType="fit"
          className="absolute inset-0 h-full w-full object-contain"
        />
      ) : null}

      {TREE_LIGHTS.map((point, index) => {
        const lit = index < lights;
        return (
          <span
            key={index}
            className="absolute rounded-full transition-all duration-500"
            style={{
              left: `${point.x}%`,
              top: `${point.y}%`,
              width: "2.2%",
              aspectRatio: "1 / 1",
              transform: "translate(-50%, -50%)",
              background: lit ? "#ffdf9e" : "rgba(255,255,255,0.09)",
              boxShadow: lit ? "0 0 14px 5px rgba(255,196,96,0.6)" : "none",
            }}
          />
        );
      })}

      <span
        className="absolute transition-all duration-500"
        style={{
          left: `${TREE_STAR.x}%`,
          top: `${TREE_STAR.y}%`,
          width: "5.5%",
          aspectRatio: "1 / 1",
          transform: "translate(-50%, -50%)",
          clipPath:
            "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)",
          background: star ? "#ffe6ad" : "rgba(255,255,255,0.1)",
          filter: star ? "drop-shadow(0 0 14px rgba(255,206,120,0.85))" : "none",
        }}
      />
    </div>
  );
}