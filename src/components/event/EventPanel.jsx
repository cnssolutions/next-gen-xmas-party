import GuestPresence from "@/components/event/GuestPresence";
import QrBlock from "@/components/event/QrBlock";
import { fontStack, guestLink, isUsableGuestUrl } from "@/lib/eventSettings";

function ArrowRight() {
  return (
    <svg
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

/**
 * The welcome copy that lives inside the dark green wall.
 * Sizes are container-relative, so the same component is correct on a phone,
 * in an admin preview, and on a 16:9 projector.
 */
export default function EventPanel({ settings, mode = "wide", projector = false, presence = null }) {
  const s = settings;
  const narrow = mode === "narrow";
  const reference = narrow ? 342 : Math.max(160, s.panel_width * 12.8 - 2 * s.panel_padding);
  const factor = narrow ? 0.72 : 1;
  const u = (px) => `${((px * factor * 100) / reference).toFixed(3)}cqw`;

  const centered = s.text_align === "center";
  const ready = isUsableGuestUrl(s.guest_url);
  const href = guestLink(s);
  const external = ready;
  const showJoin = s.show_join_button && !projector;

  return (
    <div
      className="flex w-full flex-col"
      style={{
        containerType: "inline-size",
        height: narrow ? "auto" : "100%",
        justifyContent: narrow ? "flex-start" : "center",
        alignItems: centered ? "center" : "flex-start",
        textAlign: centered ? "center" : "left",
        fontFamily: fontStack(s.font_family),
        color: s.text_color,
        gap: u(s.text_size * 0.34),
      }}
    >
      <h1
        style={{
          margin: 0,
          fontSize: u(s.text_size),
          lineHeight: 1.05,
          fontWeight: 600,
          letterSpacing: "-0.015em",
          textWrap: "balance",
        }}
      >
        {s.heading}
      </h1>

      {s.description ? (
        <p
          style={{
            margin: 0,
            maxWidth: "23em",
            fontSize: u(s.text_size * 0.36),
            lineHeight: 1.55,
            opacity: 0.85,
          }}
        >
          {s.description}
        </p>
      ) : null}

      {s.show_status && s.status_text ? (
        <span
          className="inline-flex items-center"
          style={{
            border: `1px solid ${s.accent_color}66`,
            background: "rgba(5,14,10,0.35)",
            borderRadius: "999px",
            padding: `${u(s.text_size * 0.16)} ${u(s.text_size * 0.4)}`,
            fontSize: u(s.text_size * 0.25),
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            fontWeight: 600,
          }}
        >
          <span
            style={{
              width: u(s.text_size * 0.13),
              height: u(s.text_size * 0.13),
              borderRadius: "999px",
              background: s.accent_color,
              marginRight: u(s.text_size * 0.2),
            }}
          />
          {s.status_text}
        </span>
      ) : null}

      {s.show_qr || presence ? (
        <div
          className="flex flex-wrap items-center"
          style={{
            gap: u(s.text_size * 0.34),
            justifyContent: centered ? "center" : "flex-start",
          }}
        >
          {s.show_qr ? (
            <QrBlock
              url={href}
              ready={ready}
              size={u(s.qr_size)}
              caption={s.qr_caption}
              showCaption={s.show_qr_caption}
              accent={s.accent_color}
              labelSize={u(s.text_size * 0.22)}
            />
          ) : null}
          {presence ? (
            <GuestPresence
              count={presence.active || 0}
              names={(presence.recent || []).map((join) => join.name)}
              accent={s.accent_color}
              color={s.text_color}
              font={fontStack(s.font_family)}
              bigSize={u(s.text_size * 1.4)}
              labelSize={u(s.text_size * 0.24)}
              nameSize={u(s.text_size * 0.42)}
              align={centered ? "center" : "left"}
            />
          ) : null}
        </div>
      ) : null}

      {showJoin ? (
        <a
          href={href}
          target={external ? "_blank" : undefined}
          rel={external ? "noreferrer" : undefined}
          className="inline-flex items-center justify-center transition hover:brightness-105 active:scale-[0.99]"
          style={{
            gap: u(s.text_size * 0.16),
            background: s.accent_color,
            color: "#12241b",
            borderRadius: "999px",
            padding: `${u(s.text_size * 0.3)} ${u(s.text_size * 0.62)}`,
            fontSize: u(s.text_size * 0.34),
            fontWeight: 600,
            letterSpacing: "0.01em",
            boxShadow: "0 14px 34px rgba(0,0,0,0.35)",
            textDecoration: "none",
          }}
        >
          {s.join_button_label}
          <ArrowRight />
        </a>
      ) : null}
    </div>
  );
}