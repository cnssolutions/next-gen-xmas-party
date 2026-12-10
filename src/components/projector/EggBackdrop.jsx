import { useEffect, useRef, useState } from "react";

const FADE_MS = 700;

/**
 * The projector's background clip layer. A new clip mounts underneath at zero
 * opacity and is only swapped to the front once it has a frame decoded, so the
 * fireplace (or the clip before it) never shows a black flash between moments.
 * Muted and inline, so it can never touch the music or the winner sound.
 */
export default function EggBackdrop({ clip }) {
  const url = clip?.url || "";
  const [layers, setLayers] = useState([]);
  const [front, setFront] = useState("");
  const [failed, setFailed] = useState("");
  const ready = useRef(new Set());
  const prune = useRef(0);

  useEffect(() => {
    window.clearTimeout(prune.current);
    setFailed("");
    if (!url) {
      setFront("");
      prune.current = window.setTimeout(() => {
        ready.current.clear();
        setLayers([]);
      }, FADE_MS + 100);
      return;
    }
    setLayers((current) => (current.includes(url) ? current : [...current, url].slice(-3)));
    // A clip that is already prepared swaps in at once, without waiting for an event.
    if (ready.current.has(url)) setFront(url);
  }, [url]);

  useEffect(() => () => window.clearTimeout(prune.current), []);

  const show = (layerUrl) => {
    ready.current.add(layerUrl);
    if (layerUrl !== url) return;
    setFront(layerUrl);
    window.clearTimeout(prune.current);
    prune.current = window.setTimeout(() => {
      ready.current = new Set([layerUrl]);
      setLayers((current) => current.filter((item) => item === layerUrl));
    }, FADE_MS + 150);
  };

  const drop = (layerUrl) => {
    ready.current.delete(layerUrl);
    setLayers((current) => current.filter((item) => item !== layerUrl));
    if (layerUrl === url) setFailed(layerUrl);
    if (layerUrl === front) setFront("");
  };

  return (
    <>
      {layers.map((layerUrl) => (
        <video
          key={layerUrl}
          src={layerUrl}
          muted
          playsInline
          preload="auto"
          autoPlay
          loop={layerUrl === url && clip?.loop !== false}
          onCanPlay={() => show(layerUrl)}
          onError={() => drop(layerUrl)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          style={{
            opacity: layerUrl === front ? 1 : 0,
            transition: `opacity ${FADE_MS}ms ease`,
          }}
        />
      ))}
      {url && failed === url ? (
        <p className="absolute left-3 top-3 z-10 rounded-full bg-black/60 px-2.5 py-1 text-[9px] uppercase tracking-[0.16em] text-amber-200/80">
          This clip could not play
        </p>
      ) : null}
    </>
  );
}