import { useState, useMemo, useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  Coins,
  Landmark,
  Store,
  Target,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { normalizeSearch } from "@/lib/use-search-draft";
import { IconAction } from "@/components/ui/icon-action";
import { EveImage } from "@/components/eve-image";
import * as api from "@/modules/wallet/api";
import { journalRowLabel, journalRows } from "@/modules/wallet/journal-rows";
import {
  Button,
  Select,
  TextField,
  DetailDrawer,
  Facts,
  SearchBox,
} from "../ui";
import { PageControls } from "../page-controls";
import { DataTable, type Column } from "../table";
import { Failure, Loading, Refresh } from "./shared";
import {
  apiRange,
  validRange,
  earliestDay,
  localDay,
  type MoneyControls,
} from "./period";
import { stamp, whole, mask, groupRecords, type Entry } from "./ledger";

function recordKey({ row, owner }: Entry) {
  return [owner.id, row.id, row.display_kind, row.entry_key].join(":");
}
function JournalIcon({ row }: Pick<Entry, "row">) {
  const ref = row.ref_type ?? "";
  const Icon =
    row.display_kind === "tax" || ref.endsWith("_tax")
      ? Landmark
      : ref === "market_transaction"
        ? Store
        : ref.startsWith("bounty_prize")
          ? Target
          : Coins;
  return <Icon size={16} aria-hidden />;
}
function counterparty({ row, owner, names }: Entry) {
  const id = [row.first_party_id, row.second_party_id, row.client_id].find(
    (v) => v && v !== "0" && v !== owner.id,
  );
  return id ? names?.[id] || "#" + id : "—";
}
function EntryTable({
  items,
  hidden,
  market = false,
  overview = false,
  names = {},
  empty,
}: {
  items: Entry[];
  hidden: boolean;
  market?: boolean;
  overview?: boolean;
  names?: Record<string, string>;
  empty?: () => void;
}) {
  const [detail, select] = useState("");
  const selected = items.find((e) => recordKey(e) === detail);
  const row = selected?.row;
  const party = (id?: string) =>
    id && id !== "0" ? selected?.names?.[id] || names[id] || id : "—";
  const amount = (n?: string | null) => (hidden ? mask : whole(n));
  const label = (e: Entry) =>
    market ? e.row.type_name || "#" + e.row.type_id : journalRowLabel(e.row);
  const heading = market ? msg("市场交易") : msg("收支流水");
  const signed = (e: Entry) => {
    const value = amount(e.row.amount);
    return overview && /^[1-9]/.test(value) ? "+" + value : value;
  };
  const date: Column<Entry> = {
    id: "date",
    label: msg("时间"),
    width: overview ? "12%" : "15%",
    cell: (e) => stamp(e.row.date),
  };
  const summary: Column<Entry>[] = [
    {
      id: "type",
      label: msg("类型"),
      width: "21%",
      cell: (e) => (
        <button
          type="button"
          data-grid-action="open"
          className="lm-journal-link"
          aria-label={msg("查看记录 {0}", e.row.id) + " · " + label(e)}
          onClick={() => select(recordKey(e))}
        >
          <JournalIcon row={e.row} />
          <span title={label(e)}>{label(e)}</span>
        </button>
      ),
    },
    {
      id: "party",
      label: msg("交易对象"),
      width: "17%",
      cell: (e) => (
        <span className="lm-journal-text" title={counterparty(e)}>
          {counterparty(e)}
        </span>
      ),
    },
    {
      id: "content",
      label: msg("内容"),
      cell: (e) => {
        const detail = hidden
          ? mask
          : e.row.reason || e.row.description || e.owner.name;
        return (
          <span className="lm-journal-text" title={detail}>
            {detail}
          </span>
        );
      },
    },
    date,
  ];
  const history: Column<Entry>[] = [
    date,
    {
      id: "type",
      label: market ? msg("物品") : msg("类型"),
      width: "25%",
      cell: (e) => (
        <span className="lm-category">
          {market && e.row.type_id && (
            <EveImage kind="type" id={e.row.type_id} className="lm-tiny" />
          )}
          {label(e)}
        </span>
      ),
    },
    {
      id: "party",
      label: market ? msg("交易方") : msg("角色"),
      cell: (e) => (market ? party(e.row.client_id) : e.owner.name),
    },
    ...(market
      ? [{ id: "qty", label: msg("数量"), cell: (e: Entry) => e.row.quantity }]
      : []),
  ];
  const columns: Column<Entry>[] = [
    ...(overview ? summary : history),
    {
      id: "amount",
      label: market ? msg("单价") : msg("金额（ISK）"),
      align: "right",
      width: overview ? "17%" : "19%",
      cell: (e) => (
        <b
          data-tone={
            market ? "plain" : e.row.amount?.startsWith("-") ? "rose" : "mint"
          }
        >
          {market ? amount(e.row.unit_price) : signed(e)}
        </b>
      ),
    },
    {
      id: "balance",
      label: market ? msg("方向") : msg("余额（ISK）"),
      align: "right",
      width: market ? "10%" : "19%",
      cell: (e) =>
        market
          ? e.row.is_buy
            ? msg("买入")
            : msg("卖出")
          : amount(e.row.balance),
    },
  ];
  if (!overview) {
    columns.push({
      id: "open",
      label: msg("操作"),
      width: "76px",
      align: "right",
      cell: (e) => (
        <IconAction
          data-grid-action="open"
          label={msg("查看记录 {0}", e.row.id)}
          onClick={() => select(recordKey(e))}
        >
          <ChevronRight />
        </IconAction>
      ),
    });
  }
  return (
    <>
      <DataTable
        label={heading}
        columns={columns}
        rows={items}
        rowKey={recordKey}
        minWidth={780}
        status={
          !items.length
            ? {
                state: "empty",
                title: msg("暂无符合条件的记录"),
                action: empty ? msg("重置筛选") : undefined,
                onAction: empty,
              }
            : undefined
        }
        mobileRow={(e) => (
          <button
            className="lm-brief"
            data-grid-action="open"
            onClick={() => select(recordKey(e))}
          >
            <span>
              <b>
                {overview && <JournalIcon row={e.row} />}
                {label(e)}
              </b>
              <small>
                {stamp(e.row.date)}
                {!overview && " · " + e.owner.name}
              </small>
            </span>
            <span>
              <b>{market ? amount(e.row.unit_price) : signed(e)}</b>
              <small>
                {market
                  ? (e.row.is_buy ? msg("买入") : msg("卖出")) +
                    " × " +
                    e.row.quantity
                  : (overview ? msg("余额") + " " : "") + amount(e.row.balance)}
              </small>
            </span>
            <ChevronRight size={15} />
          </button>
        )}
      />
      {selected && row && (
        <DetailDrawer
          title={market ? msg("交易详情") : msg("流水详情")}
          close={() => select("")}
        >
          <Facts
            items={(
              [
                [msg("记录编号"), row.id],
                [msg("角色"), selected.owner.name],
                [
                  msg("时间"),
                  row.date &&
                    new Date(row.date).toLocaleString(getLocale(), {
                      hour12: false,
                    }),
                ],
                [msg("类型"), label(selected)],
                [
                  market ? msg("单价") : msg("金额（ISK）"),
                  hidden
                    ? mask
                    : api.money(market ? row.unit_price : row.amount),
                ],
                [
                  msg("余额（ISK）"),
                  !market
                    ? hidden
                      ? mask
                      : api.money(row.balance)
                    : undefined,
                ],
                [msg("数量"), row.quantity],
                [
                  msg("方向"),
                  market ? (row.is_buy ? msg("买入") : msg("卖出")) : undefined,
                ],
                [
                  msg("参与方一"),
                  row.first_party_id && party(row.first_party_id),
                ],
                [
                  msg("参与方二"),
                  row.second_party_id && party(row.second_party_id),
                ],
                [msg("交易方"), row.client_id && party(row.client_id)],
                [msg("地点 ID"), row.location_id],
                [
                  msg("关联流水"),
                  row.journal_ref_id && row.journal_ref_id !== "-1"
                    ? row.journal_ref_id
                    : undefined,
                ],
                [
                  msg("上下文"),
                  row.context_id
                    ? api.contextLabel(row.context_id_type) +
                      " " +
                      row.context_id
                    : undefined,
                ],
                [
                  msg("税额"),
                  row.tax != null
                    ? hidden
                      ? mask
                      : api.money(row.tax)
                    : undefined,
                ],
                [
                  msg("收税方"),
                  row.tax_receiver_id && party(row.tax_receiver_id),
                ],
                [msg("原始类型"), row.ref_type],
                [msg("原始说明"), hidden ? undefined : row.description],
                [
                  msg("备注"),
                  hidden ? undefined : row.source?.reason || row.reason,
                ],
              ] as [string, string | undefined][]
            ).filter(([, v]) => !!v)}
          />
        </DetailDrawer>
      )}
    </>
  );
}
function Pager({
  page,
  back,
  next,
}: {
  page: number;
  back?: () => void;
  next?: () => void;
}) {
  return (
    <PageControls className="lm-pager" page={page} back={back} next={next} />
  );
}
export function Recent({
  items,
  hidden,
  header,
}: {
  items: Entry[];
  hidden: boolean;
  header?: (pager: ReactNode) => ReactNode;
}) {
  const overview = !!header;
  const [page, set] = useState(0);
  const [capacity, size] = useState(6);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const style = getComputedStyle(el);
      const height = Number.parseFloat(style.getPropertyValue("--row-height"));
      const heading =
        Number.parseFloat(style.getPropertyValue("--heading-height")) || 48;
      // The workbench reserves a footer even on short pages. Wallet paging lives in the header.
      size(
        height
          ? Math.max(
              2,
              Math.floor(
                (contentRect.height - heading - (overview ? 0 : 46)) / height,
              ),
            )
          : overview
            ? 5
            : 6,
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [overview]);
  const pages = useMemo(() => groupRecords(items, capacity), [items, capacity]);
  const index = Math.min(page, Math.max(0, pages.length - 1));
  const pager = pages.length > 1 && (
    <PageControls
      className="lm-pager"
      page={index + 1}
      pages={overview ? pages.length : undefined}
      back={index ? () => set(index - 1) : undefined}
      next={index + 1 < pages.length ? () => set(index + 1) : undefined}
    />
  );
  return (
    <>
      {header?.(pager)}
      <div ref={container} className="lm-recent-rows">
        <EntryTable
          items={pages[index] ?? []}
          hidden={hidden}
          overview={overview}
        />
        {!overview && pager}
      </div>
    </>
  );
}
export function History({
  user,
  member,
  owner,
  division,
  part,
  money,
}: {
  user: string;
  member: string;
  owner: api.Owner;
  division: number;
  part: string;
  money: MoneyControls;
}) {
  const market = part === "transactions";
  const [advanced, expand] = useState(false);
  const [draft, edit] = useState<Record<string, string>>({});
  const [filters, apply] = useState<Record<string, string>>({});
  const [pages, turn] = useState([""]);
  const [invalid, warn] = useState(false);
  const before = pages[pages.length - 1];
  const scope = [
    "wallet",
    "list",
    user,
    member,
    owner.kind,
    owner.id,
    division,
  ];
  const balance = useQuery({
    queryKey: [...scope, "balance"],
    queryFn: ({ signal }) =>
      api.records(owner, division, "balance", {}, signal),
    refetchInterval: 60000,
  });
  const q = useQuery({
    queryKey: [...scope, part, filters, before],
    queryFn: ({ signal }) =>
      api.records(owner, division, part, { ...filters, before }, signal),
    enabled: part !== "balance",
    refetchInterval: 60000,
  });
  const field = (k: string, v: string) => edit((prev) => ({ ...prev, [k]: v }));
  const reset = () => {
    warn(false);
    edit({});
    apply({});
    turn([""]);
  };
  const entries = q.isSuccess
    ? (market
        ? q.data.items
        : journalRows(
            q.data.items,
            owner.kind === "character" ? owner.id : undefined,
            filters.direction,
          )
      ).map((row) => ({ owner, row }))
    : [];
  const next = q.isSuccess ? q.data.next_cursor : "";
  const ownerBalance = balance.isSuccess
    ? balance.data.items[0]?.balance
    : undefined;
  return (
    <>
      <div className="lm-toolbar">
        <b>
          {msg("钱包余额")} ·{" "}
          {money.hidden ? mask : balance.isPending ? "…" : whole(ownerBalance)}{" "}
          ISK
        </b>
        <Refresh
          pending={q.isFetching || balance.isFetching}
          onClick={() => {
            void balance.refetch();
            if (part !== "balance") void q.refetch();
          }}
        />
      </div>
      {balance.isError && (
        <Failure error={balance.error} retry={balance.refetch} />
      )}
      {part !== "balance" && (
        <>
          <form
            className="lm-controls lm-filters"
            onSubmit={(e) => {
              e.preventDefault();
              const next = {
                ...draft,
                search: normalizeSearch(draft.search || ""),
              };
              const period = {
                from: draft.from || earliestDay,
                until: draft.until || localDay(new Date()),
              };
              if (!validRange(period)) {
                warn(true);
                return;
              }
              const bounds = apiRange(period);
              warn(false);
              edit(next);
              apply({
                ...next,
                ...(draft.from ? { from: bounds.from } : {}),
                ...(draft.until ? { until: bounds.until } : {}),
              });
              turn([""]);
            }}
          >
            <SearchBox
              label={
                market
                  ? msg("物品 / 编号 / 交易方")
                  : msg("备注 / 编号 / 交易方")
              }
              value={draft.search || ""}
              onChange={(v) => {
                field("search", v);
                if (!v) {
                  apply((old) => ({ ...old, search: "" }));
                  turn([""]);
                }
              }}
            />
            <Select
              label={msg("收支方向")}
              value={draft.direction || ""}
              onValueChange={(v) => field("direction", v)}
              options={[
                { value: "", label: msg("全部") },
                ...(market
                  ? [
                      { value: "buy", label: msg("买入") },
                      { value: "sell", label: msg("卖出") },
                    ]
                  : [
                      { value: "in", label: msg("收入") },
                      { value: "out", label: msg("支出") },
                      ...(owner.kind === "character"
                        ? [{ value: "tax", label: msg("军团税金") }]
                        : []),
                    ]),
              ]}
            />
            <IconAction
              type="button"
              label={msg("更多筛选")}
              aria-expanded={advanced}
              onClick={() => expand(!advanced)}
            >
              <SlidersHorizontal />
            </IconAction>
            <Button type="submit">
              <Search />
              {msg("查询")}
            </Button>
            <Button type="button" variant="outline" onClick={reset}>
              {msg("重置")}
            </Button>
            {advanced && (
              <div className="lm-fields">
                <TextField
                  type="date"
                  label={msg("开始日期")}
                  min={earliestDay}
                  max={localDay(new Date())}
                  value={draft.from || ""}
                  onChange={(e) => field("from", e.target.value)}
                />
                <TextField
                  type="date"
                  label={msg("结束日期")}
                  min={earliestDay}
                  max={localDay(new Date())}
                  value={draft.until || ""}
                  onChange={(e) => field("until", e.target.value)}
                />
                <TextField
                  label={msg("参与方 ID")}
                  inputMode="numeric"
                  pattern="[1-9][0-9]*"
                  value={draft.party_id || ""}
                  onChange={(e) => field("party_id", e.target.value)}
                />
                {!market && (
                  <Select
                    label={msg("流水类型")}
                    value={draft.ref_type || ""}
                    onValueChange={(v) => field("ref_type", v)}
                    options={[
                      { value: "", label: msg("全部类型") },
                      ...Object.entries(api.refLabels).map(
                        ([value, label]) => ({ value, label }),
                      ),
                    ]}
                  />
                )}
              </div>
            )}
            {invalid && <p role="alert">{msg("请选择有效日期范围")}</p>}
          </form>
          {q.isPending ? (
            <Loading />
          ) : q.isError ? (
            <Failure error={q.error} retry={q.refetch} />
          ) : (
            <div className="lm-history mn-card">
              <EntryTable
                key={JSON.stringify([filters, before])}
                items={entries}
                hidden={money.hidden}
                names={q.data.names}
                market={market}
                empty={reset}
              />
              <Pager
                page={pages.length}
                back={
                  !q.isFetching && pages.length > 1
                    ? () => turn((p) => p.slice(0, -1))
                    : undefined
                }
                next={
                  !q.isFetching && next && !pages.includes(next)
                    ? () => turn((p) => [...p, next])
                    : undefined
                }
              />
            </div>
          )}
        </>
      )}
    </>
  );
}
