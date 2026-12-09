import HeroMedia from "@/components/event/HeroMedia";
import EventPanel from "@/components/event/EventPanel";

/**
 * The shared welcome screen. One media element reflows between the phone
 * layout and the 16:9 wall layout, so the video keeps playing.
 */
export default function EventStage({ settings, variant = "page", fill = false, presence = null }) {
  const s = settings;
  const projector = variant === "projector";
  const overlayMobile = s.mobile_layout === "overlay";

  const outerClass = projector
    ? "relative h-full w-full overflow-hidden bg-[#0b1a14]"
    : fill
      ? "relative w-full overflow-hidden bg-[#0b1a14] md:h-[100svh]"
      : "relative w-full overflow-hidden bg-[#0b1a14] md:aspect-video";

  const mediaClass = projector
    ? "absolute inset-0 h-full w-full overflow-hidden"
    : `relative w-full overflow-hidden md:absolute md:inset-0 md:h-full ${
        overlayMobile ? "aspect-[3/4]" : "aspect-[4/3]"
      }`;

  const desktopPanelClass = projector
    ? "absolute inset-y-0 left-0 flex"
    : "absolute inset-y-0 left-0 hidden md:flex";

  return (
    <div className={outerClass} style={{ containerType: "inline-size" }}>
      <div className={mediaClass}>
        <HeroMedia
          videoUrl={s.video_url}
          posterUrl={s.poster_url}
          className="absolute inset-0 h-full w-full"
        />
        {s.dimming > 0 ? (
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: `rgba(4,10,8,${(s.dimming / 100).toFixed(3)})` }}
          />
        ) : null}
      </div>

      <div
        className={desktopPanelClass}
        style={{
          width: `${s.panel_width}%`,
          padding: `${(s.panel_padding / 12.8).toFixed(3)}cqw`,
          background:
            "linear-gradient(100deg, rgba(10,24,19,0.93) 0%, rgba(10,24,19,0.87) 56%, rgba(10,24,19,0.3) 88%, rgba(10,24,19,0) 100%)",
        }}
      >
        <EventPanel settings={s} mode="wide" projector={projector} presence={presence} />
      </div>

      {projector ? null : (
        <div
          className={overlayMobile ? "absolute inset-x-0 bottom-0 md:hidden" : "md:hidden"}
          style={{
            padding: "1.5rem",
            background: overlayMobile
              ? "linear-gradient(to top, rgba(8,19,15,0.97) 0%, rgba(8,19,15,0.88) 62%, rgba(8,19,15,0) 100%)"
              : "#0d2018",
            paddingTop: overlayMobile ? "4rem" : undefined,
          }}
        >
          <EventPanel settings={s} mode="narrow" presence={presence} />
        </div>
      )}
    </div>
  );
}