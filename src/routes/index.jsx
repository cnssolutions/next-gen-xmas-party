import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import EventStage from "@/components/event/EventStage";
import LiveJoinFeed from "@/components/projector/LiveJoinFeed";
import { getEventSettings } from "@/lib/server-fns";
import { getShowState } from "@/lib/show-fns";

export const Route = createFileRoute("/")({
  loader: () => getEventSettings(),
  head: () => ({
    meta: [
      { title: "Next Gen Xmas Party" },
      {
        name: "description",
        content: "A Christmas awards night for our Next Gen teams. Scan to join on your phone.",
      },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  const { settings } = Route.useLoaderData();
  const loadShow = useServerFn(getShowState);
  const [live, setLive] = useState(null);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const result = await loadShow();
        if (alive) setLive(result);
      } catch {
        // the next poll retries
      }
    };
    poll();
    const id = window.setInterval(poll, 6000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [loadShow]);

  return (
    <main className="relative flex min-h-[100svh] w-full flex-col bg-[#07120e]">
      <EventStage settings={settings} fill />
      {live ? (
        <LiveJoinFeed
          participants={live.participants || 0}
          recentJoins={live.recentJoins || []}
          enabled={live.state?.welcomeMessages !== false}
          accent={settings?.accent_color}
          className="absolute bottom-12 right-5 z-20 flex flex-col items-end gap-2 md:bottom-10"
        />
      ) : null}
      <footer className="flex items-center justify-center gap-4 py-4 text-[10px] uppercase tracking-[0.28em] text-white/25 md:absolute md:inset-x-0 md:bottom-0 md:z-10 md:py-0 md:pb-3">
        <Link to="/join" className="transition hover:text-white/60">
          Join
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/projector" className="transition hover:text-white/60">
          Projector
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/host" className="transition hover:text-white/60">
          Host
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/admin" className="transition hover:text-white/60">
          Admin
        </Link>
      </footer>
    </main>
  );
}