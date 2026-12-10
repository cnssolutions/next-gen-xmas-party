import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getEventSettings, saveEventSettings } from "@/lib/server-fns";
import { isUsableGuestUrl, normalizeSettings } from "@/lib/eventSettings";
import ContentSection from "@/components/admin/ContentSection";
import MediaSection from "@/components/admin/MediaSection";
import AppearanceSection from "@/components/admin/AppearanceSection";
import AwardsSection from "@/components/admin/AwardsSection";
import StudioSection from "@/components/admin/StudioSection";
import ShowSection from "@/components/admin/ShowSection";
import EventSection from "@/components/admin/EventSection";
import BackgroundsSection from "@/components/admin/BackgroundsSection";
import DiagnosticsSection from "@/components/admin/DiagnosticsSection";
import { getHostSummary } from "@/lib/show-fns";
import { getStudio } from "@/lib/studio-fns";
import { getBackgroundVideos } from "@/lib/background-fns";

const TABS = [
  { key: "event", label: "Event" },
  { key: "content", label: "Content" },
  { key: "media", label: "Media" },
  { key: "backgrounds", label: "Backgrounds" },
  { key: "appearance", label: "Appearance" },
  { key: "awards", label: "Awards" },
  { key: "studio", label: "Studio" },
  { key: "show", label: "Show" },
  { key: "diagnostics", label: "Diagnostics" },
];

const TAB_HINTS = {
  event: "The QR code, voting mode, who can join, the host screen and the 50-guest load test.",
  content: "The welcome copy, the guest confirmation and which pieces show on the big screen.",
  media: "The fireplace video and its fallback still, used on the welcome screen and the projector.",
  backgrounds:
    "The projector's background clips: upload them here, pick a default, then assign one to each question's moments in Awards.",
  appearance: "The guest link, QR code, typography, colours and the wall panel.",
  awards: "Paste your questions and nominees, then reorder, disable or mark one bonus question.",
  studio: "Upload your overlays and place the artwork and live text on the shared 16:9 stage.",
  show: "Run the ceremony: voting, rehearsal, live playback, timings, sound and the tree.",
  diagnostics:
    "The isolated test event and its live numbers. The load-test page opens up to 100 virtual guests from one tab.",
};

/** The published app's own /join address, never a preview or localhost. */
function defaultGuestUrl() {
  const candidate = `${window.location.origin}/join`;
  return isUsableGuestUrl(candidate) ? candidate : "";
}

export const Route = createFileRoute("/_authed/admin")({
  head: () => ({ meta: [{ title: "Event admin | Next Gen Xmas Party" }] }),
  component: AdminPage,
});

function AdminPage() {
  const { user } = Route.useRouteContext();
  if (user?.role !== "admin") return <NotAnAdmin />;
  return <AdminWorkspace />;
}

function NotAnAdmin() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0a1712] px-6">
      <div className="max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
        <h1 className="font-heading text-xl text-[#f7efdd]">Admins only</h1>
        <p className="mt-2 text-sm text-white/45">
          This area is for the people running the party. Ask an app admin for access.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-full border border-white/15 px-4 py-2 text-xs uppercase tracking-[0.2em] text-white/70 transition hover:text-white"
        >
          Back to the welcome screen
        </Link>
      </div>
    </main>
  );
}

function AdminWorkspace() {
  const loadSettings = useServerFn(getEventSettings);
  const persistSettings = useServerFn(saveEventSettings);
  const loadStudio = useServerFn(getStudio);
  const loadSummary = useServerFn(getHostSummary);
  const loadVideos = useServerFn(getBackgroundVideos);
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("event");
  const [templates, setTemplates] = useState([]);
  const [assets, setAssets] = useState([]);
  const [videos, setVideos] = useState([]);
  const [summary, setSummary] = useState(null);

  const refreshHost = () => {
    loadSummary()
      .then(setSummary)
      .catch(() => {});
  };

  // Live guest and ballot counts while the event runs. The admin screen is not the
  // show itself, so it reads slowly: the host console carries the fast clock.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadSummary()
        .then(setSummary)
        .catch(() => {});
    }, 15000);
    return () => window.clearInterval(id);
  }, [loadSummary]);

  const refreshStudio = () => {
    loadStudio()
      .then((studio) => {
        setTemplates(studio.templates || []);
        setAssets(studio.assets || []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    let alive = true;
    Promise.all([loadStudio(), loadSummary(), loadVideos()])
      .then(([studio, host, library]) => {
        if (!alive) return;
        setTemplates(studio.templates || []);
        setAssets(studio.assets || []);
        setVideos(library.videos || []);
        setSummary(host);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [loadStudio, loadSummary, loadVideos]);

  useEffect(() => {
    let alive = true;
    loadSettings()
      .then((result) => {
        if (!alive) return;
        const next = normalizeSettings(result.settings);
        setSaved(next);
        setDraft({ ...next, guest_url: next.guest_url || defaultGuestUrl() });
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setLoading(false);
        toast.error("Could not load the event settings.");
      });
    return () => {
      alive = false;
    };
  }, [loadSettings]);

  const dirty = useMemo(
    () => !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved),
    [draft, saved],
  );

  const update = (patch) => setDraft((current) => ({ ...current, ...patch }));

  const onSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const result = await persistSettings({ data: { settings: draft } });
      const next = normalizeSettings(result.settings);
      setSaved(next);
      setDraft(next);
      toast.success("Saved. The welcome screen, guest page and projector now use this version.");
    } catch (error) {
      toast.error(
        error?.status === 403
          ? "Only event admins can save changes."
          : "Could not save your changes. Try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#0a1712] pb-20">
      <div className="sticky top-0 z-20 border-b border-white/10 bg-[#0a1712]/92 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="text-[10px] uppercase tracking-[0.26em] text-white/35 transition hover:text-white/70"
            >
              &larr; Welcome screen
            </Link>
            <span aria-hidden="true" className="text-white/15">
              |
            </span>
            <h1 className="font-heading text-base text-[#f7efdd]">Event admin</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className={`text-[11px] ${dirty ? "text-amber-300/80" : "text-white/30"}`}>
              {dirty ? "Unsaved changes" : "All changes saved"}
            </span>
            <Link
              to="/projector"
              target="_blank"
              className="rounded-full border border-white/15 px-4 py-2 text-xs text-white/70 transition hover:text-white"
            >
              Open projector
            </Link>
            <button
              type="button"
              onClick={onSave}
              disabled={!dirty || saving}
              className="rounded-full bg-[#c9a45f] px-5 py-2 text-xs font-semibold text-[#12241b] transition hover:brightness-105 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-8">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`rounded-full px-3.5 py-1.5 text-[10px] uppercase tracking-[0.16em] transition ${
                tab === item.key
                  ? "bg-[#c9a45f] text-[#12241b]"
                  : "border border-white/12 text-white/45 hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-white/40">{TAB_HINTS[tab]}</p>

        {loading || !draft ? (
          <div className="mt-6 space-y-4">
            {[0, 1, 2].map((key) => (
              <div
                key={key}
                className="h-40 animate-pulse rounded-2xl border border-white/10 bg-white/[0.03]"
              />
            ))}
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {tab === "event" ? (
              <EventSection
                draft={draft}
                update={update}
                summary={summary}
                onChanged={refreshHost}
              />
            ) : null}
            {tab === "content" ? <ContentSection draft={draft} update={update} /> : null}
            {tab === "media" ? <MediaSection draft={draft} update={update} /> : null}
            {tab === "appearance" ? <AppearanceSection draft={draft} update={update} /> : null}
            {tab === "backgrounds" ? (
              <BackgroundsSection
                videos={videos}
                onVideos={setVideos}
                draft={draft}
                update={update}
              />
            ) : null}
            {tab === "awards" ? (
              <AwardsSection assets={assets} videos={videos} onSaved={refreshHost} />
            ) : null}
            {tab === "studio" ? (
              <StudioSection
                settings={saved || draft}
                templates={templates}
                assets={assets}
                onAssets={setAssets}
                onTemplates={refreshStudio}
              />
            ) : null}
            {tab === "show" ? (
              <ShowSection
                draft={draft}
                update={update}
                assets={assets}
                summary={summary}
                onChanged={refreshHost}
                dirty={dirty}
              />
            ) : null}
            {tab === "diagnostics" ? <DiagnosticsSection /> : null}
          </div>
        )}
      </div>
    </main>
  );
}