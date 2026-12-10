import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { SectionCard, TextField, ToggleRow } from "@/components/admin/AdminFields";
import { hostAction } from "@/lib/show-fns";
import { isUsableGuestUrl, qrImageUrl } from "@/lib/eventSettings";

const BTN =
  "rounded-xl px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition disabled:opacity-40";
const SOFT =
  "rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-white/70 transition hover:text-white disabled:opacity-40";

export const PUBLISHED_JOIN = "https://nextgenparty.base44.app/join";

export function guestUrlFor(settings) {
  const raw = (settings?.guest_url || "").trim();
  return isUsableGuestUrl(raw) ? raw : PUBLISHED_JOIN;
}

export default function EventSection({ draft, update, summary, onChanged }) {
  const act = useServerFn(hostAction);
  const [busy, setBusy] = useState("");

  const state = summary?.state;
  const counts = summary?.counts || { joined: 0, complete: 0, current: 0 };
  const link = guestUrlFor(draft);

  const run = async (action, value) => {
    if (
      action === "clear_event" &&
      !window.confirm("Clear every ballot, participant and result? This cannot be undone.")
    )
      return;
    setBusy(action);
    try {
      const result = await act({ data: { action, value } });
      if (result?.ok === false) toast.error("That did not work.");
      else if (result?.message) toast.success(result.message);
      onChanged?.();
    } catch {
      toast.error("No answer from the server. Try again.");
    } finally {
      setBusy("");
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Guest link copied.");
    } catch {
      toast.error("Copy failed. Select the link and copy it by hand.");
    }
  };

  const downloadQr = async () => {
    try {
      const response = await fetch(qrImageUrl(link));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "next-gen-xmas-join-qr.png";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      window.open(qrImageUrl(link), "_blank", "noopener");
    }
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title="Guest QR code"
        description="This is the published join link, so it works from any phone, not just this computer."
      >
        <div className="flex flex-col gap-4 sm:flex-row">
          <img
            src={qrImageUrl(link)}
            alt="Guest join QR code"
            className="h-40 w-40 shrink-0 rounded-xl bg-white p-2"
          />
          <div className="min-w-0 flex-1 space-y-3">
            <p className="break-all rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/70">
              {link}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={copyLink} className={`${BTN} bg-[#c9a45f] text-[#12241b]`}>
                Copy guest link
              </button>
              <button type="button" onClick={downloadQr} className={SOFT}>
                Download QR
              </button>
              <a href={link} target="_blank" rel="noreferrer" className={SOFT}>
                Open guest page
              </a>
            </div>
            <p className="text-xs">
              Guest access is{" "}
              <span className={state?.joiningOpen ? "text-emerald-300" : "text-amber-300"}>
                {state?.joiningOpen ? "open" : "closed"}
              </span>
              {" · "}
              {counts.active ?? 0} here now · {counts.joined} joined in total
            </p>
          </div>
        </div>
        <TextField
          label="Guest link"
          value={draft.guest_url || ""}
          onChange={(value) => update({ guest_url: value })}
          hint="Leave blank to use the published link above. Save changes to apply."
        />
      </SectionCard>

      <SectionCard
        title="Voting mode"
        description="Live voting asks one question at a time. Pre-voting collects one full ballot before the ceremony."
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => run("set_voting_mode", "live")}
            disabled={!!busy}
            className={`${BTN} ${
              state?.votingMode !== "pre" ? "bg-[#c9a45f] text-[#12241b]" : SOFT
            }`}
          >
            Live voting
          </button>
          <button
            type="button"
            onClick={() => run("set_voting_mode", "pre")}
            disabled={!!busy}
            className={`${BTN} ${state?.votingMode === "pre" ? "bg-[#c9a45f] text-[#12241b]" : SOFT}`}
          >
            Pre-voting
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Voting</p>
            <p className="mt-0.5 text-white/75">
              {state?.votingStatus === "open"
                ? "Open"
                : state?.votingStatus === "closed"
                  ? "Closed"
                  : "Not open yet"}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">
              {state?.votingMode === "pre" ? "Ballots complete" : "Votes this question"}
            </p>
            <p className="mt-0.5 text-white/75">
              {state?.votingMode === "pre" ? counts.complete : counts.current}
            </p>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Guest access"
        description="Joining is separate from voting. A late guest can still join and vote on the open question."
      >
        <ToggleRow
          label="Allow new guests to join"
          hint="Close this any time; guests already in keep voting"
          checked={state?.joiningOpen !== false}
          onChange={(value) => run("set_joining", value)}
        />
        <ToggleRow
          label="Show welcome messages"
          hint="“Jessica joined the party!” on the welcome screen. Names only, never votes."
          checked={state?.welcomeMessages !== false}
          onChange={(value) => run("set_welcome_messages", value)}
        />
        <p className="text-xs text-white/35">
          {counts.active ?? 0} guests here now · {counts.joined} joined in total ·{" "}
          {counts.complete} ballots submitted
        </p>
      </SectionCard>

      <SectionCard
        title="Run the show"
        description="The host screen is phone-friendly and keeps the projector in step."
      >
        <div className="flex flex-wrap gap-2">
          <a href="/host" target="_blank" rel="noreferrer" className={`${BTN} bg-[#c9a45f] text-[#12241b]`}>
            Open host screen
          </a>
          <a href="/projector" target="_blank" rel="noreferrer" className={SOFT}>
            Open projector
          </a>
          <a href="/projector?start=rehearsal" target="_blank" rel="noreferrer" className={SOFT}>
            Rehearse the show
          </a>
          <a href="/projector?start=demo" target="_blank" rel="noreferrer" className={SOFT}>
            Demo: 3 rounds
          </a>
        </div>
        <p className="text-xs text-white/35">
          The demo starts on its own and plays the first 3 questions with 20 practice votes each.
          A rehearsal runs the whole lineup with the same practice votes. Neither touches real
          ballots, results or guests.
        </p>
        <button
          type="button"
          onClick={() => run("clear_event")}
          disabled={!!busy}
          className="rounded-xl border border-red-400/30 px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-red-300 transition hover:bg-red-400/10 disabled:opacity-40"
        >
          Clear event data
        </button>
      </SectionCard>

      <SectionCard
        title="Test the app at scale"
        description="Real browser sessions, on their own isolated event: open the Diagnostics tab to start a test run and watch it live."
      >
        <p className="text-xs text-white/35">
          The test event runs the same join, question and vote code as the party, on separate guests,
          ballots and results. Nothing it does can reach the real event.
        </p>
      </SectionCard>
    </div>
  );
}