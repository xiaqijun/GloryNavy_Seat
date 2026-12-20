import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { msg } from "@/lib/i18n";
import { Panel, Select, Segments, StateBlock } from "../ui";
import { EveImage } from "@/components/eve-image";
import { records, type Owner } from "@/modules/wallet/api";
import { personal, useLedger, useWalletContext } from "./funds";
import { type Flow, type Report, matches, whole, mask } from "./ledger";
import { localDay, type MoneyControls } from "./period";
import {
  Trend,
  Period,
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
          <Privacy money={money} />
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
}: {
  label: string;
  metric: "balance" | "income" | "expense" | "net";
  data: Report;
  hidden: boolean;
}) {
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
  return (
    <div className="mt-wallet-metric" data-key={metric}>
      <small>{label}</small>
      <b>{hidden ? mask : whole(data[metric])}</b>
      {chart && (
        <svg aria-hidden="true" viewBox="0 0 100 44" preserveAspectRatio="none">
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            points={values
              .map((v, i) =>
                [
                  (i * 100) / (values.length - 1),
                  max === min ? 22 : 41 - (38 * (v - min)) / (max - min),
                ].join(","),
              )
              .join(" ")}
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
  const [flow, filter] = useState<Flow>();
  const range = money.period.value;
  const q = useLedger(user, member, owners, range);
  const amount = (n: string | null) => (money.hidden ? mask : whole(n));
  const data = q.isSuccess ? q.data : undefined;
  const volume = data ? Number(data.income) + Number(data.expense) : 0;
  const incomeShare =
    !money.hidden && volume > 0 && data
      ? (100 * Number(data.income)) / volume
      : null;
  const rows = data?.entries.filter((e) => !flow || matches(e, flow)) ?? [];
  return (
    <>
      <div className="lm-toolbar">
        <b>
          {range.from} — {range.until} · ISK
        </b>
        <div className="lm-controls">
          <Period money={money} />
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
          </div>
          <div className="lm-analysis">
            <Panel
              title={msg("资金趋势")}
              actions={
                <div className="lm-controls">
                  <Segments
                    label={msg("统计类型")}
                    items={[
                      { id: "flow", label: msg("收支") },
                      { id: "balance", label: msg("余额") },
                      { id: "net", label: msg("净收入") },
                    ]}
                    value={mode}
                    onChange={setMode}
                  />
                  <Select
                    label={msg("图表类型")}
                    value={style}
                    options={[
                      { value: "line", label: msg("折线图") },
                      { value: "bar", label: msg("柱状图") },
                      { value: "table", label: msg("每日数据") },
                    ]}
                    onValueChange={(v) => setStyle(v as ChartStyle)}
                  />
                </div>
              }
            >
              <Trend
                report={data}
                mode={mode}
                style={style}
                hidden={money.hidden}
              />
            </Panel>
            <Panel title={msg("收支构成")} className="lm-breakdown">
              {!money.hidden && (
                <div
                  className="mt-donut"
                  style={{
                    background:
                      incomeShare == null
                        ? "var(--border)"
                        : `conic-gradient(var(--success) ${incomeShare}%,var(--destructive) 0)`,
                  }}
                >
                  <b>
                    {incomeShare == null
                      ? "—"
                      : msg("收入") + " " + Math.round(incomeShare) + "%"}
                  </b>
                </div>
              )}
              {categories.map((c) => (
                <button
                  key={c.id}
                  aria-pressed={flow === c.id}
                  onClick={() => filter(flow === c.id ? undefined : c.id)}
                >
                  <span
                    data-tone={
                      c.id === "income"
                        ? "mint"
                        : c.id === "expense"
                          ? "rose"
                          : "plain"
                    }
                  >
                    {c.label}
                  </span>
                  <b>{amount(data[c.key])}</b>
                </button>
              ))}
            </Panel>
          </div>
          <Panel
            title={msg("最近流水")}
            className="lm-latest"
            actions={
              flow ? (
                <button className="mn-link" onClick={() => filter(undefined)}>
                  {msg("重置筛选")}
                </button>
              ) : undefined
            }
          >
            <Recent
              key={range.from + range.until + flow}
              items={rows}
              hidden={money.hidden}
            />
          </Panel>
        </>
      )}
    </>
  );
}
