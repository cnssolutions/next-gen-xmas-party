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
    <main className="flex min-h-screen flex-col items-center bg-[#07120e] px-4 py-8 sm:px-8 sm:py-12">
      <div className="w-full max-w-6xl">
        <div className="overflow-hidden rounded-2xl shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)] ring-1 ring-white/10">
          <EventStage settings={settings} />
        </div>
      </div>
      <footer className="mt-8 flex items-center gap-4 text-[10px] uppercase tracking-[0.28em] text-white/25">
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