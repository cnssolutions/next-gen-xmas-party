const SIZES = [10, 25, 50, 75, 100];

/** How many virtual guests the next run will open. */
export default function GuestPicker({ value, onChange, disabled = false }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {SIZES.map((size) => (
        <button
          key={size}
          type="button"
          disabled={disabled}
          onClick={() => onChange(size)}
          aria-pressed={value === size}
          className={`rounded-full px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition disabled:opacity-40 ${
            value === size
              ? "bg-[#c9a45f] text-[#12241b]"
              : "border border-white/15 text-white/55 hover:text-white"
          }`}
        >
          {size}
        </button>
      ))}
      <span className="ml-1 text-[11px] text-white/30">virtual guests</span>
    </div>
  );
}