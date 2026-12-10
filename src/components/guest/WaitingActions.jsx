import { useState } from "react";

/**
 * Change name and Leave, offered on the waiting screen before the ceremony
 * starts. Renaming keeps the same guest record, so the count never grows.
 */
export default function WaitingActions({ name, accent, busy, onRename, onLeave }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const next = value.trim();
    if (!next) {
      setError("Type a name first.");
      return;
    }
    if (next === name) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setError("");
    const ok = await onRename(next);
    setSaving(false);
    if (ok) setEditing(false);
    else setError("That name did not save. Try again.");
  };

  if (editing) {
    return (
      <div className="mt-6">
        <input
          value={value}
          maxLength={40}
          onChange={(event) => setValue(event.target.value)}
          aria-label="Your name"
          className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-center text-sm text-[#f7efdd] outline-none focus:border-white/40"
        />
        {error ? <p className="mt-2 text-xs text-amber-300">{error}</p> : null}
        <div className="mt-2 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="rounded-full px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] disabled:opacity-60"
            style={{ background: accent, color: "#12241b" }}
          >
            {saving ? "Saving…" : "Save name"}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setError("");
            }}
            className="rounded-full border border-white/15 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/60"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
      <button
        type="button"
        onClick={() => {
          setValue(name || "");
          setError("");
          setEditing(true);
        }}
        data-testid="guest-change-name"
        className="rounded-full border px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.16em]"
        style={{ borderColor: `${accent}66`, color: accent }}
      >
        Change name
      </button>
      <button
        type="button"
        onClick={onLeave}
        disabled={busy}
        data-testid="guest-leave"
        className="rounded-full border border-white/15 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/60 disabled:opacity-60"
      >
        Leave party
      </button>
    </div>
  );
}