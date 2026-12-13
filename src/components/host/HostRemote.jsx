const BTN =
  "rounded-xl px-3 py-3 text-xs font-semibold uppercase tracking-[0.12em] transition disabled:opacity-40";
const SOFT = "border border-white/15 bg-white/[0.04] text-white/75 hover:text-white";
const GOLD = "bg-[#c9a45f] text-[#12241b] hover:brightness-105";

/**
 * The remote that sits right under the live screen: the four buttons a host
 * reaches for, then the one that opens or closes voting for the question on air.
 */
export default function HostRemote({ state, busy, onAction }) {
  const live = state?.showKind === "live";
  const votingOpen = state?.votingStatus === "open";
  const onResults = state?.phase === "results";

  return (
    <section className="mt-2 rounded-2xl border border-white/10 bg-white/[0.03] p-2">
      {live ? (
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => onAction("back")}
            disabled={busy}
            className={`${BTN} ${SOFT}`}
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => onAction(state?.paused ? "resume" : "pause")}
            disabled={busy}
            className={`${BTN} ${SOFT}`}
          >
            {state?.paused ? "Resume" : "Pause"}
          </button>
          <button
            type="button"
            onClick={() => onAction("next")}
            disabled={busy}
            className={`${BTN} ${SOFT}`}
          >
            Next
          </button>
          <button
            type="button"
            onClick={() => onAction("end")}
            disabled={busy}
            className={`${BTN} ${SOFT}`}
          >
            End
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onAction("start_live")}
          disabled={busy}
          className={`${BTN} ${GOLD} w-full`}
        >
          Start live show
        </button>
      )}

      <button
        type="button"
        onClick={() => onAction(votingOpen ? "close_voting" : "open_voting")}
        disabled={busy}
        className={`${BTN} ${votingOpen ? GOLD : SOFT} mt-2 w-full`}
      >
        {votingOpen
          ? "Close voting"
          : state?.votingMode === "pre"
            ? "Open pre-voting"
            : "Open voting"}
      </button>

      {live && onResults ? (
        <button
          type="button"
          onClick={() => onAction("reveal_winner")}
          disabled={busy}
          className={`${BTN} ${GOLD} mt-2 w-full`}
        >
          Reveal winner
        </button>
      ) : null}

      {live ? (
        <button
          type="button"
          onClick={() => onAction("play_egg")}
          disabled={busy}
          className={`${BTN} ${SOFT} mt-2 w-full`}
        >
          Play Easter egg
        </button>
      ) : null}
    </section>
  );
}