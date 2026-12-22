import type { ReactNode } from "react";
import { RecordGrid } from "@/components/ui/record-grid";
import { getLocale, msg } from "@/lib/i18n";

type Delivery = {
  id: string;
  createdAt: string;
  status: ReactNode;
} & (
  | { body: string }
  | { recipient: string; event: string; count: number; action: ReactNode }
);

// The three channels share presentation. Only their source knows which
// failures can be retried, the available events and the pagination contract.
export function DeliveryGrid({
  label,
  rows,
  group = false,
}: {
  label: string;
  rows: Delivery[];
  group?: boolean;
}) {
  const headers = group
    ? [msg("时间"), msg("内容"), msg("状态")]
    : [
        msg("时间"),
        msg("收件人"),
        msg("提醒类型"),
        msg("数量"),
        msg("状态"),
        msg("操作"),
      ];
  const widths = group
    ? ["24%", undefined, "20%"]
    : ["19%", undefined, "17%", "10%", "16%", "98px"];
  const values = rows.map((row) => {
    const time = (
      <time dateTime={row.createdAt}>
        {new Date(row.createdAt).toLocaleString(getLocale())}
      </time>
    );
    return {
      ...row,
      time,
      fields:
        "body" in row
          ? [time, row.body, row.status]
          : [time, row.recipient, row.event, row.count, row.status, row.action ?? "—"],
    };
  });
  return (
    <div className="reminder-table-scroll qq-structure-records">
      <RecordGrid<(typeof values)[number]>
        className="reminder-table"
        label={label}
        rows={values}
        rowKey={(row) => row.id}
        minWidth={group ? 640 : 780}
        columns={headers.map((title, i) => ({
          id: String(i),
          label: title,
          width: widths[i],
          cell: (row) => row.fields[i],
        }))}
        mobileRow={(row) => (
          <div className="reminder-delivery-row">
            <div className="reminder-delivery-meta">
              {row.time}
              <span>{row.status}</span>
            </div>
            {"body" in row ? (
              <p>{row.body}</p>
            ) : (
              <>
                <strong>{row.recipient}</strong>
                <div className="reminder-delivery-action">
                  <span>{row.event} · {msg("{0} 项", row.count.toLocaleString(getLocale()))}</span>
                  {row.action}
                </div>
              </>
            )}
          </div>
        )}
      />
    </div>
  );
}
