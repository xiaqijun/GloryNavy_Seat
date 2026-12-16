import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { msg } from "@/lib/i18n";
import { paneSize } from "./data";

export function Split({
  kind,
  selected,
  list,
  details,
}: {
  kind: "events" | "members" | "fittings" | "feedback";
  selected: boolean;
  list: ReactNode;
  details: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(1200);
  const members = kind === "members";
  const key = "seat.member-next.pane." + kind;
  const [preferred, setPreferred] = useState<number | undefined>(() => {
    try {
      return Number(localStorage.getItem(key)) || undefined;
    } catch {
      return undefined;
    }
  });
  const { min, max, width } = paneSize(available, kind, preferred);
  const drag = useRef<{ id: number; start: number; size: number } | null>(null);
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setAvailable(el.clientWidth));
    observer.observe(el);
    setAvailable(el.clientWidth);
    return () => observer.disconnect();
  }, []);
  function resize(n?: number) {
    const next =
      n === undefined ? undefined : paneSize(available, kind, n).width;
    setPreferred(next);
    try {
      if (next === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, String(next));
    } catch {
      /* Private windows can disable preferences. */
    }
  }
  const sign = members ? -1 : 1;
  return (
    <div
      className="co-split"
      ref={container}
      data-pane={kind}
      data-selected={selected}
      style={{ "--side": width + "px" } as CSSProperties}
    >
      <div className="co-master">{list}</div>
      <div
        className="co-grip"
        tabIndex={0}
        role="separator"
        aria-orientation="vertical"
        aria-label={
          members
            ? msg("调整资料栏宽度")
            : kind === "feedback"
              ? msg("调整反馈栏宽度")
              : kind === "fittings"
                ? msg("调整方案栏宽度")
                : msg("调整活动栏宽度")
        }
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={width}
        onDoubleClick={() => resize()}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, start: e.clientX, size: width };
        }}
        onPointerMove={(e) => {
          const from = drag.current;
          if (from && from.id === e.pointerId)
            resize(from.size + sign * (e.clientX - from.start));
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") resize();
          else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
            resize(width + sign * (e.key === "ArrowLeft" ? -12 : 12));
          else return;
          e.preventDefault();
        }}
      />
      <div className="co-details">{details}</div>
    </div>
  );
}
