import List from "antd-mobile/es/components/list";
import type { GridProps } from "@/components/ui/record-grid";

export default function PhoneList<Row extends object>({
  label,
  rows,
  rowKey,
  rowClassName,
  mobileRow,
  mobileHeader,
}: GridProps<Row>) {
  return (
    <>
      {mobileHeader}
      {rows.length > 0 && mobileRow && (
        <List className="mn-phone-list">
          <ul className="mn-mobile-rows" aria-label={label}>
            {rows.map((row, i) => {
              const key = rowKey(row);
              return (
                <li
                  key={key}
                  data-row-key={key}
                  className={rowClassName?.(row)}
                >
                  <List.Item clickable={false}>{mobileRow(row, i)}</List.Item>
                </li>
              );
            })}
          </ul>
        </List>
      )}
    </>
  );
}
