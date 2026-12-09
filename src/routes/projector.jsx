import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import EventStage from "@/components/event/EventStage";
import { normalizeSettings } from "@/lib/eventSettings";
import { getEventSettings } from "@/lib/server-fns";

export const Route = createFileRoute("/projector")({
  loader: () => getEventSettings(),
  head: () => ({ meta: [{ title: "Projector | Next Gen Xmas Party" }] }),
  component: ProjectorPage,
});

function ProjectorPage() {
  const { settings: initial } = Route.useLoaderData();
  const [settings, setSettings] = useState(initial);

  // Live updates without polling: the loaded config plays until the record changes.
  // A text edit re-renders the copy and leaves the unchanged video playing.
  useEffect(() => {
    let unsubscribe = () => {};
    try {
      unsubscribe = base44.entities.EventSettings.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.config_key !== "main") return;
        setSettings(normalizeSettings(event.data));
      });
    } catch {
      // Live updates are a bonus; the loaded settings still play.
    }
    return () => unsubscribe();
  }, []);

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black">
      <div style={{ width: "min(100vw, 177.7778vh)", height: "min(56.25vw, 100vh)" }}>
        <EventStage settings={settings} variant="projector" />
      </div>
      <ProjectorControls />
    </div>
  );
}

function ProjectorControls() {
  const [visible, setVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const timer = useRef(null);

  const wake = useCallback(() => {
    setVisible(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(false), 2600);
  }, []);

  useEffect(() => {
    wake();
    const onMove = () => wake();
    const onKey = (e) => {
      if (e.key === "Escape") setVisible(true);
      else wake();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("keydown", onKey);
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [wake]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
    wake();
  };

  return (
    <div
      className="absolute bottom-5 right-6 flex items-center gap-3 transition-opacity duration-500"
      style={{ opacity: visible ? 1 : 0, pointerEvents: visible ? "auto" : "none" }}
    >
      <Link
        to="/"
        className="rounded-full border border-white/15 px-3 py-1.5 text-[10px] uppercase tracking-[0.24em] text-white/45 transition hover:text-white/80"
      >
        Home
      </Link>
      <button
        type="button"
        onClick={toggleFullscreen}
        className="rounded-full border border-white/15 px-3 py-1.5 text-[10px] uppercase tracking-[0.24em] text-white/45 transition hover:text-white/80"
      >
        {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
      </button>
    </div>
  );
}