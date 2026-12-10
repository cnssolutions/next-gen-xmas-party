/**
 * Which kind of run to start.
 *
 * Realistic copies the pace of the ceremony itself, so a run takes about as long
 * as the night does. Accelerated keeps the original stress pace. Both drive the
 * same public guest calls against the isolated test event.
 */
const MODES = [
  {
    value: "realistic",
    label: "Realistic",
    detail: "60 s of arrivals · 20 s per question · results on screen · ~15 min",
  },
  {
    value: "accelerated",
    label: "Accelerated",
    detail: "Everyone at once, as fast as the app allows · stress test",
  },
];

export default function ModePicker({ value, onChange, disabled = false }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-white/40">
        Run mode
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {MODES.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              disabled={disabled}
              aria-pressed={active}
              className={`rounded-xl border px-3.5 py-3 text-left transition disabled:opacity-40 ${
                active
                  ? "border-[#c9a45f]/70 bg-[#c9a45f]/10"
                  : "border-white/12 bg-white/[0.03] hover:border-white/25"
              }`}
              data-testid={`loadtest-mode-${option.value}`}
            >
              <span
                className={`block text-sm ${active ? "text-[#f7efdd]" : "text-white/70"}`}
              >
                {option.label}
              </span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-white/35">
                {option.detail}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}