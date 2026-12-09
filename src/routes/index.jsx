import { createFileRoute, Link } from "@tanstack/react-router";
import EventStage from "@/components/event/EventStage";
import { getEventSettings } from "@/lib/server-fns";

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

  return (
    <main className="relative flex min-h-[100svh] w-full flex-col bg-[#07120e]">
      <EventStage settings={settings} fill />
      <footer className="flex items-center justify-center gap-4 py-4 text-[10px] uppercase tracking-[0.28em] text-white/25 md:absolute md:inset-x-0 md:bottom-0 md:z-10 md:py-0 md:pb-3">
        <Link to="/projector" className="transition hover:text-white/60">
          Projector
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/admin" className="transition hover:text-white/60">
          Admin
        </Link>
      </footer>
    </main>
  );
}