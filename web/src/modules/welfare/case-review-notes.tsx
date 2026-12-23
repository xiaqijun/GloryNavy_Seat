import { useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { msg } from "@/lib/i18n";
import "./case-review-notes.css";

export function ReviewNote({ label, value }: { label: string; value: string }) {
  const id = useId();
  const body = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const text = body.current;
    if (!text || expanded) return;
    const measure = () => setClipped(text.scrollHeight > text.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    return () => observer.disconnect();
  }, [expanded, value]);
  const action = expanded ? msg("收起") : msg("显示更多");
  const Icon = expanded ? ChevronUp : ChevronDown;
  return (
    <div className="case-review-note">
      <span id={id} ref={body} className="case-note-body" data-expanded={expanded}>{value}</span>
      {(clipped || expanded) && (
        <button
          type="button"
          aria-label={action + " · " + label}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          <Icon size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
