import { closesAtFor, toPublicState } from "@/lib/showState";

/**
 * What a guest's screen should show, worked out on the phone itself.
 *
 * The show state arrives over the live socket, so a new question, a closed vote
 * or a restart is drawn without asking the server for anything. The server sends
 * the lineup once when the phone joins; after that the screen follows the room.
 */
export function screenFromState(state, base) {
  const lineup = base?.lineup || [];
  const picks = base?.myPicks || {};
  const open = state.votingStatus === "open";

  let currentAward = null;
  let awards = [];
  if (open) {
    if (state.votingMode === "pre") {
      awards = lineup;
    } else if (state.phase === "question") {
      currentAward =
        lineup.find((award) => award.uid === state.currentAwardUid) || lineup[state.index] || null;
    }
  }

  return {
    started: state.showKind === "live",
    joiningOpen: state.joiningOpen,
    votingStatus: state.votingStatus,
    votingMode: state.votingMode,
    phase: state.phase,
    welcomeMessages: state.welcomeMessages,
    currentAward,
    awards,
    myPick: currentAward ? picks[currentAward.uid] || "" : "",
    // Recomputed from the pushed record, so a new question carries its own
    // deadline instead of the one that has already run out.
    votingClosesAt: closesAtFor(state, base?.windowMs),
  };
}

/** The same screen, straight from a pushed ShowState record. */
export function screenFromRecord(record, base) {
  return screenFromState(toPublicState(record), base);
}