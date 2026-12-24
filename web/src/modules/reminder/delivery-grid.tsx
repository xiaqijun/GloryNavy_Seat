import { useState, type ReactNode } from "react";
import { RecordGrid } from "@/components/ui/record-grid";
import { FormInput } from "@/components/ui/form-fields";
import { FormSelect } from "@/components/ui/form-select";
import { getLocale, msg } from "@/lib/i18n";

type Delivery = {
  id: string;
  createdAt: string;
  status: ReactNode;
  statusLabel?: string;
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
  filterable = false,
}: {
  label: string;
  rows: Delivery[];
  group?: boolean;
  filterable?: boolean;
}) {
  const [term, setTerm] = useState("");
  const [state, setState] = useState("all");
  const states = [...new Set(rows.map((row) => row.statusLabel).filter((v): v is string => !!v))];
  const active = states.includes(state) ? state : "all";
  const needle = term.trim().toLocaleLowerCase();
  const matches = !filterable ? rows : rows.filter((row) => {
    const fields = "body" in row ? row.body : row.recipient + " " + row.event;
    return (active === "all" || row.statusLabel === active) &&
      (row.id + " " + fields).toLocaleLowerCase().includes(needle);
  });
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
  const values = matches.map((row) => {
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
    <>
    {filterable && (
      <div className="ma-delivery-filter">
        <b>{msg("{0} 项", matches.length.toLocaleString(getLocale()))}</b>
        <FormInput
          type="search"
          value={term}
          aria-label={msg("搜索本页发送记录")}
          placeholder={msg("搜索本页发送记录")}
          onChange={(e) => setTerm(e.target.value)}
        />
        <FormSelect
          label={msg("状态")}
          value={active}
          onValueChange={setState}
          options={[{ value: "all", label: msg("全部状态") }, ...states.map((value) => ({ value, label: value }))]}
        />
      </div>
    )}
    {filterable && !values.length ? (
      <div className="ma-delivery-empty">
        {msg("暂无符合条件的记录")}
        <button type="button" className="mn-link" onClick={() => { setTerm(""); setState("all"); }}>
          {msg("重置筛选")}
        </button>
      </div>
    ) : (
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
    )}
    </>
  );
}
