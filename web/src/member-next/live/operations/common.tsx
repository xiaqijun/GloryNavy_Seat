import { ChevronRight } from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { PageControls } from "../../page-controls";
import type { Session } from "@/modules/identity/api";
export type BusinessProps = { session: Session; canReview: boolean };
export function Paging({
  older,
  newer,
}: {
  older?: () => void;
  newer?: () => void;
}) {
  return <PageControls className="op-pages" back={newer} next={older} />;
}
export function Inspect({ label, open }: { label: string; open: () => void }) {
  return (
    <IconAction data-grid-action="more" label={label} onClick={open}>
      <ChevronRight size={18} />
    </IconAction>
  );
}
