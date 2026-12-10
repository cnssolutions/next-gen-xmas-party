import { createFileRoute } from "@tanstack/react-router";
import { applyHostAction, forgetCaches, readStateCached } from "@/lib/show-fns";
import { toPublicState, showLineup } from "@/lib/showState";
import { DEFAULT_SETTINGS, normalizeSettings } from "@/lib/eventSettings";
import { rows } from "@/lib/awards";

const SIM = "sim";

async function snap(base44) {
  forgetCaches();
  const state = await readStateCached(base44, SIM);
  const pub = toPublicState(state);
  return {
    status: pub.votingStatus,
    mode: pub.votingMode,
    show: pub.showKind,
    phase: pub.phase,
    index: pub.index,
    uid: pub.currentAwardUid,
    started: pub.phaseStartedAt,
    id: state?.id,
  };
}

export const Route = createFileRoute("/api/public-routes/probe")({
  server: {
    handlers: {
      POST: async ({ context }) => {
        const base44 = context.getBase44().asServiceRole;
        const log = [];

        const settingsRows = await base44.entities.EventSettings.filter({ config_key: "main" }, { limit: 2 });
        const settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...(rows(settingsRows)[0] || {}) });
        const awards = await base44.entities.Award.list({ limit: 200 });
        const lineup = showLineup(rows(awards));

        log.push({ step: "settings", mode: settings.mode, t_nominees: settings.t_nominees, lineup: lineup.map((a) => a.question) });

        await applyHostAction(base44, "clear_event", undefined, SIM);
        log.push({ step: "clear_event", state: await snap(base44) });

        await applyHostAction(base44, "set_voting_mode", "live", SIM);
        await applyHostAction(base44, "set_joining", true, SIM);
        await applyHostAction(base44, "start_live", undefined, SIM);
        log.push({ step: "start_live", state: await snap(base44) });

        await applyHostAction(base44, "close_voting", undefined, SIM);
        log.push({ step: "close_voting", state: await snap(base44) });

        const next1 = await applyHostAction(base44, "next", undefined, SIM);
        log.push({ step: "next#1", ok: next1.ok, state: await snap(base44) });

        const next2 = await applyHostAction(base44, "next", undefined, SIM);
        log.push({ step: "next#2", ok: next2.ok, state: await snap(base44) });

        const open = await applyHostAction(base44, "open_voting", undefined, SIM);
        log.push({ step: "open_voting", ok: open.ok, state: await snap(base44) });

        return Response.json({
          log: log.map((entry) => ({
            step: entry.step,
            ok: entry.ok,
            status: entry.state?.status,
            phase: entry.state?.phase,
            index: entry.state?.index,
            uid: entry.state?.uid ? entry.state.uid.slice(0, 8) : "",
            show: entry.state?.show,
            started: entry.state?.started,
          })),
          lineup: lineup.map((a) => a.uid.slice(0, 8)),
        });
      },
    },
  },
});