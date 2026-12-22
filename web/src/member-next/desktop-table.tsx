import { useMemo, type ComponentProps } from "react";
import Table from "antd/es/table";
import type { GridProps } from "@/components/ui/record-grid";

// Keep the existing table selectors on the semantic table, not Ant's wrapper.
export default function DesktopTable<Row extends object>({
  label,
  rows,
  rowKey,
  rowClassName,
  className,
  columns,
}: GridProps<Row>) {
  const components = useMemo(
    () =>
      className
        ? {
            table: (props: ComponentProps<"table">) => (
              <table {...props} className={className} />
            ),
          }
        : undefined,
    [className],
  );
  return (
    <Table<Row>
      className="mn-desktop-table"
      components={components}
      aria-label={label}
      dataSource={rows}
      rowKey={rowKey}
      rowClassName={rowClassName}
      tableLayout="fixed"
      pagination={false}
      locale={{ emptyText: null }}
      rowHoverable={false}
      columns={columns.map((c) => ({
        key: c.id,
        title: c.label,
        width: c.width,
        className: c.className,
        align: c.align,
        onHeaderCell: () => ({ scope: "col", "aria-sort": c.sort }),
        render: (_value: unknown, row: Row, index: number) =>
          c.cell(row, index),
      }))}
    />
  );
}
