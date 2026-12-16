import { ChevronLeft, ChevronRight } from "lucide-react";
import { msg } from "@/lib/i18n";
import { IconAction } from "@/components/ui/icon-action";
import type { Session } from "@/modules/identity/api";
export type BusinessProps = { session: Session; canReview: boolean };
export function Paging({
  older,
  newer,
}: {
  older?: () => void;
  newer?: () => void;
}) {
  if (!older && !newer) return null;
  return (
    <div className="op-pages">
      <IconAction label={msg("上一页")} disabled={!newer} onClick={newer}>
        <ChevronLeft />
      </IconAction>
      <IconAction label={msg("下一页")} disabled={!older} onClick={older}>
        <ChevronRight />
      </IconAction>
    </div>
  );
}
export function Inspect({ label, open }: { label: string; open: () => void }) {
  return (
    <IconAction label={label} onClick={open}>
      <ChevronRight size={18} />
    </IconAction>
  );
}
