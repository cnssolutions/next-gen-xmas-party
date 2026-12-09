import { createFileRoute, Link } from "@tanstack/react-router";
import HostConsole from "@/components/host/HostConsole";

export const Route = createFileRoute("/_authed/host")({
  head: () => ({ meta: [{ title: "Host controls | Next Gen Xmas Party" }] }),
  component: HostPage,
});

function HostPage() {
  const { user } = Route.useRouteContext();
  if (user?.role !== "admin") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#08130f] px-6 text-center text-[#f7efdd]">
        <div className="max-w-sm">
          <h1 className="text-xl font-semibold">Host controls are for event admins</h1>
          <p className="mt-2 text-sm text-white/50">
            Ask an event admin to run the show, or open the projector screen.
          </p>
          <Link to="/projector" className="mt-5 inline-block text-xs uppercase tracking-[0.16em] text-[#c9a45f]">
            Open projector
          </Link>
        </div>
      </main>
    );
  }
  return <HostConsole />;
}