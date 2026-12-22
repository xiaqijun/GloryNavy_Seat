import { useLayoutEffect, useRef, type Key, type ReactNode } from "react";
import { SortButton, type SortDirection } from "@/components/ui/sort-button";
import { RecordGrid } from "@/components/ui/record-grid";
import { getLocale, msg } from "@/lib/i18n";
import { StateBlock, type ViewState } from "./ui";
import { PageControls } from "./page-controls";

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
  minWidth?: number;
  status?: {
    state: ViewState;
    title: string;
    action?: string;
    onAction?: () => void;
  };
  mobileRow?: (item: Row) => ReactNode;
} & (
  | {
      page: number;
      size: number;
      total: number;
      onPage: (page: number) => void;
    }
  | { page?: never; size?: never; total?: never; onPage?: never }
);

// The caller owns sorting and paging, so server-side results are never re-sorted here.
export function DataTable<Row extends object>(props: TableProps<Row>) {
  const {
    columns,
    label,
    rows,
    rowKey,
    status,
    sort,
    onSort,
    mobileRow,
    minWidth,
  } = props;
  const scroll = useRef<HTMLDivElement>(null);
  const blocked = status?.state === "denied" || status?.state === "error";
  const pending = status?.state === "loading";
  const shown = blocked || status?.state === "empty" ? [] : rows;
  const blank = !shown.length;
  const count = (n: number) => n.toLocaleString(getLocale());
  const message =
    status ??
    (blank ? { state: "empty" as const, title: msg("暂无记录") } : null);
  const pages =
    props.page === undefined
      ? 1
      : Math.max(1, Math.ceil(props.total / Math.max(1, props.size)));
  const { page } = props;
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [page, sort?.column, sort?.descending]);
  const direction = (id: string): SortDirection | undefined =>
    sort?.column !== id
      ? undefined
      : sort.descending
        ? "descending"
        : "ascending";
  const header = (c: Column<Row>, compact = false) => {
    if (!c.sortable || !onSort) return c.label;
    const order = direction(c.id);
    return (
      <SortButton
        key={c.id}
        column={c.id}
        className="mn-sort"
        label={c.label}
        order={order}
        compact={compact}
        disabled={pending || blocked}
        onClick={() =>
          onSort({ column: c.id, descending: order !== "descending" })
        }
      />
    );
  };
  const sortable = columns.filter((c) => c.sortable);
  return (
    <section
      className="mn-table"
      data-mobile={!!mobileRow}
      aria-label={label}
      aria-busy={pending}
    >
      <div className="mn-scroll" ref={scroll}>
        <RecordGrid
          label={label}
          columns={columns.map((c) => ({
            ...c,
            label: header(c),
            sort: direction(c.id),
          }))}
          rows={shown}
          rowKey={rowKey}
          mobileRow={mobileRow}
          minWidth={minWidth}
          mobileHeader={
            onSort && sortable.length > 0 && !blocked ? (
              <div
                className="mn-grid-sorts"
                role="group"
                aria-label={msg("排序")}
              >
                {sortable.map((c) => header(c, true))}
              </div>
            ) : null
          }
        />
        {message && (!pending || blank) && <StateBlock {...message} />}
      </div>
      {props.page !== undefined && (
        <footer className="mn-pagination">
          <span aria-live="polite">
            {pending && !blank
              ? status.title
              : !blocked &&
                !blank &&
                props.total > 0 &&
                msg(
                  "{0}–{1} / {2} 条",
                  count((props.page - 1) * props.size + 1),
                  count(
                    Math.min(
                      props.total,
                      (props.page - 1) * props.size + shown.length,
                    ),
                  ),
                  count(props.total),
                )}
          </span>
          {!blocked && pages > 1 && (
            <PageControls
              busy={pending}
              page={props.page}
              pages={pages}
              back={
                props.page > 1 ? () => props.onPage(props.page - 1) : undefined
              }
              next={
                props.page < pages
                  ? () => props.onPage(props.page + 1)
                  : undefined
              }
            />
          )}
        </footer>
      )}
    </section>
  );
}
