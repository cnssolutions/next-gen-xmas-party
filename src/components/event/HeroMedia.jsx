import { useEffect, useRef, useState } from "react";
import { Image } from "@/components/ui/image";

/**
 * Fireplace hero: muted inline looping video over the matching still, so the
 * still is the poster while it loads and the fallback if playback fails.
 * Only a new video URL remounts the element, so text edits never restart it.
 */
export default function HeroMedia({ videoUrl, posterUrl, className = "" }) {
  const [failed, setFailed] = useState(false);
  const videoRef = useRef(null);

  useEffect(() => {
    setFailed(false);
  }, [videoUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const attempt = el.play();
    if (attempt && typeof attempt.catch === "function") attempt.catch(() => {});
  }, [videoUrl, failed]);

  return (
    <div className={className}>
      {posterUrl ? (
        <Image
          src={posterUrl}
          alt=""
          fittingType="fill"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 bg-[#0d1f18]" />
      )}
      {videoUrl && !failed ? (
        <video
          key={videoUrl}
          ref={videoRef}
          src={videoUrl}
          poster={posterUrl || undefined}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
    </div>
  );
}