import type { Key, ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import { StateBlock, type ViewState } from "./ui";

export type Column<Row> = {
  id: string;
  label: string;
  width?: string;
  align?: "right" | "left";
  sortable?: boolean;
  cell: (item: Row) => ReactNode;
};
export type SortOrder = { column: string; descending: boolean };
type TableProps<Row> = {
  label: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (item: Row) => Key;
  sort?: SortOrder;
  onSort?: (sort: SortOrder) => void;
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
  status?: {
    state: ViewState;
    title: string;
    action?: string;
    onAction?: () => void;
  };
  mobileRow?: (item: Row) => ReactNode;
};
// The caller owns sorting and paging, so server-side results are never re-sorted here.
export function DataTable<Row>({
  columns,
  label,
  rows,
  rowKey,
  page,
  size,
  total,
  onPage,
  status,
  sort,
  onSort,
  mobileRow,
}: TableProps<Row>) {
  const pages = Math.max(1, Math.ceil(total / size));
  const count = (n: number) => n.toLocaleString(getLocale());
  const blocked = status?.state === "denied" || status?.state === "error";
  const shown = blocked ? [] : rows;
  const blank = shown.length === 0;
  const pending = status?.state === "loading";
  const message =
    status ??
    (blank ? { state: "empty" as const, title: msg("暂无记录") } : null);
  return (
    <section
      className="mn-table"
      data-mobile={!!mobileRow}
      aria-label={label}
      aria-busy={pending}
    >
      <div className="mn-scroll">
        <table aria-label={label}>
          <colgroup>
            {columns.map((c) => (
              <col key={c.id} style={{ width: c.width }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((c) => {
                const active = sort?.column === c.id;
                const Arrow = active
                  ? sort.descending
                    ? ArrowDown
                    : ArrowUp
                  : ArrowUpDown;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    style={{ textAlign: c.align }}
                    aria-sort={
                      active
                        ? sort.descending
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    {c.sortable && onSort ? (
                      <button
                        type="button"
                        disabled={pending || blocked}
                        onClick={() =>
                          onSort({
                            column: c.id,
                            descending: active ? !sort.descending : true,
                          })
                        }
                      >
                        {c.label}
                        <Arrow size={15} />
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={rowKey(r)}>
                {columns.map((c) => (
                  <td key={c.id} style={{ textAlign: c.align }}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {mobileRow && !blank && (
          <ul className="mn-mobile-rows">
            {shown.map((r) => (
              <li key={rowKey(r)}>{mobileRow(r)}</li>
            ))}
          </ul>
        )}
        {message && (!pending || blank) && <StateBlock {...message} />}
      </div>
      <footer className="mn-pagination">
        <span aria-live="polite">
          {pending && !blank
            ? status.title
            : !blocked &&
              total > 0 &&
              msg(
                "{0}–{1} / {2} 条",
                count((page - 1) * size + 1),
                count(Math.min(total, page * size)),
                count(total),
              )}
        </span>
        {!blocked && pages > 1 && (
          <>
            <button
              type="button"
              className="mn-icon"
              disabled={page <= 1 || pending}
              aria-label={msg("上一页")}
              onClick={() => onPage(page - 1)}
            >
              <ChevronLeft />
            </button>
            <b>
              {page} / {pages}
            </b>
            <button
              type="button"
              className="mn-icon"
              disabled={page >= pages || pending}
              aria-label={msg("下一页")}
              onClick={() => onPage(page + 1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
      </footer>
    </section>
  );
}
