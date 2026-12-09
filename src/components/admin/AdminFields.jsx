export function SectionCard({ title, description, children }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-5 sm:p-6">
      <h2 className="font-heading text-lg text-[#f7efdd]">{title}</h2>
      {description ? <p className="mt-1 text-sm text-white/40">{description}</p> : null}
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

const INPUT_CLASS =
  "w-full rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-sm text-[#f7efdd] placeholder:text-white/25 outline-none transition focus:border-[#c9a45f]/60 focus:bg-white/[0.07]";

export function TextField({ label, value, onChange, placeholder, multiline = false, rows = 3, hint }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.16em] text-white/40">
        {label}
      </span>
      {multiline ? (
        <textarea
          rows={rows}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={`${INPUT_CLASS} resize-y leading-relaxed`}
        />
      ) : (
        <input
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={INPUT_CLASS}
        />
      )}
      {hint ? <span className="mt-1.5 block text-xs text-white/30">{hint}</span> : null}
    </label>
  );
}

export function ToggleRow({ label, hint, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5">
      <span>
        <span className="block text-sm text-[#f7efdd]">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs text-white/30">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${
          checked ? "bg-[#c9a45f]" : "bg-white/15"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? "left-[1.375rem]" : "left-0.5"
          }`}
        />
      </button>
    </div>
  );
}

export function RangeField({ label, value, onChange, min, max, step = 1, suffix = "px" }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between text-[11px] uppercase tracking-[0.16em] text-white/40">
        <span>{label}</span>
        <span className="tracking-normal text-white/60">
          {value}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15"
        style={{ accentColor: "#c9a45f" }}
      />
    </label>
  );
}

export function ColorField({ label, value, onChange }) {
  return (
    <div>
      <span className="mb-1.5 block text-[11px] uppercase tracking-[0.16em] text-white/40">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-white/12 bg-transparent p-1"
        />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-sm uppercase text-[#f7efdd] outline-none focus:border-[#c9a45f]/60"
        />
      </div>
    </div>
  );
}

export function SelectField({ label, value, onChange, options }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] uppercase tracking-[0.16em] text-white/40">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2.5 text-sm text-[#f7efdd] outline-none focus:border-[#c9a45f]/60"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-[#0b1a14] text-[#f7efdd]">
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}