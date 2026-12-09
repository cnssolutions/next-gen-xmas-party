import { createFileRoute } from "@tanstack/react-router";
import HeroMedia from "@/components/event/HeroMedia";
import { fontStack } from "@/lib/eventSettings";
import { getEventSettings } from "@/lib/server-fns";

export const Route = createFileRoute("/join")({
  loader: () => getEventSettings(),
  head: () => ({
    meta: [
      { title: "You’re in! | Next Gen Xmas Party" },
      { name: "description", content: "You’re in. Voting opens soon." },
    ],
  }),
  component: JoinPage,
});

function JoinPage() {
  const { settings: s } = Route.useLoaderData();

  return (
    <main className="relative min-h-screen w-full overflow-hidden bg-[#07120e]">
      <HeroMedia
        videoUrl={s.video_url}
        posterUrl={s.poster_url}
        className="absolute inset-0 h-full w-full"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(5,14,10,0.78) 0%, rgba(5,14,10,0.55) 42%, rgba(5,14,10,0.9) 100%)",
        }}
      />
      <div className="relative z-10 flex min-h-screen items-center justify-center px-5 py-16">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0a1a13]/70 px-8 py-12 text-center backdrop-blur-sm">
          <div className="mb-7 flex items-center justify-center gap-3">
            <span className="h-px w-8" style={{ background: `${s.accent_color}80` }} />
            <span className="text-[10px] uppercase tracking-[0.3em]" style={{ color: s.accent_color }}>
              Next Gen Xmas Party
            </span>
            <span className="h-px w-8" style={{ background: `${s.accent_color}80` }} />
          </div>
          <h1
            style={{
              margin: 0,
              fontFamily: fontStack(s.font_family),
              color: s.text_color,
              fontSize: "clamp(2.25rem, 9vw, 3.25rem)",
              lineHeight: 1.05,
              fontWeight: 600,
              letterSpacing: "-0.015em",
            }}
          >
            {s.join_heading}
          </h1>
          <p
            style={{
              margin: "1rem 0 0",
              fontFamily: fontStack(s.font_family),
              color: s.text_color,
              opacity: 0.78,
              fontSize: "1.0625rem",
              lineHeight: 1.6,
            }}
          >
            {s.join_message}
          </p>
        </div>
      </div>
    </main>
  );
}