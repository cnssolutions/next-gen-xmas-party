import { qrImageUrl } from "@/lib/eventSettings";

/** Real, scannable QR on a solid white square. */
export default function QrBlock({ url, ready, size, caption, showCaption, accent, labelSize }) {
  return (
    <div className="flex flex-col items-center" style={{ gap: labelSize }}>
      <div
        style={{
          width: size,
          height: size,
          background: "#ffffff",
          padding: "7%",
          borderRadius: "0.4rem",
          boxShadow: "0 18px 45px rgba(0,0,0,0.45)",
        }}
      >
        {ready ? (
          <img
            src={qrImageUrl(url)}
            alt="QR code to join the Christmas party"
            style={{ width: "100%", height: "100%", display: "block" }}
          />
        ) : (
          <div
            className="flex items-center justify-center text-center"
            style={{
              width: "100%",
              height: "100%",
              border: "1px dashed #cfc8b8",
              borderRadius: "0.25rem",
              color: "#8b8577",
              fontSize: "0.6rem",
              lineHeight: 1.35,
              padding: "0.35rem",
            }}
          >
            Guest link needed
          </div>
        )}
      </div>
      {showCaption && caption ? (
        <span
          style={{
            color: accent,
            fontSize: labelSize,
            letterSpacing: "0.24em",
            textTransform: "uppercase",
            fontWeight: 600,
          }}
        >
          {caption}
        </span>
      ) : null}
    </div>
  );
}