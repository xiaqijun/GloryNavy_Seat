import { Button } from "../ui";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Coins,
  EyeOff,
  Orbit,
  ShieldCheck,
  UsersRound,
  Package,
  Gift,
  Landmark,
  Ship,
  type LucideIcon,
} from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import { formatCompactISK } from "@/modules/loan/amount-format";
import { EveImage } from "@/components/eve-image";
import { getCharacters } from "@/modules/identity";
import { approvalLink, type QueueItem } from "@/modules/approval/api";
import { getPAP } from "@/modules/attendance/pap-api";
import {
  getAlliancePAP,
  getPAPRequirement,
} from "@/modules/attendance/alliance-pap-api";
import { getShop, getOrders, type Order } from "@/modules/exchange/rewards-api";
import * as welfare from "@/modules/welfare/api";
import { summary } from "@/modules/wallet/api";
import { monthlyWallet } from "./wallet-month";
import { Recent } from "./history";
import type { MemberNavigation } from "../navigation";
import { DetailDrawer, Facts, Panel, Segments, Select, StateBlock, Status, type Tone } from "../ui";
import { Loading, Failure, Period, Privacy, Pair } from "./shared";
import { formatNumber, award, useQueue } from "./queue";
import { personal, useWalletContext, useLedger } from "./funds";
import { mask, stamp, whole } from "./ledger";
import { rangeQuery, type MoneyControls } from "./period";

const BalanceTrend = lazy(() => import("./balance-trend"));

function More({ to }: { to: string }) {
  return (
    <Link to={to} className="mn-link">
      {msg("全部")}
      <ChevronRight size={16} />
    </Link>
  );
}
function Mark({ icon: Icon, tone }: { icon: LucideIcon; tone: Tone }) {
  return (
    <span data-tone={tone} className="lm-mark">
      <Icon size={20} />
    </span>
  );
}
function Metric({
  to,
  title,
  value,
  icon,
  tone,
  retry,
}: {
  to: string;
  title: string;
  value: ReactNode;
  icon: LucideIcon;
  tone: Tone;
  retry?: () => void;
}) {
  return (
    <div className="lm-stat">
      <Link to={to}>
        <Mark icon={icon} tone={tone} />
        <Pair label={title}>{retry ? "—" : value}</Pair>
        {!retry && <ChevronRight size={16} />}
      </Link>
      {retry && (
        <Button variant="link" className="mn-link" onClick={retry}>
          {msg("重试")}
        </Button>
      )}
    </div>
  );
}
type HomeProps = {
  nav: MemberNavigation;
  user: string;
  money: MoneyControls;
  resolving: boolean;
};
function Metrics({ nav, user, money }: HomeProps) {
  const active = (path: string) => nav.byPath.has(path);
  const q = useQuery({
    queryKey: ["exchange", "shop", user, ""],
    queryFn: ({ signal }) => getShop("", signal),
    enabled: active("/exchange"),
    refetchInterval: 30000,
  });
  const a = useQuery({
    queryKey: ["attendance", "alliance-pap", user],
    queryFn: ({ signal }) => getAlliancePAP(signal),
    enabled: active("/attendance"),
    refetchInterval: 30000,
  });
  const retainedAlliance =
    a.data?.available && a.data.state === "error" && !!a.data.last_synced_at;
  const t = useQuery({
    queryKey: ["attendance", "pap-requirement", user],
    queryFn: ({ signal }) => getPAPRequirement(signal),
    enabled: active("/attendance"),
  });
  const p = useQuery({
    queryKey: ["attendance", "pap", user, "", "month", 0],
    queryFn: ({ signal }) => getPAP("", "month", 0, signal),
    enabled: active("/attendance"),
    refetchInterval: 30000,
  });
  const c = useQuery({
    queryKey: ["identity", "characters", user],
    queryFn: ({ signal }) => getCharacters(signal),
    enabled: active("/account"),
  });
  return (
    <div className="lm-stats mn-card">
      {active("/exchange") && (
        <Metric
          icon={Coins}
          tone="gold"
          to="/exchange"
          title={msg("果壳币")}
          value={
            money.hidden
              ? mask
              : q.data
                ? formatNumber(q.data.available_minor / 100)
                : "…"
          }
          retry={q.isError ? () => void q.refetch() : undefined}
        />
      )}
      {active("/attendance") && (
        <>
          <Metric
            icon={Orbit}
            tone="mint"
            to="/attendance?view=alliance-pap"
            title={retainedAlliance ? msg("联盟 PAP · 快照") : msg("联盟 PAP")}
            value={
              a.data?.available && (a.data.complete || retainedAlliance)
                ? formatNumber(a.data.points) +
                  (t.data ? " / " + formatNumber(t.data.monthly_points) : "")
                : a.isPending
                  ? "…"
                  : "—"
            }
            retry={
              a.isError || t.isError
                ? () => {
                    void a.refetch();
                    void t.refetch();
                  }
                : undefined
            }
          />
          <Metric
            icon={ShieldCheck}
            tone="iris"
            to="/attendance?view=pap"
            title={msg("军团 PAP")}
            value={p.data ? formatNumber(p.data.points) : "…"}
            retry={p.isError ? () => void p.refetch() : undefined}
          />
        </>
      )}
      {active("/account") && (
        <Metric
          icon={UsersRound}
          tone="blue"
          to="/account"
          title={msg("绑定角色")}
          value={c.data?.characters.length ?? "…"}
          retry={c.isError ? () => void c.refetch() : undefined}
        />
      )}
    </div>
  );
}
const views = [
  { id: "pending", label: msg("待审批") },
  { id: "fulfillment", label: msg("待发放") },
  { id: "information", label: msg("待补充") },
  { id: "exceptions", label: msg("异常") },
];
function ReviewSummary({ item, hidden }: { item: QueueItem; hidden: boolean }) {
  const detail = item.source === "welfare" ? (item.payload as Partial<welfare.Case>)?.detail : undefined;
  const ship = detail?.ship_type_id || detail?.rewards?.fittings?.[0]?.ship_type_id;
  const type = item.source === "exchange"
    ? (item.payload as Partial<Order>)?.type_id
    : detail?.rewards?.items?.[0]?.type_id;
  const label = item.source === "loan" ? msg("贷款申请")
    : item.source === "exchange" ? msg("兑换中心")
    : item.source !== "welfare" ? item.title
    : ["capital", "supercarrier", "titan"].includes(item.kind) ? msg("旗舰补贴")
    : welfare.kinds[item.kind] || msg("军团福利");
  const person = item.applicant || item.recipient || "—";
  const subject = item.title !== label ? item.title : "";
  const value = hidden ? mask : award(item);
  const date = stamp(item.time);
  const description = [label, "#" + item.id, person, subject, value, date].filter(Boolean).join(" · ");
  return (
    <Link
      className="lm-brief lm-review-row"
      to={approvalLink(item.source, item.id)}
      aria-label={description}
      title={description}
    >
      {ship && ship !== "0" ? (
        <EveImage className="lm-mark" kind="type" id={ship} variation="render" />
      ) : type && type !== "0" ? (
        <EveImage className="lm-mark" kind="type" id={type} />
      ) : item.source === "loan" ? (
        <Mark icon={Landmark} tone="mint" />
      ) : item.source === "exchange" ? (
        <Mark icon={Package} tone="gold" />
      ) : (
        <Mark icon={["srp", "solo", "alliance"].includes(item.kind) ? Ship : Gift} tone="iris" />
      )}
      <b className="lm-review-type">{label || item.kind}</b>
      <small className="lm-review-id">#{item.id}</small>
      <span className="lm-review-person">{person}</span>
      <span className="lm-review-subject">{subject}</span>
      <b className="lm-review-award" title={hidden ? undefined : value}>
        {hidden ? mask : award(item, "compact")}
      </b>
      <time dateTime={item.time}>{date}</time>
      <ChevronRight size={16} />
    </Link>
  );
}
function Review({ user, hidden }: { user: string; hidden: boolean }) {
  const [view, set] = useState("pending");
  const [previous, setPrevious] = useState<{ user: string; counts: Record<string, number> }>();
  const q = useQueue(user, view, true);
  const partial = !!q.data?.unavailable.length;
  // Counts cover every tab. Never carry rows, errors or another account's counts across views.
  const counts = q.isSuccess && !partial ? q.data.counts
    : q.isPending && previous?.user === user ? previous.counts : undefined;
  return (
    <Panel
      className="lm-inbox lm-review"
      title={msg("审批待办")}
      actions={<More to={"/approvals?view=" + view} />}
    >
      <Segments
        label={msg("申请状态")}
        value={view}
        onChange={(next) => {
          setPrevious(counts ? { user, counts } : undefined);
          set(next);
        }}
        items={views.map((v) => ({ ...v, count: counts?.[v.id] }))}
      />
      <div className="lm-review-body" aria-busy={q.isPending}>
        {partial && (
          <div role="alert" className="lm-notice">
            {msg("部分审批来源暂不可用")}{" "}
            <Button variant="link" className="mn-link" onClick={() => void q.refetch()}>
              {msg("重试")}
            </Button>
          </div>
        )}
        {q.isError ? (
          <Failure error={q.error} retry={q.refetch} />
        ) : q.isPending ? (
          <Loading />
        ) : !q.data.items.length ? (
          <StateBlock
            state="empty"
            title={partial ? msg("暂无可显示的待办") : msg("当前分类暂无待办")}
          />
        ) : (
          <div className="lm-inbox-rows" key={view}>
            {q.data.items.map((item) => (
              <ReviewSummary
                key={item.source + ":" + item.id}
                item={item}
                hidden={hidden}
              />
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
function Requests({ user }: { user: string }) {
  const root = useQuery({
    queryKey: ["welfare", "home", "context", user],
    queryFn: ({ signal }) => welfare.context("", signal),
  });
  const [chosen, set] = useState("");
  const corps = root.isSuccess ? root.data.corporations : [];
  const id = corps.find((c) => c.id === chosen)?.id ?? corps[0]?.id ?? "";
  const cases = useQuery({
    queryKey: ["welfare", "cases", user, id, false, "", ""],
    queryFn: ({ signal }) => welfare.list(id, false, "", "", signal),
    enabled: !!id,
    refetchInterval: 30000,
  });
  const items = cases.isSuccess
    ? cases.data.items.filter((i) => i.account_id === user)
    : [];
  return (
    <Panel
      className="lm-inbox"
      title={msg("我的申请")}
      actions={
        <More to={"/welfare?view=mine&corp=" + encodeURIComponent(id)} />
      }
    >
      {corps.length > 1 && (
        <Select
          label={msg("军团")}
          value={id}
          onValueChange={set}
          options={corps.map((c) => ({ label: c.name, value: c.id }))}
        />
      )}
      {root.isError ? (
        <Failure error={root.error} retry={root.refetch} />
      ) : cases.isError ? (
        <Failure error={cases.error} retry={cases.refetch} />
      ) : root.isPending || (id && cases.isPending) ? (
        <Loading />
      ) : !items.length ? (
        <StateBlock state="empty" title={msg("暂无记录")} />
      ) : (
        <div className="lm-inbox-rows">
          {items.map((item) => (
            <Link
              to={
                (["solo", "srp"].includes(item.kind) ? "/losses" : "/welfare") +
                "?" +
                new URLSearchParams({ view: "mine", corp: id, case: item.id })
              }
              key={item.id}
              className="lm-brief"
            >
              <Mark icon={Gift} tone="iris" />
              <span>
                <b>{welfare.caseLabel(item)}</b>
                <small>
                  {item.detail.character_name} · #{item.id}
                </small>
              </span>
              <span>
                <b>{welfare.states[item.state] || item.state}</b>
                <small>{stamp(item.created_at)}</small>
              </span>
              <ChevronRight size={16} />
            </Link>
          ))}
        </div>
      )}
    </Panel>
  );
}
const states = {
  pending: msg("待发放"),
  cancel_requested: msg("取消待审核"),
  fulfilled: msg("已发放"),
  cancelled: msg("已取消"),
};
function Orders({ user, hidden }: { user: string; hidden: boolean }) {
  const q = useQuery({
    queryKey: ["exchange", "orders", user, false, ""],
    queryFn: ({ signal }) => getOrders(false, "", signal),
    refetchInterval: 30000,
  });
  return (
    <Panel
      className="lm-orders"
      title={msg("最近兑换")}
      actions={<More to="/exchange?view=orders" />}
    >
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isPending ? (
        <Loading />
      ) : !q.data.items.length ? (
        <StateBlock state="empty" title={msg("暂无兑换记录")} />
      ) : (
        q.data.items.slice(0, 3).map((r) => (
          <Link
            key={r.id}
            className="lm-brief"
            to={"/exchange?view=orders&order=" + encodeURIComponent(r.id)}
          >
            {r.type_id && r.type_id !== "0" ? (
              <EveImage className="lm-mark" kind="type" id={r.type_id} />
            ) : <Mark icon={Package} tone="gold" />}
            <span>
              <b>
                {r.name} × {formatNumber(r.quantity)}
              </b>
              <small>{r.recipient_name}</small>
            </span>
            <span>
              <b>
                {hidden
                  ? mask
                  : msg("{0} 果壳币", formatNumber(r.coins_minor / 100))}
              </b>
              <small>{stamp(r.created_at)}</small>
            </span>
            <Status
              tone={
                r.state === "fulfilled"
                  ? "mint"
                  : r.state === "cancelled"
                    ? "plain"
                    : "iris"
              }
            >
              {states[r.state]}
            </Status>
          </Link>
        ))
      )}
    </Panel>
  );
}
function Pocket({ user, money }: { user: string; money: MoneyControls }) {
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 2760px) and (min-height: 1660px)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const context = useWalletContext(user);
  const wallets = personal(context.isSuccess ? context.data.owners : []);
  const series = useLedger(user, "", wallets, money.period.value);
  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const sum = useQuery({
    queryKey: ["wallet", "summary", user, month],
    queryFn: ({ signal }) => summary(month, signal),
    enabled: wallets.length > 0,
    refetchInterval: 60000,
  });
  const data = wallets.map((o) =>
    sum.data?.items.find((i) => i.owner_id === o.id),
  );
  const totals = monthlyWallet(data, now);
  const amount = (value: string | null) => (money.hidden ? mask : whole(value));
  const compact = (value: string | null) => {
    if (money.hidden) return mask;
    if (value === null) return "—";
    return formatCompactISK(Math.trunc(Number(value)) * 100, getLocale());
  };
  const exact = (value: string | null) =>
    money.hidden || value === null ? undefined : whole(value) + " ISK";
  const flowAmount = (value: string | null) => {
    const text = compact(value);
    const unit = " ISK";
    return (
      <span title={exact(value)}>
        {text.endsWith(unit) ? <>{text.slice(0, -unit.length)}<small>{unit}</small></> : text}
      </span>
    );
  };
  const net = money.hidden ? 0 : Math.trunc(Number(totals.net));
  const pocket = (
    <Panel
      className="lm-pocket"
      title={
        <>
          <Link to={"/wallet?" + rangeQuery(money.period.value)}>
            {msg("个人钱包")}
          </Link>
          <Privacy money={money} />
        </>
      }
      actions={<Period money={money} />}
    >
      {context.isError ? (
        <Failure error={context.error} retry={context.refetch} />
      ) : context.isPending ? (
        <Loading />
      ) : !wallets.length ? (
        <StateBlock state="empty" title={msg("暂无可查看的钱包")} />
      ) : (
        <>
          {sum.isError ? (
            <Failure error={sum.error} retry={sum.refetch} />
          ) : (
            <div className="lm-pocket-summary">
              <strong>
                {sum.isPending ? "…" : flowAmount(totals.balance)}
              </strong>
              {sum.isSuccess && totals.net !== null && (
                <span className="lm-net">
                  {msg("本月净收支")}
                  <b data-tone={net > 0 ? "mint" : net < 0 ? "rose" : "plain"}
                    title={exact(totals.net)}>
                    {net > 0 && "+"}{compact(totals.net)}
                  </b>
                </span>
              )}
            </div>
          )}
          {series.isError ? (
            <Failure error={series.error} retry={series.refetch} />
          ) : series.isPending ? (
            <Loading />
          ) : money.hidden ? (
            <div className="lm-mask"><EyeOff aria-hidden="true" /></div>
          ) : !series.data.points.length || series.data.balance === null ? (
            <StateBlock state="empty" title={msg("暂无余额记录")} />
          ) : (
            <Suspense fallback={<Loading />}>
              <BalanceTrend points={series.data.points} />
            </Suspense>
          )}
          {sum.isSuccess && (
            <div className="lm-pair">
              <div>
                <span className="lm-mark" data-tone="mint"><ArrowDownLeft aria-hidden="true" /></span>
                <Pair label={msg("本月收入")}>{flowAmount(totals.income)}</Pair>
              </div>
              <div>
                <span className="lm-mark" data-tone="rose"><ArrowUpRight aria-hidden="true" /></span>
                <Pair label={msg("本月支出")}>{flowAmount(totals.expense)}</Pair>
              </div>
              <Button
                variant="link"
                type="button"
                className="mn-link"
                aria-label={msg("本月收支")}
                aria-haspopup="dialog"
                onClick={() => setOpen(true)}
              >
                {msg("明细")} <ChevronRight size={15} aria-hidden="true" />
              </Button>
              {open && (
                <DetailDrawer title={msg("本月收支")} close={() => setOpen(false)}>
                  <h3>ISK</h3>
                  <Facts items={[
                    [msg("当前余额"), amount(totals.balance)],
                    [msg("本月收入"), amount(totals.income)],
                    [msg("本月支出"), amount(totals.expense)],
                    [msg("本月净收支"), amount(totals.net)],
                    [msg("已缴军团税"), amount(totals.tax)],
                    [msg("市场交易净额"), amount(totals.market)],
                  ]} />
                  <h3>{msg("本月日均，不含转账")}</h3>
                  <Facts items={[
                    [msg("赚钱速度"), amount(totals.earnedPerDay)],
                    [msg("花钱速度"), amount(totals.spentPerDay)],
                  ]} />
                </DetailDrawer>
              )}
            </div>
          )}
        </>
      )}
    </Panel>
  );
  // The wide grid depends on this panel being present, including between periods.
  if (!wide || !wallets.length) return pocket;
  return (
    <>
      {pocket}
      <Panel title={msg("最近流水")} className="lm-board-recent" actions={<More to={"/wallet?" + rangeQuery(money.period.value)} />}>
        {series.isError ? (
          <Failure error={series.error} retry={series.refetch} />
        ) : series.isPending ? (
          <Loading />
        ) : (
          <Recent key={rangeQuery(money.period.value)} items={series.data.entries} hidden={money.hidden} />
        )}
      </Panel>
    </>
  );
}
export default function Workbench(props: HomeProps) {
  const { nav, user, money, resolving } = props;
  const has = (path: string) => nav.byPath.has(path);
  const quick = [
    "/contracts",
    "/losses",
    "/exchange",
    "/attendance",
    "/skills",
    "/fittings",
  ]
    .map((k) => nav.byPath.get(k))
    .filter((p) => !!p)
    .slice(0, 4);
  return (
    <div className="lm-board">
      <Metrics {...props} />
      {resolving ? (
        <Panel title={msg("正在加载")} className="lm-inbox">
          <Loading />
        </Panel>
      ) : has("/approvals") ? (
        <Review user={user} hidden={money.hidden} />
      ) : has("/welfare") ? (
        <Requests user={user} />
      ) : null}
      {has("/wallet") && <Pocket user={user} money={money} />}
      {!!quick.length && (
        <Panel title={msg("常用入口")} className="lm-quick">
          <div>
            {quick.map((p, i) => (
              <Link key={p.id} to={p.path}>
                <Mark
                  icon={p.icon}
                  tone={
                    i === 0
                      ? "gold"
                      : i === 1
                        ? "mint"
                        : i === 2
                          ? "iris"
                          : "blue"
                  }
                />
                {p.label}
              </Link>
            ))}
          </div>
        </Panel>
      )}
      {has("/exchange") && <Orders user={user} hidden={money.hidden} />}
    </div>
  );
}
