import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Coins,
  Orbit,
  ShieldCheck,
  UsersRound,
  Package,
  Ship,
  Eye,
  EyeOff,
  type LucideIcon,
} from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import {
  DetailDrawer,
  Facts,
  Panel,
  Segments,
  StateBlock,
  Status,
  type Tone,
} from "../ui";
import type { MemberNavigation } from "../navigation";
import { phoneQuery } from "../navigation";
import { dayAfter, localDay, usePeriod } from "../live/period";
import { PeriodControl } from "../live/period-control";

import { labels, type Sample } from "./examples";
const number = (n: number) => n.toLocaleString(getLocale());

export function Mark({ icon: Icon, tone }: { icon: LucideIcon; tone: Tone }) {
  return (
    <span className="mn-mark" data-tone={tone}>
      <Icon size={19} />
    </span>
  );
}
export function Item({ item: r }: { item: Sample }) {
  return (
    <div className="mn-item" title={`${r.label} #${r.id} · ${r.item}`}>
      <Mark icon={r.icon} tone={r.tone} />
      <div>
        <b>{r.label}</b>
        <small>
          #{r.id} · {r.item}
        </small>
      </div>
    </div>
  );
}
export function Badge({ item: r }: { item: Sample }) {
  return (
    <Status tone={r.state === 0 ? "gold" : r.state === 1 ? "iris" : "mint"}>
      {labels[r.state]}
    </Status>
  );
}
export function RecordDetail({
  item: r,
  close,
}: {
  item: Sample;
  close: () => void;
}) {
  return (
    <DetailDrawer title={r.label + " #" + r.id} close={close}>
      <header className="mn-row">
        <Item item={r} />
        <Badge item={r} />
      </header>
      <Facts
        items={[
          [msg("申请人"), r.name],
          [msg("接收角色"), r.recipient],
          [msg("金额 / 物品"), r.amount],
          [msg("提交时间"), r.date],
          [msg("数据来源"), msg("模拟数据")],
        ]}
      />
    </DetailDrawer>
  );
}
export function RecordRow({
  item: r,
  open,
  hidden = false,
}: {
  item: Sample;
  open: () => void;
  hidden?: boolean;
}) {
  return (
    <button className="mn-record" data-grid-action="open" onClick={open}>
      <Mark icon={r.icon} tone={r.tone} />
      <span>
        <b>{r.label}</b>
        <small>
          {r.name} · #{r.id}
        </small>
      </span>
      <span className="mn-note">{r.item}</span>
      <span className="mn-end">
        <b>{hidden ? "••••••" : r.amount}</b>
        <small>{r.date}</small>
      </span>
      <ChevronRight size={15} />
    </button>
  );
}

const history = [
  6.4, 6.57, 6.39, 6.77, 6.94, 6.87, 7.13, 6.97, 7.22, 7.13, 7.49, 7.18, 7.43,
  7.58, 7.65, 7.6, 7.74, 7.91, 7.83, 7.95, 8.13, 7.99, 8.05, 7.96, 8.11, 8.18,
  8.21, 8.37, 8.34, 8.36254,
];
function BalanceChart({
  samples,
  first,
}: {
  samples: number[];
  first: string;
}) {
  const days = samples.length;
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const middle = (min + max) / 2;
  const span = Math.max(max - min, 0.02);
  const path = samples
    .map(
      (n, i) =>
        (i ? "L" : "M") +
        ((i * 600) / Math.max(days - 1, 1)).toFixed(2) +
        " " +
        (75 - (120 * (n - middle)) / span).toFixed(1),
    )
    .join(" ");
  const format = new Intl.DateTimeFormat(getLocale(), {
    month: "2-digit",
    day: "2-digit",
  });
  const date = (i: number) =>
    format.format(new Date(dayAfter(first, i) + "T12:00:00"));
  const ticks = new Set(
    [0, 1 / 3, 2 / 3, 1].map((i) => Math.round((days - 1) * i)),
  );
  return (
    <div
      className="mn-trend"
      role="img"
      aria-label={msg("钱包余额趋势，{0} 至 {1}", date(0), date(days - 1))}
    >
      <div className="mn-axis">
        {[middle + span / 2, middle, middle - span / 2].map((n) => (
          <span key={n}>{n.toFixed(2)}B</span>
        ))}
      </div>
      <svg viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="balance-fill" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".28" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
          </linearGradient>
        </defs>
        {[15, 75, 135].map((y) => (
          <path
            key={y}
            d={"M0 " + y + "h600"}
            stroke="var(--border)"
            strokeDasharray="4 5"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {days === 1 ? (
          <circle cx="300" cy="75" r="4" fill="currentColor" />
        ) : (
          <>
            <path d={path + "L600 150H0Z"} fill="url(#balance-fill)" />
            <path
              d={path}
              stroke="currentColor"
              fill="none"
              vectorEffect="non-scaling-stroke"
              strokeWidth="2.3"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
      <div className="mn-dates">
        {[...ticks].map((i) => (
          <span key={i}>{date(i)}</span>
        ))}
      </div>
    </div>
  );
}
export function WalletPanel({
  hidden,
  toggle,
}: {
  hidden: boolean;
  toggle: () => void;
}) {
  const period = usePeriod();
  const { from, until } = period.value;
  // The preview contains 30 daily closings in billions. Use just the dated
  // samples in the interval, including the previous closing for a one-day net.
  const today = localDay(new Date());
  const rows = history
    .map((balance, i) => ({
      date: dayAfter(today, i + 1 - history.length),
      balance,
      net: balance - (history[i - 1] ?? history[0]),
    }))
    .filter((row) => row.date >= from && row.date <= until);
  const net = rows.reduce((sum, row) => sum + row.net, 0);
  const income = rows.reduce(
    (sum, row) => sum + Math.max(row.net, 0) + 0.06,
    0,
  );
  const money = (n: number) =>
    hidden ? "••••••" : !rows.length ? "—" : n.toFixed(2) + "B ISK";
  return (
    <Panel
      className="mn-wallet"
      title={
        <>
          <Link to="/wallet">{msg("个人钱包")}</Link>
          <button
            className="mn-icon"
            aria-label={hidden ? msg("显示金额") : msg("隐藏金额")}
            onClick={toggle}
          >
            {hidden ? <EyeOff /> : <Eye />}
          </button>
        </>
      }
      actions={<PeriodControl {...period} />}
    >
      <strong>
        {hidden ? "••••••" : number(8362540000)} <small>ISK</small>
      </strong>
      <div className="mn-net">
        {msg("净收入")}
        <b data-negative={(!hidden && net < 0) || undefined}>
          {!hidden && net > 0 && "+"}
          {money(net)}
        </b>
      </div>
      {hidden ? (
        <div className="mn-concealed">••••••</div>
      ) : rows.length ? (
        <BalanceChart
          first={rows[0].date}
          samples={rows.map((row) => row.balance)}
        />
      ) : (
        <div className="mn-concealed" role="status">
          {msg("暂无记录")}
        </div>
      )}
      <div className="mn-sums">
        <div>
          <small>
            <ArrowUpRight size={16} />
            {msg("收入")}
          </small>
          <b>{money(income)}</b>
        </div>
        <div>
          <small>
            <ArrowDownRight size={16} />
            {msg("支出")}
          </small>
          <b>{money(income - net)}</b>
        </div>
      </div>
    </Panel>
  );
}

const stats = [
  {
    label: msg("果壳币"),
    value: number(12680.5),
    icon: Coins,
    tone: "gold",
    to: "/exchange",
  },
  {
    label: msg("联盟 PAP"),
    value: "3 / 3",
    icon: Orbit,
    tone: "mint",
    to: "/attendance",
  },
  {
    label: msg("军团 PAP"),
    value: "18",
    icon: ShieldCheck,
    tone: "iris",
    to: "/attendance",
  },
  {
    label: msg("绑定角色"),
    value: "5",
    icon: UsersRound,
    tone: "blue",
    to: "/account",
  },
] as const;
const quick = ["/contracts", "/losses", "/exchange", "/attendance"];
export function Workbench({
  nav,
  items,
  hidden,
  toggle,
}: {
  nav: MemberNavigation;
  items: Sample[];
  hidden: boolean;
  toggle: () => void;
}) {
  const [active, choose] = useState("0"),
    [detail, show] = useState<Sample>();
  const review = nav.byPath.has("/approvals");
  const groups = [0, 1].map((i) => items.filter((r) => r.state === i));
  const current = groups[Number(active)];
  const list = useRef<HTMLDivElement>(null);
  const [limit, resize] = useState(4);
  useEffect(() => {
    const rows = list.current!;
    const todo = rows.closest<HTMLElement>(".mn-todo")!;
    const grid = todo.parentElement!;
    const recent = grid.querySelector<HTMLElement>(".mn-recent")!;
    const main = grid.closest("main")!;
    const measure = () => {
      if (matchMedia(phoneQuery).matches) return resize(3);
      if (grid.clientWidth === todo.offsetWidth) return resize(5);
      const row = rows.querySelector<HTMLElement>(".mn-record");
      if (!row) return;
      // Measure the space outside this list, independently of its current record count.
      const available =
        window.innerHeight -
        (rows.getBoundingClientRect().top + window.scrollY) -
        parseFloat(getComputedStyle(todo).paddingBottom) -
        parseFloat(getComputedStyle(grid).rowGap) -
        recent.offsetHeight -
        parseFloat(getComputedStyle(main).paddingBottom) -
        3;
      const height = parseFloat(getComputedStyle(row).minHeight);
      resize(Math.max(3, Math.min(15, Math.floor(available / height))));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    observer.observe(recent);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, [active]);
  const all = (path: string) => (
    <Link className="mn-all" to={path}>
      {msg("全部")}
      <ChevronRight size={15} />
    </Link>
  );
  return (
    <div className="mn-workbench">
      <div className="mn-stats mn-card">
        {stats.map((s) => (
          <Link key={s.label} to={s.to}>
            <Mark icon={s.icon} tone={s.tone} />
            <div>
              <small>{s.label}</small>
              <b>{hidden && s.tone === "gold" ? "••••••" : s.value}</b>
            </div>
            <ChevronRight size={15} />
          </Link>
        ))}
      </div>
      <Panel
        title={review ? msg("审批待办") : msg("我的申请")}
        actions={all(
          review ? "/approvals?tab=" + active : "/requests?tab=" + active,
        )}
        className="mn-todo"
      >
        <Segments
          label={msg("申请状态")}
          items={groups.map((g, i) => ({
            id: String(i),
            label: labels[i],
            count: g.length,
          }))}
          value={active}
          onChange={choose}
        />
        <div
          ref={list}
          className="mn-rows"
          style={{
            minHeight:
              "calc(var(--row) * " +
              Math.min(limit, Math.max(...groups.map((g) => g.length))) +
              " + 1px)",
          }}
        >
          {current.length ? (
            current
              .slice(0, limit)
              .map((r) => (
                <RecordRow
                  key={r.id}
                  item={r}
                  open={() => show(r)}
                  hidden={hidden}
                />
              ))
          ) : (
            <StateBlock state="empty" title={msg("暂无记录")} />
          )}
        </div>
      </Panel>
      <WalletPanel hidden={hidden} toggle={toggle} />
      <Panel title={msg("常用入口")} className="mn-quick">
        <div className="mn-shortcuts">
          {quick.map((key, i) => {
            const p = nav.byPath.get(key);
            return (
              p && (
                <Link to={key} key={key}>
                  <Mark icon={p.icon} tone={stats[i].tone} />
                  {p.label}
                </Link>
              )
            );
          })}
        </div>
      </Panel>
      <Panel
        className="mn-recent"
        title={msg("最近兑换")}
        actions={all("/exchange")}
      >
        <Link to="/exchange">
          <Mark icon={Ship} tone="blue" />
          <b>{msg("巡洋舰配装")}</b>
          <small>{hidden ? "••••••" : msg("{0} 果壳币", 100)}</small>
          <Status tone="iris">{msg("待发放")}</Status>
        </Link>
        <Link to="/exchange">
          <Mark icon={Package} tone="gold" />
          <b>{msg("燃料补给")}</b>
          <small>{hidden ? "••••••" : msg("{0} 果壳币", 50)}</small>
          <Status tone="mint">{msg("已交付")}</Status>
        </Link>
      </Panel>
      {detail && <RecordDetail item={detail} close={() => show(undefined)} />}
    </div>
  );
}
