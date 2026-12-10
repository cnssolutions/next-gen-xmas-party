import { useEffect, useState } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import ShowEngine from "@/components/projector/ShowEngine";
import ProjectorMusic from "@/components/music/ProjectorMusic";
import { normalizeSettings } from "@/lib/eventSettings";
import { getCeremonyBundle } from "@/lib/show-fns";

export const Route = createFileRoute("/projector")({
  validateSearch: (search) => ({
    start: search?.start === "rehearsal" ? "rehearsal" : undefined,
  }),
  loader: () => getCeremonyBundle(),
  head: () => ({ meta: [{ title: "Projector | Next Gen Xmas Party" }] }),
  component: ProjectorPage,
});

function ProjectorPage() {
  const bundle = Route.useLoaderData();
  const { start } = Route.useSearch();
  const router = useRouter();
  const [settings, setSettings] = useState(bundle.settings);

  useEffect(() => {
    setSettings(bundle.settings);
  }, [bundle.settings]);

  useEffect(() => {
    let unsubSettings = () => {};
    let unsubState = () => {};
    let unsubTemplates = () => {};
    try {
      unsubSettings = base44.entities.EventSettings.subscribe((event) => {
        if (!event?.data || event.type === "delete") return;
        if (event.data.config_key !== "main") return;
        setSettings(normalizeSettings(event.data));
      });
      // The show itself is polled by ShowEngine, which reloads this bundle only
      // when the ceremony really moves on. Re-reading it on every state write
      // (music, joining, welcome messages) was flooding the query budget.
      unsubTemplates = base44.entities.StageTemplate.subscribe(() => {
        router.invalidate();
      });
    } catch {
      // live updates are a bonus; the loaded bundle still plays
    }
    return () => {
      unsubSettings();
      unsubState();
      unsubTemplates();
    };
  }, [router]);

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black">
      <div style={{ width: "min(100vw, 177.7778vh)", height: "min(56.25vw, 100vh)" }}>
        <ShowEngine bundle={bundle} settings={settings} start={start} />
      </div>
      <ProjectorMusic />
    </div>
  );
}