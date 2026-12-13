import { phaseElapsedMs, toPublicState } from "./state.js";
// The reveal build the screens animate, kept in step with src/lib/reveal.js.
const REVEAL_FILL_MS = 8000;
export const ACTIONS = ["start_live", "open_voting", "close_voting", "reveal", "reveal_winner", "next", "back", "pause", "resume", "end", "restart", "set_joining", "set_voting_mode", "set_welcome_messages", "set_music_muted", "set_music_paused", "set_music_playing", "set_music_stopped", "remove_guest", "clear_guests", "clear_event", "play_egg"];
export function actionPatch(state, lineup, action, value) {
  const current = toPublicState(state);
  const now = Date.now();
  const elapsed = phaseElapsedMs(current, now);
  const patch = {};
  const phase = (index, voting) => Object.assign(patch, { index, current_award_uid: lineup[index]?.uid || "", phase: "question", paused: false, phase_started_at: now, phase_offset_ms: 0, voting_status: voting });
  switch (action) {
    case "start_live": phase(0, current.votingMode === "pre" ? "closed" : "open"); patch.show_kind = "live"; break;
    case "open_voting": if (current.votingMode === "live") phase(Math.min(current.index, lineup.length - 1), "open"); else patch.voting_status = "open"; break;
    case "next": case "back": {
      const onAir = lineup.findIndex(a => a.uid === current.currentAwardUid);
      const from = onAir < 0 ? current.index : onAir;
      phase(Math.max(0, Math.min(lineup.length - 1, from + (action === "next" ? 1 : -1))), current.votingMode === "live" ? "open" : "closed"); break;
    }
    case "reveal": Object.assign(patch, { phase: "results", paused: false, phase_started_at: now, phase_offset_ms: 0 }); break;
    // Straight to the winner: the build is already complete when a screen reads it.
    case "reveal_winner": Object.assign(patch, { phase: "results", paused: false, phase_started_at: now - REVEAL_FILL_MS, phase_offset_ms: 0 }); break;
    case "pause": Object.assign(patch, { paused: true, phase_offset_ms: elapsed }); break;
    case "resume": Object.assign(patch, { paused: false, phase_started_at: now }); break;
    case "end": Object.assign(patch, { show_kind: "", phase: "question", paused: false, phase_started_at: 0, phase_offset_ms: 0, index: 0, current_award_uid: "" }); break;
    case "set_joining": patch.joining_open = value === true; break;
    case "set_voting_mode": Object.assign(patch, { voting_mode: value === "pre" ? "pre" : "live", voting_status: "waiting" }); break;
    case "set_welcome_messages": patch.welcome_messages = value === true; break;
    case "set_music_muted": patch.music_muted = value === true; break;
    case "set_music_paused":
      if (value === true) { patch.music_stopped = false; if (!state.music_paused) Object.assign(patch, { music_paused: true, music_paused_at: now }); break; }
      if (state.music_paused) Object.assign(patch, { music_paused: false, music_paused_at: 0, music_shift_ms: (Number(state.music_shift_ms) || 0) + Math.max(0, now - (Number(state.music_paused_at) || now)) }); break;
    case "set_music_playing":
      if (state.music_paused) patch.music_shift_ms = (Number(state.music_shift_ms) || 0) + Math.max(0, now - (Number(state.music_paused_at) || now));
      Object.assign(patch, { music_paused: false, music_paused_at: 0, music_stopped: false }); break;
    case "set_music_stopped": patch.music_stopped = value === true; if (value === true) Object.assign(patch, { music_paused: false, music_paused_at: 0 }); break;
    case "play_egg": {
      const award = lineup.find(a => a.uid === current.currentAwardUid) || lineup[current.index];
      const moment = current.phase === "results" ? elapsed >= 8000 ? "winner" : "results" : "question";
      if (!(award?.bg_videos || []).some(v => v.moment === moment && v.video_id && v.start === "manual")) return { error: "no_egg" };
      patch.bg_cue = `${award.uid}|${moment}|${now}`; break;
    }
    default: break;
  }
  if (patch.bg_cue === undefined && ("index" in patch || "phase" in patch || "show_kind" in patch)) patch.bg_cue = "";
  return { patch };
}