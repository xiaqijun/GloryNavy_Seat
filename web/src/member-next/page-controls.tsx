import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { msg } from "@/lib/i18n";

// A cursor does not imply a total. Only display a number when the caller
// knows it, and never infer a page count from the size of a response.
export function PageControls({
  back,
  next,
  page,
  pages,
  busy = false,
  className = "",
}: {
  back?: () => void;
  next?: () => void;
  page?: number;
  pages?: number;
  busy?: boolean;
  className?: string;
}) {
  // An explicit page keeps the wallet footer in place on a short result.
  if (!back && !next && page == null) return null;
  return (
    <nav
      className={`mn-page-controls ${className}`.trim()}
      aria-label={msg("分页")}
    >
      <IconAction label={msg("上一页")} disabled={busy || !back} onClick={back}>
        <ChevronLeft />
      </IconAction>
      {page != null && (
        <b aria-live="polite">{pages == null ? page : `${page} / ${pages}`}</b>
      )}
      <IconAction label={msg("下一页")} disabled={busy || !next} onClick={next}>
        <ChevronRight />
      </IconAction>
    </nav>
  );
}
