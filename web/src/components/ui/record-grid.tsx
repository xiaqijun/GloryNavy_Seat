import { GridControl } from "./grid-context";
import {
  useContext,
  type AriaAttributes,
  type Key,
  type ReactNode,
} from "react";

export type GridColumn<Row> = {
  id: string;
  label: ReactNode;
  width?: string;
  align?: "right" | "left" | "center";
  className?: string;
  sort?: AriaAttributes["aria-sort"];
  cell: (record: Row, index: number) => ReactNode;
};

export type GridProps<Row extends object> = {
  label: string;
  columns: readonly GridColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => Key;
  className?: string;
  rowClassName?: (row: Row) => string;
  mobileRow?: (row: Row, index: number) => ReactNode;
  mobileHeader?: ReactNode;
  minWidth?: number;
};

// A shared business page can run outside the member shell. Keep that route
// independent of the member theme, mobile media queries and Ant bundles.
export function RecordGrid<Row extends object>(props: GridProps<Row>) {
  const member = useContext(GridControl);
  if (member) return <member.Grid {...props} />;
  const { label, className, columns, rows, rowKey, rowClassName } = props;
  return (
    <table className={className} aria-label={label}>
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.id}
              scope="col"
              className={c.className}
              aria-sort={c.sort}
              style={{ width: c.width, textAlign: c.align }}
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={rowKey(row)} className={rowClassName?.(row)}>
            {columns.map((c) => (
              <td
                key={c.id}
                className={c.className}
                data-label={typeof c.label === "string" ? c.label : undefined}
                style={{ textAlign: c.align }}
              >
                {c.cell(row, i)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
