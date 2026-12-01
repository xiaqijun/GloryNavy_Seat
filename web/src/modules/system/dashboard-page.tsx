import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  CalendarCheck2,
  CheckCheck,
  ChevronRight,
  ClipboardCheck,
  Coins,
  Crosshair,
  GraduationCap,
  HeartHandshake,
  LayoutDashboard,
  PackageCheck,
  RefreshCw,
  Ship,
  TriangleAlert,
  Users,
  Wallet,
} from "lucide-react";
import { getModuleCatalog } from "@/app/catalog";
import { Card } from "@/components/ui/card";
import { IconAction } from "@/components/ui/icon-action";
import { Button } from "@/components/ui/button";
import { msg, getLocale } from "@/lib/i18n";
import { useSession, getCharacters } from "@/modules/identity";
import type { Session } from "@/modules/identity/api";
import { getContext, getQueue, approvalLink, lossQueueAmount, type ApprovalContext, type QueueItem } from "@/modules/approval/api";
import { getShop, getOrders } from "@/modules/exchange/rewards-api";
import {
  getAlliancePAP,
  getPAPRequirement,
} from "@/modules/attendance/alliance-pap-api";
import * as wallet from "@/modules/wallet/api";
import { sumWalletBalances } from "./wallet-total";
import StatusOverview from "./workspace-page";
import { EveImage } from "@/components/eve-image";
import "./workspace.css";

const RingProgress = lazy(() => import("@/components/charts/ring-progress"));

const shortcuts = [
  {
    module: "attendance",
    to: "/attendance",
    label: msg("活动出勤"),
    icon: CalendarCheck2,
  },
  {
    module: "welfare",
    to: "/welfare",
    label: msg("军团福利"),
    icon: HeartHandshake,
  },
  { module: "welfare", to: "/losses", label: msg("舰船损失"), icon: Crosshair },
  {
    module: "skills",
    to: "/skills",
    label: msg("技能管理"),
    icon: GraduationCap,
  },
  { module: "fittings", to: "/fittings", label: msg("舰船配置"), icon: Ship },
  { module: "wallet", to: "/wallet", label: msg("钱包"), icon: Wallet },
];
const queueViews = [
  { id: "pending", label: msg("待审批"), icon: ClipboardCheck },
  { id: "fulfillment", label: msg("待发放"), icon: PackageCheck },
  { id: "exceptions", label: msg("异常"), icon: TriangleAlert },
  { id: "information", label: msg("待补充"), icon: Users },
];
const orderStates = {
  pending: msg("待发放"),
  cancel_requested: msg("取消待审核"),
  fulfilled: msg("已发放"),
  cancelled: msg("已取消"),
};
const number = (v: number) =>
  v.toLocaleString(getLocale(), { maximumFractionDigits: 2 });
const date = (v: string) =>
  new Date(v).toLocaleString(getLocale(), {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
function Failure({ retry }: { retry: () => void }) {
  return (
    <div className="desk-feedback" role="alert">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>{msg("数据暂不可用")}</span>
      <Button variant="ghost" onClick={retry}>
        {msg("重试")}
      </Button>
    </div>
  );
}
function Panel({
  title,
  to,
  children,
}: {
  title: string;
  to?: string;
  children: ReactNode;
}) {
  return (
    <Card className="desk-panel">
      <header>
        <h2>{title}</h2>
        {to && (
          <Link className="desk-more" to={to}>
            {msg("查看全部")}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        )}
      </header>
      {children}
    </Card>
  );
}
export default function Workspace() {
  const catalog = useQuery({
    queryKey: ["host", "modules"],
    queryFn: ({ signal }) => getModuleCatalog(signal),
  });
  const modules = catalog.data?.map((m) => m.id) || [];
  const session = useSession(modules.includes("identity"));
  if (catalog.isError) return <Failure retry={() => void catalog.refetch()} />;
  if (!catalog.data) return <p role="status">{msg("正在读取")}</p>;
  if (!modules.includes("identity")) return <StatusOverview system />;
  if (session.isError) return <Failure retry={() => void session.refetch()} />;
  if (!session.data) return <p role="status">{msg("正在读取")}</p>;
  if (!session.data.session) return <Navigate to="/" replace />;
  return <Dashboard session={session.data.session} modules={modules} />;
}
function Dashboard({
  session,
  modules,
}: {
  session: Session;
  modules: string[];
}) {
  const main = session.main_character || session.character;
  const entries = shortcuts.filter((s) => modules.includes(s.module));
  const approval = useQuery({
    queryKey: ["approval", "context", session.user_id],
    queryFn: ({ signal }) => getContext(signal),
    enabled: modules.includes("approval"),
    refetchInterval: 30000,
  });
  const hasReview = modules.includes("approval") && approval.data?.allowed === true;
  const hasExchange = modules.includes("exchange");
  const shortcutsPanel = entries.length > 0 && (
    <Card className="desk-panel desk-launch">
      <h2>{msg("常用入口")}</h2>
      <div className="desk-shortcuts">
        {entries.map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to}>
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </Card>
  );
  const ordersPanel = hasExchange && (
    <div className="desk-orders-panel">
      <RecentOrders user={session.user_id} />
    </div>
  );
  return (
    <div className="desk-page">
      <header className="desk-heading">
        <span className="desk-mark">
          <LayoutDashboard aria-hidden="true" />
        </span>
        <h1>{msg("工作台")}</h1>
      </header>
      <div className="desk-summary">
        <Characters user={session.user_id} main={main} />
        {hasExchange && <CoinBalance user={session.user_id} />}
        {modules.includes("attendance") && <PAPSummary user={session.user_id} />}
      </div>
      <div className="desk-body" data-review={hasReview}>
        {hasReview && (
          <div className="desk-taskflow">
            <ReviewDesk user={session.user_id} context={approval} />
          </div>
        )}
        {(shortcutsPanel || ordersPanel) && (
          <div className="desk-side">
            {shortcutsPanel}
            {ordersPanel}
          </div>
        )}
        {modules.includes("wallet") && (
          <div className="desk-wallet">
            <WalletSummary user={session.user_id} main={main.id} />
          </div>
        )}
      </div>
    </div>
  );
}
function SummaryLink({
  to,
  label,
  detail,
  value,
  icon,
  retry,
  identity = false,
}: {
  to: string;
  label: string;
  detail: string;
  value?: string;
  icon: ReactNode;
  retry?: () => void;
  identity?: boolean;
}) {
  return (
    <div className="desk-summary-item">
      <Link className={identity ? "desk-summary-link desk-identity" : "desk-summary-link"} to={to}>
        {icon}
        <span className="desk-summary-copy">
          {value === undefined ? <strong>{label}</strong> : (
            <span className="desk-summary-value"><span>{label}</span><strong>{value}</strong></span>
          )}
          <small>{detail}</small>
        </span>
        <ChevronRight className="desk-summary-arrow" size={16} aria-hidden="true" />
      </Link>
      {retry && (
        <IconAction label={msg("重试")} onClick={retry}>
          <RefreshCw size={16} aria-hidden="true" />
        </IconAction>
      )}
    </div>
  );
}

function Characters({ user, main }: { user: string; main: Session["character"] }) {
  const q = useQuery({
    queryKey: ["identity", "characters", user],
    queryFn: ({ signal }) => getCharacters(signal),
    staleTime: 30000,
  });
  return (
    <SummaryLink
      identity
      to="/account"
      icon={<EveImage kind="character" id={main.id} className="desk-avatar" />}
      label={main.name}
      detail={q.isError ? msg("数据暂不可用") : q.data
        ? msg("已绑定 {0} 个角色", number(q.data.characters.length))
        : msg("正在读取")}
      retry={q.isError ? () => void q.refetch() : undefined}
    />
  );
}
function CoinBalance({ user }: { user: string }) {
  const q = useQuery({
    queryKey: ["exchange", "shop", user, ""],
    queryFn: ({ signal }) => getShop("", signal),
    refetchInterval: 30000,
  });
  return (
    <SummaryLink
      to="/exchange"
      icon={<Coins className="desk-summary-icon" size={20} aria-hidden="true" />}
      label={msg("果壳币")}
      value={q.isSuccess ? number(q.data.available_minor / 100) : "—"}
      detail={q.isError ? msg("数据暂不可用") : q.isPending ? msg("正在读取") : msg("可用余额")}
      retry={q.isError ? () => void q.refetch() : undefined}
    />
  );
}
function PAPSummary({ user }: { user: string }) {
  const q = useQuery({
    queryKey: ["attendance", "alliance-pap", user],
    queryFn: ({ signal }) => getAlliancePAP(signal),
    refetchInterval: 30000,
  });
  const requirement = useQuery({
    queryKey: ["attendance", "pap-requirement", user],
    queryFn: ({ signal }) => getPAPRequirement(signal),
    refetchInterval: 30000,
  });
  const target = requirement.data?.monthly_points;
  const report = q.data;
  const failed = q.isError || requirement.isError;
  const showProgress = !!report?.available && target !== undefined && !failed;
  let detail = msg("正在读取");
  if (q.isError) detail = msg("数据暂不可用");
  else if (q.isSuccess && !report?.available) detail = msg("暂无联盟 PAP 数据");
  else if (requirement.isError) detail = msg("集结分要求暂不可用");
  else if (showProgress)
    detail = report.points >= target ? msg("达标") : msg("还差 {0} PAP", number(target - report.points));
  return (
    <SummaryLink
      to="/attendance?view=alliance-pap"
      label={msg("本月联盟 PAP")}
      value={q.isSuccess && report?.available
        ? showProgress ? `${number(report.points)} / ${number(target)}` : number(report.points)
        : "—"}
      detail={detail}
      icon={showProgress ? (
        <span className="desk-summary-progress">
          <Suspense fallback={<div className="ring-progress-placeholder" />}>
            <RingProgress value={report.points} target={target} label={msg("本月联盟 PAP")} />
          </Suspense>
        </span>
      ) : <CalendarCheck2 className="desk-summary-icon" size={20} aria-hidden="true" />}
      retry={failed ? () => {
        if (q.isError) void q.refetch();
        if (requirement.isError) void requirement.refetch();
      } : undefined}
    />
  );
}
function WalletSummary({ user, main }: { user: string; main: string }) {
  const from = monthStart().toISOString();
  const q = useQuery({
    queryKey: ["wallet", "summary", user, from],
    queryFn: ({ signal }) => wallet.summary(from, signal),
    refetchInterval: 60000,
  });
  const characters = useQuery({
    queryKey: ["identity", "characters", user],
    queryFn: ({ signal }) => getCharacters(signal),
    staleTime: 30000,
  });
  const rows = [...(characters.data?.characters || [])].sort(
    (a, b) => Number(b.id === main) - Number(a.id === main),
  );
  return (
    <Panel title={msg("个人钱包")} to="/wallet">
      {q.isError || characters.isError ? (
        <Failure
          retry={() => {
            void q.refetch();
            void characters.refetch();
          }}
        />
      ) : !q.data || !characters.data ? (
        <p className="desk-empty" role="status">
          {msg("正在读取")}
        </p>
      ) : !rows.length ? (
        <p className="desk-empty">{msg("暂无绑定角色")}</p>
      ) : (
        <WalletBalances
          characters={rows}
          summary={q.data}
        />
      )}
    </Panel>
  );
}
function wholeWalletISK(value?: string | null) {
  return wallet.money(value).split(".")[0].replace(/^-0$/, "0");
}

function WalletBalances({
  characters,
  summary,
}: {
  characters: { id: string; name: string }[];
  summary: wallet.Summary;
}) {
  const byID = new Map(summary.items.map((item) => [item.owner_id, item]));
  const values = summary.items
    .map((item) => item.balance)
    .filter(
      (v): v is string => typeof v === "string" && wallet.money(v) !== "—",
    );
  const total = sumWalletBalances(values);
  const complete = values.length === characters.length;
  const allWalletsRead = summary.items.length === characters.length;
  const monthlyIncome = allWalletsRead
    ? sumWalletBalances(summary.items.map((item) => item.earned_income))
    : null;
  const monthlyExpense = allWalletsRead
    ? sumWalletBalances(summary.items.map((item) => item.spent_expense))
    : null;
  const corporationTax = allWalletsRead
    ? sumWalletBalances(summary.items.map((item) => item.corporation_tax_paid))
    : null;
  const saleProceeds = allWalletsRead
    ? sumWalletBalances(summary.items.map((item) => item.market_sale_proceeds))
    : null;
  const monthlyNet = monthlyExpense == null
    ? null
    : sumWalletBalances([monthlyIncome, `-${monthlyExpense}`]);
  const speeds = walletSpeeds(monthlyIncome, monthlyExpense);
  return (
    <>
      <div className="desk-wallet-overview">
        <div className="desk-isk">
          <span>
            {complete
              ? msg("全部角色合计（ISK）")
              : msg("已读取余额合计（ISK）")}
          </span>
          <strong>{wholeWalletISK(total)}</strong>
          {!complete && (
            <small role="status">
              {msg("已读取 {0}/{1} 个角色钱包", values.length, characters.length)}
            </small>
          )}
        </div>
        <div className="desk-wallet-speed" role="group" aria-label={msg("本月钱包速度")}>
          <div>
            <span>
              <TrendingUp size={16} aria-hidden="true" />
              {msg("赚钱速度")}
            </span>
            <strong>{speeds.income == null ? "—" : number(Math.trunc(speeds.income) || 0)}</strong>
          </div>
          <div>
            <span>
              <TrendingDown size={16} aria-hidden="true" />
              {msg("花钱速度")}
            </span>
            <strong>{speeds.expense == null ? "—" : number(Math.trunc(speeds.expense) || 0)}</strong>
          </div>
          <small>
            ISK / {msg("日")} · {msg("本月日均，不含转账")}
          </small>
        </div>
        <dl className="desk-wallet-monthly" aria-label={msg("本月收支（ISK，不含转账）")}>
          <div>
            <dt>{msg("本月收入")}</dt>
            <dd>{wholeWalletISK(monthlyIncome)}</dd>
          </div>
          <div>
            <dt>{msg("本月支出")}</dt>
            <dd>{wholeWalletISK(monthlyExpense)}</dd>
          </div>
          <div>
            <dt>{msg("本月净收支")}</dt>
            <dd>{wholeWalletISK(monthlyNet)}</dd>
          </div>
          <div>
            <dt>{msg("本月已缴军团税")}</dt>
            <dd>{wholeWalletISK(corporationTax)}</dd>
          </div>
          <div>
            <dt>{msg("本月卖货到手")}</dt>
            <dd>{wholeWalletISK(saleProceeds)}</dd>
          </div>
        </dl>
      </div>
      <div className="desk-wallet-rows">
        <div className="desk-wallet-columns" aria-hidden="true">
          <span>{msg("角色")}</span>
          <span>{msg("余额（ISK）")}</span>
        </div>
        <ul className="desk-wallet-list">
          {characters.slice(0, 3).map((c) => {
            const snapshot = byID.get(c.id);
            const amount = wholeWalletISK(snapshot?.balance);
            return (
              <li key={c.id}>
                <Link to={snapshot ? "/wallet?owner=" + c.id : "/account"}>
                  <span className="desk-wallet-person">
                    <EveImage kind="character" id={c.id} className="desk-avatar" />
                    <span>
                      <strong>{c.name}</strong>
                      {!snapshot ? (
                        <small>{msg("钱包不可读取")}</small>
                      ) : amount === "—" && (
                        <small>{msg("暂无余额记录")}</small>
                      )}
                    </span>
                  </span>
                  <span className="desk-wallet-value">
                    <span className="sr-only">{msg("余额（ISK）")} </span>
                    {amount}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function monthStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

function walletSpeeds(
  incomeTotal: string | null,
  expenseTotal: string | null,
) {
  if (incomeTotal === null || expenseTotal === null)
    return { income: null as number | null, expense: null as number | null };
  const income = Number(incomeTotal);
  const expense = Number(expenseTotal);
  if (!Number.isFinite(income) || !Number.isFinite(expense))
    return { income: null as number | null, expense: null as number | null };
  const days = Math.max(
    (Date.now() - monthStart().getTime()) / (24 * 60 * 60 * 1000),
    1,
  );
  return { income: income / days, expense: expense / days };
}

function reviewAmount(item: QueueItem): string {
  const loss = lossQueueAmount(item);
  if (loss?.label === "pending")
    return msg(item.kind === "solo" ? "待核价" : "审核时确定");
  if (loss?.label === "incomplete") return msg("报价不完整");
  if (loss?.label === "unavailable") return msg("核价失败");
  if (item.unit.toLowerCase() === "isk")
    return `${loss?.label === "quote" ? `${msg("核价金额")} · ` : ""}${number((loss?.amount ?? item.amount_minor) / 100)} ISK`;
  if (item.unit === "coin")
    return `${number(item.amount_minor / 100)} ${msg("果壳币")}`;
  return msg("实物奖励");
}

function ReviewDesk({
  user,
  context,
}: {
  user: string;
  context: UseQueryResult<ApprovalContext>;
}) {
  const [view, setView] = useState("pending");
  const [knownCounts, setKnownCounts] = useState<{
    user: string;
    values: Record<string, number>;
  } | null>(null);
  const client = useQueryClient();
  const warmState = useRef<{ user: string; started: boolean; cancelled: boolean } | null>(null);
  useEffect(() => {
    const state = { user, started: false, cancelled: false };
    warmState.current = state;
    return () => { state.cancelled = true; };
  }, [user]);
  const allowed = context.isSuccess && context.data.allowed;
  const params = new URLSearchParams({ view });
  const q = useQuery({
    queryKey: ["approval", "queue", user, params.toString()],
    queryFn: ({ signal }) => getQueue(params, signal),
    enabled: allowed,
    staleTime: 30000,
    refetchInterval: 30000,
  });
  const warmView = (target: string) => {
    if (!allowed || target === view) return;
    const next = new URLSearchParams({ view: target });
    void client.prefetchQuery({
      queryKey: ["approval", "queue", user, next.toString()],
      queryFn: ({ signal }) => getQueue(next, signal),
      staleTime: 30000,
    });
  };
  // Load the other categories one at a time after the visible list is ready.
  // An intended category can jump the queue through hover or keyboard focus.
  useEffect(() => {
    const state = warmState.current;
    if (
      !state || state.user !== user || state.started ||
      !allowed || !q.data || q.data.unavailable.length > 0
    ) return;
    state.started = true;
    void (async () => {
      for (const target of queueViews) {
        if (state.cancelled) return;
        if (target.id === view) continue;
        const next = new URLSearchParams({ view: target.id });
        await client.prefetchQuery({
          queryKey: ["approval", "queue", user, next.toString()],
          queryFn: ({ signal }) => getQueue(next, signal),
          staleTime: 30000,
        });
      }
    })();
  }, [client, allowed, q.data, user, view]);
  const counts = q.data?.counts ?? (
    knownCounts?.user === user ? knownCounts.values : undefined
  );
  const incomplete =
    context.isError ||
    !!context.data?.unavailable.length ||
    q.isError ||
    !!q.data?.unavailable.length;
  const refresh = () => {
    void context.refetch();
    if (allowed) void q.refetch();
  };
  if (!allowed)
    return (
      <Panel title={msg("审批待办")}>
        <Failure retry={refresh} />
      </Panel>
    );
  return (
    <section className="desk-review" aria-labelledby="desk-review-title">
      <header className="desk-section-heading">
        <h2 id="desk-review-title">{msg("审批待办")}</h2>
        <div>
          <Link className="desk-more" to={`/approvals?view=${view}`}>
            {msg("审批中心")}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          <IconAction
            label={msg("刷新待办")}
            disabled={q.isFetching || context.isFetching}
            onClick={refresh}
          >
            <RefreshCw size={17} aria-hidden="true" />
          </IconAction>
        </div>
      </header>
      {incomplete && (
        <div className="desk-feedback" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>{msg("部分待办暂不可用，请重试")}</span>
        </div>
      )}
      <div className="desk-metrics" role="group" aria-label={msg("待办分类")}>
        {queueViews.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onPointerEnter={() => warmView(id)}
            onFocus={() => warmView(id)}
            onClick={() => {
              if (id !== view && view === "pending" && q.data?.unavailable.length === 0)
                setKnownCounts({ user, values: q.data.counts });
              setView(id);
            }}
          >
            <span className="desk-metric-label">
              <Icon size={18} aria-hidden="true" />
              {label}
            </span>
            <strong>
              {incomplete || counts?.[id] === undefined
                ? "—"
                : number(counts[id])}
            </strong>
          </button>
        ))}
      </div>
      <Card className="desk-queue">
        {!q.data ? (
          <p className="desk-empty" role="status">
            {q.isError ? msg("数据暂不可用") : msg("正在读取")}
          </p>
        ) : q.data.items.length ? (
          <ul>
            {q.data.items.slice(0, 5).map((item) => (
              <li key={`${item.source}:${item.id}`}>
                <Link to={approvalLink(item.source, item.id)}>
                  <span className="desk-task-icon">
                    <ClipboardCheck size={19} aria-hidden="true" />
                  </span>
                  <span className="desk-task-copy">
                    <strong>
                      {item.title ||
                        (item.source === "exchange"
                          ? msg("奖励兑换")
                          : msg("军团福利"))}{" "}
                      <small>#{item.id}</small>
                    </strong>
                  </span>
                  <span className="desk-task-person">
                    {item.applicant || item.recipient}
                  </span>
                  <span className="desk-task-amount">
                    {reviewAmount(item)}
                  </span>
                  <time dateTime={item.time}>{date(item.time)}</time>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="desk-empty">
            <CheckCheck size={20} aria-hidden="true" />
            {incomplete ? msg("暂无可显示的待办") : msg("当前分类暂无待办")}
          </p>
        )}
      </Card>
    </section>
  );
}
function RecentOrders({ user }: { user: string }) {
  const q = useQuery({
    queryKey: ["exchange", "orders", user, false, ""],
    queryFn: ({ signal }) => getOrders(false, "", signal),
    refetchInterval: 30000,
  });
  return (
    <Panel title={msg("最近兑换")} to="/exchange">
      {q.isError && <Failure retry={() => void q.refetch()} />}
      {!q.data ? (
        !q.isError && (
          <p className="desk-empty" role="status">
            {msg("正在读取")}
          </p>
        )
      ) : !q.data.items.length ? (
        <p className="desk-empty">
          <PackageCheck size={20} aria-hidden="true" />
          {msg("暂无兑换记录")}
        </p>
      ) : (
        <ul className="desk-orders">
          {q.data.items.slice(0, 5).map((order) => (
            <li key={order.id}>
              <div>
                <strong>
                  {order.name} <small>× {number(order.quantity)}</small>
                </strong>
                <span>{order.recipient_name}</span>
              </div>
              <time dateTime={order.created_at}>{date(order.created_at)}</time>
              <span>
                {number(order.coins_minor / 100)} {msg("果壳币")}
              </span>
              <span className="desk-order-state">
                {orderStates[order.state]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
