import { useState } from "react";

export default function JoinForm({
  joiningOpen,
  busy,
  error,
  initialName = "",
  onJoin,
  accent,
  font,
  color,
}) {
  // The name the guest already typed, so a retry never asks for it again.
  const [name, setName] = useState(initialName);
  const [touched, setTouched] = useState(false);

  if (!joiningOpen) {
    return (
      <div style={{ fontFamily: font, color }} data-testid="guest-join-closed">
        <h1 className="text-3xl font-semibold leading-tight">Joining is closed</h1>
        <p className="mt-3 text-sm opacity-70">
          The host has closed new guests for tonight. Ask a host to reopen joining if you still need
          to vote.
        </p>
      </div>
    );
  }

  const tooShort = name.trim().length < 2;

  return (
    <div className="w-full" style={{ fontFamily: font, color }}>
      <h1 className="text-3xl font-semibold leading-tight">Join the party</h1>
      <p className="mt-2 text-sm opacity-70">
        Type the name the host will see. Your votes stay private.
      </p>
      <form
        className="mt-6 space-y-3"
        data-testid="guest-join-form"
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (tooShort || busy) return;
          onJoin(name.trim());
        }}
      >
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Your name"
          maxLength={24}
          autoComplete="given-name"
          name="display_name"
          data-testid="guest-name-input"
          className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-base text-white outline-none placeholder:text-white/30 focus:border-[#c9a45f]/70"
        />
        {touched && tooShort ? (
          <p className="text-xs text-amber-300">Please type at least two letters.</p>
        ) : null}
        {error ? (
          <p className="text-xs" style={{ color: "#f0a5a5" }}>
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          data-testid="guest-join-submit"
          className="w-full rounded-full px-5 py-3 text-sm font-semibold transition disabled:opacity-50"
          style={{ background: accent, color: "#12241b" }}
        >
          {busy ? "Joining…" : error ? "Retry" : "Join the party"}
        </button>
      </form>
    </div>
  );
}