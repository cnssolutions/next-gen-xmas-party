import { useState } from "react";
import EventStage from "@/components/event/EventStage";
import EventPanel from "@/components/event/EventPanel";
import HeroMedia from "@/components/event/HeroMedia";

const VIEWS = [
  { value: "desktop", label: "Desktop" },
  { value: "phone", label: "Phone" },
  { value: "projector", label: "Projector" },
];

function PhonePreview({ settings }) {
  return (
    <div className="mx-auto w-[280px] overflow-hidden rounded-[1.75rem] border-4 border-neutral-800 bg-[#0d2018] shadow-xl">
      <div className="relative aspect-[4/3] w-full overflow-hidden">
        <HeroMedia
          videoUrl={settings.video_url}
          posterUrl={settings.poster_url}
          className="absolute inset-0 h-full w-full"
        />
      </div>
      <div style={{ padding: "1rem" }}>
        <EventPanel settings={settings} mode="narrow" />
      </div>
    </div>
  );
}

export default function PreviewPane({ settings }) {
  const [view, setView] = useState("desktop");

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-[0.18em] text-white/40">Preview</p>
        <div className="flex gap-1 rounded-full border border-white/10 p-1">
          {VIEWS.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setView(item.value)}
              className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] transition ${
                view === item.value ? "bg-[#c9a45f] text-[#12241b]" : "text-white/45 hover:text-white/80"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        {view === "phone" ? (
          <PhonePreview settings={settings} />
        ) : view === "projector" ? (
          <div className="overflow-hidden rounded-lg bg-black">
            <div style={{ width: "100%", aspectRatio: "16 / 9" }}>
              <EventStage settings={settings} variant="projector" />
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg ring-1 ring-black/30">
            <EventStage settings={settings} />
          </div>
        )}
      </div>

      <p className="mt-3 text-center text-[11px] text-white/30">
        Previews show your unsaved edits. Guests see the last saved version.
      </p>
    </div>
  );
}