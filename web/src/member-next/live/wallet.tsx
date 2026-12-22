import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  ChartColumn,
  ChartSpline,
  Table2,
  WalletCards,
} from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { journalRowLabel } from "@/modules/wallet/journal-rows";
import { WalletBreakdown } from "./wallet-breakdown";
import { useId, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getLocale, msg } from "@/lib/i18n";
import { PeriodControl } from "./period-control";
import { Button, Select, Segments, StateBlock } from "../ui";
import { EveImage } from "@/components/eve-image";
import { records, type Owner } from "@/modules/wallet/api";
import { personal, useLedger, useWalletContext } from "./funds";
import {
  type Flow,
  type Report,
  matches,
  whole,
  mask,
  summaryISK,
} from "./ledger";
import { localDay, type MoneyControls } from "./period";
import {
  Trend,
  Privacy,
  Refresh,
  Failure,
  Loading,
  type ChartMode,
  type ChartStyle,
} from "./shared";
import { History, Recent } from "./history";

type WalletProps = {
  user: string;
  money: MoneyControls;
  admin: boolean;
  checking: boolean;
};
export default function Wallet(props: WalletProps) {
  const [params] = useSearchParams();
  const member = params.get("member") ?? "";
  if (member && member !== props.user) {
    if (props.checking) return <Loading />;
    if (!props.admin)
      return (
        <StateBlock state="denied" title={msg("当前身份无权查看该页面")} />
      );
  }
  return (
    <Accounts
      key={member}
      user={props.user}
      member={member}
      money={props.money}
    />
  );
}
function Accounts({
  user,
  member,
  money,
}: {
  user: string;
  member: string;
  money: MoneyControls;
}) {
  const [params, change] = useSearchParams();
  const ctx = useWalletContext(user, member);
  const accounts = ctx.isSuccess
    ? ctx.data.owners.filter((o) => o.divisions.length > 0)
    : [];
  const personalOwners = personal(accounts);
  const requested = params.get("owner");
  const account = requested
    ? accounts.find((o) => o.id === requested)
    : personalOwners.length
      ? undefined
      : accounts[0];
  const division =
    account?.divisions.find((n) => String(n) === params.get("division")) ??
    account?.divisions[0] ??
    0;
  const tab = params.get("part");
  const stats = !account || (account.kind === "character" && account.journal);
  const part =
    tab === "transactions" && account?.transactions
      ? "transactions"
      : tab === "journal" && account?.journal
        ? "journal"
        : stats
          ? "stats"
          : account?.journal
            ? "journal"
            : account?.transactions
              ? "transactions"
              : "balance";
  const target = account ? [account] : personalOwners;
  const nameQuery = useQuery({
    queryKey: ["wallet", user, member, account?.id, division, "divisions"],
    enabled: account?.kind === "corporation",
    queryFn: ({ signal }) =>
      records(account!, division, "divisions", {}, signal),
  });
  const patch = (updates: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(updates))
      if (v) p.set(k, v);
      else p.delete(k);
    change(p);
  };
  if (ctx.isError) return <Failure error={ctx.error} retry={ctx.refetch} />;
  if (ctx.isPending) return <Loading />;
  if (requested && !account)
    return (
      <StateBlock
        state="denied"
        title={msg("当前身份无权查看该页面")}
        action={msg("重置筛选")}
        onAction={() => change({})}
      />
    );
  if (!accounts.length)
    return <StateBlock state="empty" title={msg("暂无可查看的钱包")} />;
  const has = (p: "transactions" | "journal") =>
    account ? account[p] : accounts.some((o) => o.kind === "character" && o[p]);
  const items = [
    ...(stats ? [{ id: "stats", label: msg("数据统计") }] : []),
    ...(has("journal") ? [{ id: "journal", label: msg("收支流水") }] : []),
    ...(has("transactions")
      ? [{ id: "transactions", label: msg("市场交易") }]
      : []),
  ];
  const selectTab = (v: string) => {
    if (v !== "stats" && !account) {
      const first = accounts.find(
        (o) =>
          o.kind === "character" &&
          (v === "journal" ? o.journal : o.transactions),
      );
      if (first) patch({ part: v, owner: first.id, division: "" });
    } else patch({ part: v });
  };
  return (
    <div className="lm-wallet-view">
      <header className="lm-toolbar">
        {items.length > 0 && (
          <Segments
            label={msg("记录类型")}
            items={items}
            value={part}
            onChange={selectTab}
          />
        )}
        <div className="lm-controls">
          <Select
            label={msg("钱包归属")}
            value={account?.id ?? ""}
            options={[
              ...(personalOwners.length
                ? [{ value: "", label: msg("全部个人钱包") }]
                : []),
              ...accounts.map((o) => ({
                value: o.id,
                label: o.name,
                group:
                  o.kind === "character" ? msg("个人钱包") : msg("军团钱包"),
                leading: (
                  <EveImage id={o.id} kind={o.kind} className="lm-tiny" />
                ),
              })),
            ]}
            onValueChange={(owner) =>
              patch({ owner, division: "", part: owner ? part : "stats" })
            }
          />
          {account?.kind === "corporation" && (
            <Select
              label={msg("钱包分部")}
              value={String(division)}
              options={account.divisions.map((d) => ({
                value: String(d),
                label:
                  nameQuery.data?.items.find((r) => r.division === d)?.name ||
                  msg("分部 {0}", d),
              }))}
              onValueChange={(v) => patch({ division: v })}
            />
          )}
          {part !== "stats" && <Privacy money={money} />}
        </div>
      </header>
      {part === "stats" ? (
        <Statistics
          key={target.map((o) => o.id).join(",")}
          owners={target}
          user={user}
          member={member}
          money={money}
        />
      ) : (
        account && (
          <History
            key={[account.kind, account.id, division, part].join(":")}
            user={user}
            member={member}
            owner={account}
            division={division}
            part={part}
            money={money}
          />
        )
      )}
    </div>
  );
}

const categories: {
  id: Flow;
  label: string;
  key: keyof Pick<Report, "income" | "expense" | "tax" | "market" | "fees">;
}[] = [
  { id: "income", label: msg("收入"), key: "income" },
  { id: "expense", label: msg("支出"), key: "expense" },
  { id: "tax", label: msg("军团税金"), key: "tax" },
  { id: "market", label: msg("市场交易"), key: "market" },
  { id: "fees", label: msg("市场费用"), key: "fees" },
];
function WalletMetric({
  label,
  metric,
  data,
  hidden,
  compact,
}: {
  compact: boolean;
  label: string;
  metric: "balance" | "income" | "expense" | "net";
  data: Report;
  hidden: boolean;
}) {
  const gradient = useId();
  const Icon = {
    balance: WalletCards,
    income: ArrowDownLeft,
    expense: ArrowUpRight,
    net: ArrowLeftRight,
  }[metric];
  const samples = data.points.map((p) => p[metric]);
  const values = samples.filter(
    (v): v is number => v != null && Number.isFinite(v),
  );
  const min = Math.min(...values);
  const max = Math.max(...values);
  const chart =
    !hidden &&
    data.entries.length > 0 &&
    values.length === samples.length &&
    values.length > 1;
  const path = chart
    ? values
        .map((v, i) =>
          [
            (i * 100) / (values.length - 1),
            max === min ? 22 : 41 - (38 * (v - min)) / (max - min),
          ].join(","),
        )
        .join(" ")
    : "";
  return (
    <div className="mt-wallet-metric" data-key={metric}>
      <small>
        <Icon size={16} aria-hidden />
        {label}
      </small>
      <b title={hidden ? undefined : whole(data[metric])}>
        {hidden ? mask : summaryISK(data[metric], compact)}
        <span> ISK</span>
      </b>
      {chart && (
        <svg
          className="lm-spark"
          aria-hidden="true"
          viewBox="0 0 100 44"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity=".2" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={`0,44 ${path} 100,44`} fill={`url(#${gradient})`} />
          <polyline
            strokeLinejoin="round"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            points={path}
          />
        </svg>
      )}
    </div>
  );
}
function Statistics({
  user,
  member,
  owners,
  money,
}: {
  user: string;
  member: string;
  owners: Owner[];
  money: MoneyControls;
}) {
  const [mode, setMode] = useState<ChartMode>("flow");
  const [style, setStyle] = useState<ChartStyle>("line");
  const [compact, setCompact] = useState(false);
  const [flow, filter] = useState<Flow>();
  const [side, setSide] = useState<"income" | "expense">("income");
  const [category, pickCategory] = useState<string>();
  const range = money.period.value;
  const formatRange = (day: string, year: boolean) =>
    new Date(day + "T12:00:00").toLocaleDateString(getLocale(), {
      year: year ? "numeric" : undefined,
      month: "2-digit",
      day: "2-digit",
    });
  const q = useLedger(user, member, owners, range);
  const amount = (n: string | null) => (money.hidden ? mask : whole(n));
  const data = q.isSuccess ? q.data : undefined;
  const selected = data?.composition[side].some((p) => p.label === category)
    ? category
    : undefined;
  const rows =
    data?.entries.filter((e) =>
      selected
        ? matches(e, side) && journalRowLabel(e.row) === selected
        : !flow || matches(e, flow),
    ) ?? [];
  const costs = data && (
    <div className="lm-costs">
      <span>
        {msg("军团税")}
        <b title={money.hidden ? undefined : whole(data.tax)}>
          {money.hidden ? mask : summaryISK(data.tax, compact)}{" "}
          <small>ISK</small>
        </b>
      </span>
      <span>
        {msg("市场交易净额")}
        <b title={money.hidden ? undefined : whole(data.market)}>
          {money.hidden ? mask : summaryISK(data.market, compact)}{" "}
          <small>ISK</small>
        </b>
      </span>
    </div>
  );
  return (
    <>
      <div className="lm-toolbar lm-stats-bar">
        <b>
          <CalendarDays size={16} aria-hidden />
          {formatRange(range.from, true)} –{" "}
          {formatRange(
            range.until,
            range.from.slice(0, 4) !== range.until.slice(0, 4),
          )}
        </b>
        <PeriodControl {...money.period} inlinePresets />
        <div className="lm-controls">
          <button
            type="button"
            className="lm-compact"
            aria-pressed={compact}
            title={msg("缩写金额")}
            onClick={() => setCompact(!compact)}
          >
            M / B / T
          </button>
          <Privacy money={money} />
          <Refresh pending={q.isFetching} onClick={() => void q.refetch()} />
        </div>
      </div>
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="mn-card lm-totals">
            {(["balance", "income", "expense", "net"] as const).map(
              (metric) => (
                <WalletMetric
                  key={metric}
                  data={data}
                  metric={metric}
                  compact={compact}
                  hidden={money.hidden}
                  label={
                    {
                      balance:
                        range.until === localDay(new Date())
                          ? msg("钱包余额")
                          : msg("期末余额"),
                      income: msg("收入"),
                      expense: msg("支出"),
                      net: msg("净收入"),
                    }[metric]
                  }
                />
              ),
            )}
            {costs}
          </div>
          <div className="lm-analysis">
            <section className="mn-card lm-trend">
              <div className="lm-stat-heading">
                <h2>{style === "table" ? msg("每日明细") : msg("资金趋势")}</h2>
                {costs}
                <div
                  className="lm-chart-types"
                  role="group"
                  aria-label={msg("图表类型")}
                >
                  {(
                    [
                      ["line", msg("折线图"), ChartSpline],
                      ["bar", msg("柱状图"), ChartColumn],
                      ["table", msg("每日数据表"), Table2],
                    ] as const
                  ).map(([key, label, Icon]) => (
                    <IconAction
                      type="button"
                      key={key}
                      variant="ghost"
                      label={label}
                      aria-pressed={style === key}
                      onClick={() => setStyle(key)}
                    >
                      <Icon size={18} />
                    </IconAction>
                  ))}
                </div>
              </div>
              <div className="lm-subhead">
                <div>
                  {style !== "table" &&
                    (mode === "flow" ? (
                      <>
                        <span className="lm-incoming">{msg("收入")}</span>
                        <span className="lm-outgoing">{msg("支出")}</span>
                      </>
                    ) : (
                      <span>
                        {mode === "balance" ? msg("余额") : msg("净收入")}
                      </span>
                    ))}
                  <small>ISK</small>
                </div>
                {style !== "table" && (
                  <Segments
                    label={msg("统计类型")}
                    items={[
                      { id: "flow", label: msg("收支") },
                      { id: "balance", label: msg("余额") },
                      { id: "net", label: msg("净额") },
                    ]}
                    value={mode}
                    onChange={setMode}
                  />
                )}
              </div>
              <Trend
                report={data}
                mode={mode}
                style={style}
                hidden={money.hidden}
              />
            </section>
            <WalletBreakdown
              data={data}
              side={side}
              hidden={money.hidden}
              change={(v) => {
                setSide(v);
                pickCategory(undefined);
                filter(undefined);
              }}
              selected={selected}
              pick={(v) => {
                filter(undefined);
                pickCategory(v);
              }}
            />
          </div>
          <section className="mn-card lm-latest">
            <Recent
              key={JSON.stringify([range, flow, side, selected])}
              items={rows}
              hidden={money.hidden}
              header={(pager) => (
                <header className="mn-row">
                  <h2>
                    {msg("最近流水")}
                    {selected && " · " + selected}
                  </h2>
                  <div className="lm-controls">
                    {pager}
                    {flow || selected ? (
                      <Button
                        variant="link"
                        className="mn-link"
                        onClick={() => {
                          filter(undefined);
                          pickCategory(undefined);
                        }}
                      >
                        {msg("重置筛选")}
                      </Button>
                    ) : null}
                    <Select
                      label={msg("流水筛选")}
                      value={flow ?? ""}
                      options={[
                        { value: "", label: msg("全部流水") },
                        ...categories.map((c) => ({
                          value: c.id,
                          label: c.label + " · " + amount(data[c.key]),
                        })),
                      ]}
                      onValueChange={(value) => {
                        pickCategory(undefined);
                        filter(categories.find((c) => c.id === value)?.id);
                      }}
                    />
                  </div>
                </header>
              )}
            />
          </section>
        </>
      )}
    </>
  );
}
