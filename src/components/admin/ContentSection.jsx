import { SectionCard, TextField, ToggleRow } from "@/components/admin/AdminFields";

export default function ContentSection({ draft, update }) {
  return (
    <div className="space-y-5">
      <SectionCard
        title="Welcome screen"
        description="The copy on the fireplace wall, on the home page and on the projector."
      >
        <TextField label="Heading" value={draft.heading} onChange={(v) => update({ heading: v })} />
        <TextField
          label="Description"
          multiline
          rows={4}
          value={draft.description}
          onChange={(v) => update({ description: v })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="QR caption"
            value={draft.qr_caption}
            onChange={(v) => update({ qr_caption: v })}
          />
          <TextField
            label="Join button label"
            value={draft.join_button_label}
            onChange={(v) => update({ join_button_label: v })}
          />
        </div>
        <TextField
          label="Waiting status"
          value={draft.status_text}
          onChange={(v) => update({ status_text: v })}
        />
      </SectionCard>

      <SectionCard
        title="Show or hide"
        description="Turn each piece on or off without deleting its text."
      >
        <ToggleRow label="QR code" checked={draft.show_qr} onChange={(v) => update({ show_qr: v })} />
        <ToggleRow
          label="QR caption"
          checked={draft.show_qr_caption}
          onChange={(v) => update({ show_qr_caption: v })}
        />
        <ToggleRow
          label="Join on this phone button"
          hint="Shown on phones and home, hidden on the projector."
          checked={draft.show_join_button}
          onChange={(v) => update({ show_join_button: v })}
        />
        <ToggleRow
          label="Waiting status"
          checked={draft.show_status}
          onChange={(v) => update({ show_status: v })}
        />
      </SectionCard>

      <SectionCard
        title="Guest confirmation"
        description="What a guest sees right after scanning the code."
      >
        <TextField
          label="Guest heading"
          value={draft.join_heading}
          onChange={(v) => update({ join_heading: v })}
        />
        <TextField
          label="Guest message"
          multiline
          rows={2}
          value={draft.join_message}
          onChange={(v) => update({ join_message: v })}
        />
      </SectionCard>
    </div>
  );
}