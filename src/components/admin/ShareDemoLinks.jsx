import { useEffect, useState } from "react";
import { toast } from "sonner";
import { publicAppOrigin } from "@/lib/eventSettings";

const LINKS = [
  { key: "demo", label: "Demo", path: "/projector?start=demo" },
  { key: "rehearsal", label: "Rehearsal", path: "/projector?start=rehearsal" },
];

const pill =
  "rounded-full border border-white/15 px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-white/55 transition hover:border-[#c9a45f]/60 hover:text-white";

/**
 * The two practice links as they should be shared: the published app's address,
 * never the editor preview, so anyone can open them without a login.
 */
export default function ShareDemoLinks() {
  const [origin, setOrigin] = useState("");

  useEffect(() => setOrigin(publicAppOrigin()), []);

  const copy = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied. Anyone can open it, no login needed.");
    } catch {
      toast.error("Select the link and copy it instead.");
    }
  };

  if (!origin) return null;

  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-black/25 p-3">
      <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">
        Share — no login needed
      </p>
      <div className="mt-2 space-y-2">
        {LINKS.map((link) => {
          const url = `${origin}${link.path}`;
          return (
            <div key={link.key} className="flex flex-wrap items-center gap-2">
              <span className="w-16 shrink-0 text-[10px] uppercase tracking-[0.14em] text-white/45">
                {link.label}
              </span>
              <code className="min-w-0 flex-1 truncate rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-[11px] text-white/55">
                {url}
              </code>
              <button type="button" onClick={() => copy(url)} className={pill}>
                Copy
              </button>
              <a href={url} target="_blank" rel="noreferrer" className={pill}>
                Open
              </a>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-white/30">
        The demo plays three questions on its own and loops. The rehearsal runs the whole lineup and
        waits for Next.
      </p>
    </div>
  );
}