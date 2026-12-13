import { memo } from "react";
import { X } from "lucide-react";

/**
 * Who is in the room. Split out and memoised so the host screen's twice-a-second
 * clock redraw never re-renders every guest row on a phone.
 */
function GuestList({ participants, busy, onRemove }) {
  if (!participants.length) {
    return <p className="py-3 text-center text-xs text-white/35">No one has joined yet.</p>;
  }

  return participants.map((person) => (
    <div
      key={person.id}
      className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-sm"
    >
      <span className="flex min-w-0 items-center gap-2">
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ background: person.active ? "#6ee7b7" : "rgba(255,255,255,0.25)" }}
        />
        <span className="truncate">{person.name}</span>
      </span>
      <span className="flex items-center gap-2">
        <span className="text-[10px] uppercase tracking-[0.14em] text-white/40">
          {person.status === "submitted"
            ? "Submitted"
            : person.status === "draft"
              ? "In progress"
              : "Not started"}
        </span>
        <button
          type="button"
          onClick={() => onRemove("remove_guest", person.id)}
          disabled={busy}
          aria-label={`Remove ${person.name}`}
          title="Remove this guest"
          className="rounded-full p-1 text-white/25 transition hover:bg-red-400/10 hover:text-red-300 disabled:opacity-40"
        >
          <X size={13} />
        </button>
      </span>
    </div>
  ));
}

export default memo(GuestList);