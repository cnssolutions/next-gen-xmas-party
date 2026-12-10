import { BG_MOMENTS, START_MODES, assignmentFor, setAssignment } from "@/lib/backgrounds";

const INPUT =
  "w-full rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#f7efdd] outline-none focus:border-[#c9a45f]/60";

/**
 * One question's background clips: a different video for the question, the
 * results reveal and the winner, each with when it starts and whether it loops.
 * Nothing here is random — an unassigned moment keeps the default background.
 */
export default function AwardBackgrounds({ award, videos, onPatch }) {
  if (!videos.length) {
    return (
      <p className="rounded-xl border border-dashed border-white/15 px-3 py-2 text-xs text-white/30">
        Add clips in the Backgrounds tab, then assign one to each moment here.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <span className="block text-[10px] uppercase tracking-[0.16em] text-white/40">
        Background video per moment
      </span>

      {BG_MOMENTS.map(({ key, label, hint }) => {
        const entry = assignmentFor(award, key);
        const chosen = videos.find((video) => video.id === entry.video_id) || null;
        const change = (patch) => onPatch({ bg_videos: setAssignment(award, key, patch) });

        return (
          <div key={key} className="rounded-xl border border-white/10 bg-black/20 p-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs text-[#f7efdd]">{label}</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-white/30">{hint}</p>
              </div>
              {chosen ? (
                <span className="shrink-0 rounded-full border border-[#c9a45f]/40 px-2 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[#c9a45f]">
                  Assigned
                </span>
              ) : null}
            </div>

            <select
              value={entry.video_id}
              onChange={(event) => change({ video_id: event.target.value })}
              className={`${INPUT} mt-2`}
            >
              <option value="" className="bg-[#0b1a14]">
                Use the default background
              </option>
              {videos.map((video) => (
                <option key={video.id} value={video.id} className="bg-[#0b1a14]">
                  {video.name || "Untitled clip"}
                </option>
              ))}
            </select>

            {chosen ? (
              <>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <select
                    value={entry.start}
                    onChange={(event) => change({ start: event.target.value })}
                    className={`${INPUT} min-w-0 flex-1`}
                  >
                    {START_MODES.map((mode) => (
                      <option key={mode.value} value={mode.value} className="bg-[#0b1a14]">
                        {mode.label}
                      </option>
                    ))}
                  </select>

                  {entry.start === "delay" ? (
                    <label className="flex items-center gap-1 text-[10px] uppercase tracking-[0.12em] text-white/40">
                      Delay
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={entry.delay}
                        onChange={(event) => change({ delay: Number(event.target.value) })}
                        className="w-16 rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1 text-xs text-[#f7efdd] outline-none focus:border-[#c9a45f]/60"
                      />
                      s
                    </label>
                  ) : null}

                  <label className="flex items-center gap-1.5 text-[11px] text-white/50">
                    <input
                      type="checkbox"
                      checked={entry.loop}
                      onChange={(event) => change({ loop: event.target.checked })}
                      className="h-3.5 w-3.5 accent-[#c9a45f]"
                    />
                    Loop
                  </label>
                </div>

                <video
                  key={chosen.url}
                  src={chosen.url}
                  muted
                  loop
                  autoPlay
                  playsInline
                  className="mt-1.5 h-20 w-full rounded-lg bg-black/50 object-cover"
                />
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}