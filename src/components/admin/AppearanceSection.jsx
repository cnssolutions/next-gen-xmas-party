import { toast } from "sonner";
import {
  ColorField,
  RangeField,
  SectionCard,
  SelectField,
  TextField,
} from "@/components/admin/AdminFields";
import PreviewPane from "@/components/admin/PreviewPane";
import {
  ALIGN_OPTIONS,
  FONT_OPTIONS,
  MOBILE_LAYOUT_OPTIONS,
  guestLink,
  isUsableGuestUrl,
} from "@/lib/eventSettings";

export default function AppearanceSection({ draft, update }) {
  const usable = isUsableGuestUrl(draft.guest_url);

  const useThisAddress = () => {
    const candidate = `${window.location.origin}/join`;
    if (isUsableGuestUrl(candidate)) {
      update({ guest_url: candidate });
      toast.success("Guest link filled in. Check it before saving.");
    } else {
      toast.error("This preview address can't be used. Paste your published /join link.");
    }
  };

  const testLink = () => {
    if (!usable) {
      toast.error("Add a published guest link first.");
      return;
    }
    window.open(draft.guest_url.trim(), "_blank", "noopener");
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title="Guest link and QR"
        description="The QR code and the join button both point at this saved address."
      >
        <TextField
          label="Guest URL"
          value={draft.guest_url}
          onChange={(v) => update({ guest_url: v })}
          placeholder="https://your-app.base44.app/join"
          hint="Use your published /join address. Editor previews and localhost are never encoded."
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={useThisAddress}
            className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs text-white/65 transition hover:text-white"
          >
            Use this app&rsquo;s address
          </button>
          <button
            type="button"
            onClick={testLink}
            disabled={!usable}
            className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs text-white/65 transition hover:text-white disabled:opacity-40"
          >
            Test guest link
          </button>
        </div>
        {usable ? (
          <p className="text-xs text-emerald-300/70">Setup ready. The QR encodes this address.</p>
        ) : (
          <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
            Setup needed: publish the app, then paste its /join address here. Until then the QR shows a
            placeholder and the join button opens the guest page directly.
          </p>
        )}
        <RangeField
          label="QR size"
          value={draft.qr_size}
          onChange={(v) => update({ qr_size: v })}
          min={60}
          max={320}
          step={2}
        />
      </SectionCard>

      <SectionCard title="Type and colours">
        <SelectField
          label="Font"
          value={draft.font_family}
          onChange={(v) => update({ font_family: v })}
          options={FONT_OPTIONS.map((f) => ({ value: f.value, label: f.label }))}
        />
        <RangeField
          label="Heading text size"
          value={draft.text_size}
          onChange={(v) => update({ text_size: v })}
          min={24}
          max={110}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <ColorField
            label="Text colour"
            value={draft.text_color}
            onChange={(v) => update({ text_color: v })}
          />
          <ColorField
            label="Accent colour"
            value={draft.accent_color}
            onChange={(v) => update({ accent_color: v })}
          />
        </div>
      </SectionCard>

      <SectionCard title="Layout">
        <RangeField
          label="Left panel width"
          value={draft.panel_width}
          onChange={(v) => update({ panel_width: v })}
          min={25}
          max={70}
          suffix="%"
        />
        <RangeField
          label="Panel padding"
          value={draft.panel_padding}
          onChange={(v) => update({ panel_padding: v })}
          min={16}
          max={140}
        />
        <RangeField
          label="Background dimming"
          value={draft.dimming}
          onChange={(v) => update({ dimming: v })}
          min={0}
          max={80}
          suffix="%"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Text alignment"
            value={draft.text_align}
            onChange={(v) => update({ text_align: v })}
            options={ALIGN_OPTIONS}
          />
          <SelectField
            label="Phone layout"
            value={draft.mobile_layout}
            onChange={(v) => update({ mobile_layout: v })}
            options={MOBILE_LAYOUT_OPTIONS}
          />
        </div>
        <p className="text-xs text-white/30">
          Current guest destination: {usable ? guestLink(draft) : "not set yet"}
        </p>
      </SectionCard>

      <PreviewPane settings={draft} />
    </div>
  );
}