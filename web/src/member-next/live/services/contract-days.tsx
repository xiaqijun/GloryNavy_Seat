import { useId, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  FileText,
  Gavel,
  Gift,
  Truck,
} from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import {
  amount,
  contractDate,
  contractStatuses,
  contractTypes,
  entityName,
  title,
  tradeDirections,
  type Contract,
} from "@/modules/eve/contracts-api";
import type { ContractRowsProps } from "@/modules/eve/contracts-page";
import { focusItem, moveFocus, plainKey } from "../../keyboard";

type Sort = "none" | "ascending" | "descending";

// The server cursor is ID-based. Never reorder the source, move entries
// between pages or infer how many contracts a date has on another page.
function byIssueDay(items: Contract[], sort: Sort) {
  const days = new Map<string, Contract[]>();
  const ordered =
    sort === "none"
      ? items
      : [...items].sort((a, b) => {
          const left = Date.parse(a.date_issued),
            right = Date.parse(b.date_issued);
          if (isNaN(left) || isNaN(right))
            return Number(isNaN(left)) - Number(isNaN(right));
          return sort === "ascending" ? left - right : right - left;
        });
  for (const item of ordered) {
    const issued = new Date(item.date_issued);
    const key = Number.isFinite(issued.getTime()) ? issued.toDateString() : "";
    const rows = days.get(key);
    if (rows) rows.push(item);
    else days.set(key, [item]);
  }
  return days;
}

function dayLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return msg("日期未知");
  const today = new Date(),
    yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const day = date.toLocaleDateString(getLocale(), {
    year: date.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
    month: "short",
    day: "numeric",
  });
  if (date.toDateString() === today.toDateString())
    return msg("今天") + " · " + day;
  if (date.toDateString() === yesterday.toDateString())
    return msg("昨天") + " · " + day;
  return day;
}

function stamp(value: string, withDay = false) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const two = (n: number) => String(n).padStart(2, "0");
  const time = two(date.getHours()) + ":" + two(date.getMinutes());
  return withDay
    ? two(date.getMonth() + 1) + "-" + two(date.getDate()) + " " + time
    : time;
}

export function ContractDays({ items, ...actions }: ContractRowsProps) {
  const [sort, setSort] = useState<Sort>("none");
  const Icon =
    sort === "ascending"
      ? ArrowUp
      : sort === "descending"
        ? ArrowDown
        : ArrowUpDown;
  return (
    <>
      <div className="sv-contract-head" role="row">
        <span role="columnheader" aria-sort={sort}>
          <button
            type="button"
            title={msg("按本页签发时间排序")}
            aria-label={msg("按本页签发时间排序")}
            onClick={() =>
              setSort(
                sort === "none"
                  ? "descending"
                  : sort === "descending"
                    ? "ascending"
                    : "none",
              )
            }
          >
            <span className="sv-sort-column">{msg("合同")}</span>
            <span className="sv-sort-action">{msg("按本页签发时间排序")}</span>
            <Icon size={14} aria-hidden />
          </button>
        </span>
        <span role="columnheader">{msg("类型 / 方向")}</span>
        <span role="columnheader" className="sv-goods">
          {msg("物品 / 路线")}
        </span>
        <span role="columnheader" className="sv-parties">
          {msg("合同双方")}
        </span>
        <span role="columnheader" className="sv-price">
          {msg("价格 / 报酬 (ISK)")}
        </span>
        <span role="columnheader" className="sv-expires">
          {msg("到期时间")}
        </span>
        <span role="columnheader">{msg("状态")}</span>
        <span role="columnheader">{msg("操作")}</span>
      </div>
      {Array.from(byIssueDay(items, sort), ([key, rows]) => (
        <IssueDay
          key={key}
          day={dayLabel(rows[0].date_issued)}
          items={rows}
          {...actions}
        />
      ))}
    </>
  );
}

function IssueDay({
  day,
  items,
  ...actions
}: ContractRowsProps & { day: string }) {
  const id = useId();
  const [expanded, setOpen] = useState(true);
  const Icon = expanded ? ChevronDown : ChevronRight;
  return (
    <>
      <div role="row" className="sv-issue">
        <div role="rowheader" aria-colspan={8}>
          <button
            id={id}
            type="button"
            aria-expanded={expanded}
            aria-controls={id + "-rows"}
            onClick={() => setOpen(!expanded)}
            onKeyDown={(event) => {
              if (!plainKey(event)) return;
              const table =
                event.currentTarget.closest<HTMLElement>(".contract-table");
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                setOpen(event.key === "ArrowRight");
              } else if (table) {
                moveFocus(event, ".sv-issue button", "vertical", false, table);
              }
            }}
          >
            <Icon size={16} aria-hidden />
            <span>{day}</span>
            <span title={msg("本页 {0} 份合同", items.length)}>
              {getLocale().startsWith("zh")
                ? msg("{0} 份", items.length)
                : msg("本页 {0} 份合同", items.length)}
            </span>
          </button>
        </div>
      </div>
      <div
        role="rowgroup"
        id={id + "-rows"}
        aria-labelledby={id}
        hidden={!expanded}
        onKeyDown={(event) => {
          if (!plainKey(event)) return;
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            focusItem(document.getElementById(id));
            return;
          }
          const table =
            event.currentTarget.closest<HTMLElement>(".contract-table");
          if (!table) return;
          const actions = ".contract-row-action button";
          const target = event.target as HTMLElement;
          moveFocus(
            event,
            target.matches(actions) ? actions : ".contract-title-link",
            "vertical",
            false,
            table,
          );
        }}
      >
        {expanded &&
          items.map((item) => (
            <ContractRow key={item.id} item={item} {...actions} />
          ))}
      </div>
    </>
  );
}

function ContractRow({
  item: c,
  open,
  preload,
}: Omit<ContractRowsProps, "items"> & { item: Contract }) {
  const courier = c.type === "courier";
  const Icon = courier
    ? Truck
    : c.type === "item_exchange"
      ? Gift
      : c.type === "auction"
        ? Gavel
        : FileText;
  const recipient = c.acceptor.id !== "0" ? c.acceptor : c.assignee;
  const from = entityName(c.issuer);
  const to = entityName(
    recipient,
    c.availability === "public" ? msg("公开") : msg("未指定"),
  );
  const kind = contractTypes[c.type] ?? c.type;
  const direction = tradeDirections[c.trade_direction ?? "unknown"];
  const route =
    courier && (c.start.id !== "0" || c.end.id !== "0")
      ? entityName(c.start) + " → " + entityName(c.end)
      : "";
  const summary = c.summary?.trim() || route;
  const lines =
    c.trade_direction === "exchange"
      ? summary.split(/ · (?=换取 |Request )/u, 2)
      : [summary];
  const extra =
    courier && c.volume != null ? amount(c.volume) + " m³" : lines[1];
  const label = title(c);
  const action = {
    onPointerEnter: () => preload(c.id),
    onFocus: () => preload(c.id),
    onClick: () => open(c.id),
  };
  return (
    <div className="sv-contract-row" role="row">
      <div role="cell" className="sv-subject">
        <span className="sv-art" data-kind={c.type}>
          <Icon size={18} aria-hidden />
        </span>
        <div>
          <button
            type="button"
            className="contract-title-link"
            title={label}
            {...action}
          >
            {label}
          </button>
          <small title={contractDate(c.date_issued)}>
            #{c.id} · {stamp(c.date_issued)}
          </small>
          <small className="sv-on-phone">
            {direction} · {from} → {to}
          </small>
        </div>
      </div>
      <div role="cell" className="sv-kind" title={msg("以合同发起方为准")}>
        {kind}
        <small>{direction}</small>
      </div>
      <div
        role="cell"
        className="sv-goods"
        title={[summary, extra].filter(Boolean).join(" · ")}
      >
        <span>{lines[0] || "—"}</span>
        {extra && <small>{extra}</small>}
      </div>
      <div role="cell" className="sv-parties" title={from + " → " + to}>
        <span>{from}</span>
        <ArrowRight size={13} aria-label={msg("至")} />
        <span>{to}</span>
      </div>
      <div role="cell" className="sv-price">
        <b>
          {amount(courier ? c.reward : c.price)}
          <span className="sv-on-phone"> ISK</span>
        </b>
      </div>
      <time
        role="cell"
        className="sv-expires"
        dateTime={c.date_expired}
        title={contractDate(c.date_expired)}
      >
        {stamp(c.date_expired, true)}
      </time>
      <div role="cell" className="sv-flag">
        <span className="sv-state" data-state={c.status}>
          {contractStatuses[c.status] ?? c.status}
        </span>
      </div>
      <div role="cell" className="contract-row-action">
        <button
          type="button"
          aria-label={msg("查看合同 {0}", c.id)}
          {...action}
        >
          {msg("查看")} <ChevronRight size={14} aria-hidden />
        </button>
      </div>
    </div>
  );
}
