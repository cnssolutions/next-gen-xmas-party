import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getEventSettings, saveEventSettings } from "@/lib/server-fns";
import { isUsableGuestUrl, normalizeSettings } from "@/lib/eventSettings";
import ContentSection from "@/components/admin/ContentSection";
import MediaSection from "@/components/admin/MediaSection";
import AppearanceSection from "@/components/admin/AppearanceSection";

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
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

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

      <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-8">
        <p className="max-w-2xl text-sm leading-relaxed text-white/40">
          Arrival and setup only: the welcome screen, the guest page and the projector. Saved changes
          go live on the public screens; previews show what you are editing right now.
        </p>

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
            <ContentSection draft={draft} update={update} />
            <MediaSection draft={draft} update={update} />
            <AppearanceSection draft={draft} update={update} />
          </div>
        )}
      </div>
    </main>
  );
}