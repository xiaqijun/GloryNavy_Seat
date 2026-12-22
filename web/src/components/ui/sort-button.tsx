import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { msg } from "@/lib/i18n";

export type SortDirection = "ascending" | "descending";

// Desktop headers expose aria-sort. Compact lists have no column headers,
// so their buttons announce both the active column and its direction.
export function SortButton({
  column,
  label,
  order,
  compact,
  className,
  hint,
  disabled,
  onClick,
}: {
  column: string;
  label: string;
  order?: SortDirection;
  compact: boolean;
  className: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const Icon = !order
    ? ArrowUpDown
    : order === "descending"
      ? ArrowDown
      : ArrowUp;
  const direction = order && msg(order === "descending" ? "降序" : "升序");
  return (
    <button
      type="button"
      className={className}
      data-grid-sort={column}
      data-sorted={!!order}
      aria-pressed={compact ? !!order : undefined}
      aria-label={
        hint || compact
          ? [hint, label, direction].filter(Boolean).join(" · ")
          : undefined
      }
      disabled={disabled}
      onClick={onClick}
    >
      {label}
      <Icon size={15} aria-hidden />
    </button>
  );
}
