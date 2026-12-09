import { useRef } from "react";
import { cn } from "@/lib/utils";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * An absolutely positioned stage element given in stage percentages.
 * In edit mode it can be dragged and resized with the corner handle.
 */
export default function DraggableBox({
  x,
  y,
  w,
  onChange,
  editable = false,
  selected = false,
  onSelect,
  label,
  className,
  children,
}) {
  const ref = useRef(null);

  const start = (mode) => (event) => {
    if (!editable) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect?.();

    const rect = ref.current?.offsetParent?.getBoundingClientRect();
    if (!rect) return;

    const origin = { x, y, w };
    const startX = event.clientX;
    const startY = event.clientY;

    const move = (moveEvent) => {
      const dx = ((moveEvent.clientX - startX) / rect.width) * 100;
      const dy = ((moveEvent.clientY - startY) / rect.height) * 100;
      if (mode === "resize") {
        onChange?.({ w: Math.round(clamp(origin.w + dx, 4, 96) * 10) / 10 });
      } else {
        onChange?.({
          x: Math.round(clamp(origin.x + dx, -10, 95) * 10) / 10,
          y: Math.round(clamp(origin.y + dy, -10, 95) * 10) / 10,
        });
      }
    };

    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  return (
    <div
      ref={ref}
      className={cn("absolute", editable && "cursor-move", className)}
      style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, touchAction: "none" }}
      onPointerDown={start("move")}
    >
      {children}

      {editable ? (
        <>
          <span
            className={cn(
              "pointer-events-none absolute -inset-1 rounded-md border border-dashed transition",
              selected ? "border-[#c9a45f]" : "border-white/25",
            )}
          />
          {label ? (
            <span className="pointer-events-none absolute -top-5 left-0 rounded bg-[#c9a45f] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-[#12241b]">
              {label}
            </span>
          ) : null}
          {selected ? (
            <span
              onPointerDown={start("resize")}
              className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-[#0b1a14] bg-[#c9a45f]"
              style={{ touchAction: "none" }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}