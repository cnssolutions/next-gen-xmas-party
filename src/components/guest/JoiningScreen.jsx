/**
 * Shown from the moment Join is pressed until the room confirms the guest.
 * A busy room can take a few seconds, so the guest is told what is happening
 * instead of being handed a button to press again.
 */
export default function JoiningScreen({ name, accent, font, color }) {
  return (
    <div style={{ fontFamily: font, color }} data-testid="guest-joining">
      <div className="mb-4 flex items-center justify-center gap-1.5" aria-hidden="true">
        {[0, 1, 2].map((dot) => (
          <span
            key={dot}
            className="h-1.5 w-1.5 animate-pulse rounded-full"
            style={{ background: accent, animationDelay: `${dot * 180}ms` }}
          />
        ))}
      </div>
      <h1 className="text-2xl font-semibold leading-tight">Connecting you to the party…</h1>
      <p className="mt-3 text-sm opacity-70">
        Hold on a moment while we find you a seat. Keep this page open — you are in as soon as the
        room answers.
      </p>
      {name ? (
        <span
          className="mt-6 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em]"
          style={{ borderColor: `${accent}66`, color: accent }}
          data-testid="guest-joining-name"
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
          Joining as {name}
        </span>
      ) : null}
    </div>
  );
}