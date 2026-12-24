import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { Activity, ArrowUpRight, Building2, CalendarDays, ChevronRight, UsersRound, type LucideIcon } from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import type { PAPReport } from "@/modules/attendance/pap-api";
import type { Structure } from "@/modules/structures/api";
import { Segments } from "../../ui";
import { buildingList, buildingName, fuelAlert, fuelLevel } from "./data";
import { useMinute } from "./hooks";
import { stateNames } from "./structure-states";
import { beijingTime, fuelRemaining, headcountSummary, type RecentEvent, type OnlineStats } from "./overview-data";
import "./overview.css";

type Period = "7" | "28";
type Query<T> = Pick<UseQueryResult<T>, "data" | "isError" | "isPending" | "error" | "refetch">;
type Props = {
  corpId: string;
  population?: number;
  pap?: PAPReport;
  online: Query<OnlineStats>;
  weekly: Query<OnlineStats>;
  period: Period;
  onPeriod: (value: Period) => void;
  recent: Query<RecentEvent[]>;
  sites?: Query<{ items: Structure[] }>;
};
const format = new Intl.NumberFormat(getLocale());
const periods = [
  { id: "7", label: msg("近 7 天") },
  { id: "28", label: msg("近 4 周") },
] as const;

function ReadState({ query, empty }: { query: Query<unknown>; empty: string }) {
  if (query.isError) return <div className="ops-blank" role="alert">
    {query.error?.message || msg("加载失败")}
    <button className="ops-jump" type="button" onClick={() => void query.refetch()}>{msg("重试")}</button>
  </div>;
  return <p className="ops-blank" role="status">{query.isPending ? msg("正在读取") : empty}</p>;
}

function Stat({ icon: Icon, name, value, hint, to }: {
  icon: LucideIcon; name: string; value?: number | null; hint: string; to?: string;
}) {
  const children = <>
    <small><Icon size={16} aria-hidden="true" />{name}</small>
    <strong>{value == null ? "—" : format.format(value)}</strong>
    <small>{hint}</small>
  </>;
  return to ? <Link className="ops-stat" to={to}>{children}</Link> : <div className="ops-stat">{children}</div>;
}

function Caption({ title, children }: { title: string; children: ReactNode }) {
  return <header className="ops-caption"><h2>{title}</h2>{children}</header>;
}

function OnlinePanel({ online, weekly, period, onPeriod }: Pick<Props, "online" | "weekly" | "period" | "onPeriod">) {
  const byWeek = period === "28";
  const query = byWeek ? weekly : online;
  const points = (byWeek ? query.data?.weeks : query.data?.days) ?? [];
  const summary = headcountSummary(points);
  return <section className="ops-panel ops-online">
    <Caption title={msg("在线成员")}>
      <Segments label={msg("统计周期")} value={period} items={periods} onChange={onPeriod} />
    </Caption>
    {!summary || query.isError ? <ReadState query={query} empty={msg("暂无在线采样")} /> : <>
      <div className="ops-range">
        <span>{byWeek ? msg("周均在线") : msg("日均在线")} <b>{format.format(summary.mean)}</b></span>
        <span>{msg("最高")} <b>{format.format(summary.max)}</b></span>
        <span>{msg("最低")} <b>{format.format(summary.min)}</b></span>
      </div>
      <ol className="ops-bars" aria-label={msg("在线成员")}>
        {points.map(({ date, online_members: count }, index) => {
          const label = byWeek ? msg("第 {0} 周", index + 1) : msg("{0}日", Number(date.slice(-2)));
          const shown = count == null ? "—" : format.format(count);
          const caption = byWeek ? msg("自 {0} 起 7 天", date) : date;
          return <li key={date} title={caption + " · " + shown} aria-label={caption + " · " + shown}>
            <b>{shown}</b>
            <span aria-hidden="true" style={{ height: ((count ?? 0) / (summary.max || 1)) * 72 + "%" }} />
            <small>{label}</small>
          </li>;
        })}
      </ol>
    </>}
  </section>;
}

function EventsPanel({ query }: { query: Props["recent"] }) {
  return <section className="ops-panel ops-recent">
    <Caption title={msg("近期活动")}>
      <Link className="ops-jump" to="/attendance?view=events">{msg("军团考勤")} <ArrowUpRight size={15} aria-hidden="true" /></Link>
    </Caption>
    {!query.data?.length || query.isError ? <ReadState query={query} empty={msg("暂无活动记录")} /> :
      <div className="ops-list" role="region" aria-label={msg("近期活动")} tabIndex={0}>
        <div className="ops-event ops-columns" aria-hidden="true">
          <span>{msg("活动")}</span><span>{msg("建制")}</span><span>{msg("指挥")}</span><span>{msg("状态")}</span><span>{msg("人数")}</span>
        </div>
        {query.data.map(event =>
          <Link className="ops-event ops-row" key={event.id} to={"/attendance?view=events&event=" + event.id}>
            <span className="ops-symbol"><CalendarDays aria-hidden="true" size={18} /></span>
            <span className="ops-label"><strong>{event.title}</strong><small>
              <time dateTime={event.starts_at}>{beijingTime(event.starts_at)}</time>
              {event.solar_system && " · " + event.solar_system}
            </small></span>
            <span className="ops-extra">{event.doctrine || "—"}</span>
            <span className="ops-extra">{event.commander || "—"}</span>
            <span className="ops-stage" data-active={event.state === "open"}>{event.state === "open" ? msg("进行中") : msg("已结束")}</span>
            <span className="ops-count">{msg("{0} 人", format.format(event.participants))}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </Link>)}
      </div>}
  </section>;
}

function WatchRow({ item, now }: { item: Structure; now: number }) {
  const level = fuelLevel(item.fuel_expires, now);
  const left = fuelRemaining(item.fuel_expires, now);
  const zone = item.solar_system_name || (item.solar_system_id === "0" ? "—" : item.solar_system_id);
  const type = item.type_name || (item.kind === "pos" ? msg("POS") : msg("Upwell 建筑"));
  const state = Object.hasOwn(stateNames, item.state) ? stateNames[item.state] : item.state || msg("未知");
  const services = Array.isArray(item.services) ? item.services.map(s => s?.name).filter(v => typeof v === "string" && v).join(" · ") : "";
  return <div className="ops-site ops-row" data-level={level} role="row">
    <span className="ops-symbol" aria-hidden="true"><Building2 size={18} /></span>
    <span className="ops-label" role="rowheader"><strong>{buildingName(item)}</strong>
      <small><span className="ops-zone">{zone} · </span>{type}</small>
    </span>
    <span className="ops-field" role="cell">{zone}</span>
    <span className="ops-service" role="cell">{services || "—"}</span>
    <span className="ops-field" role="cell"><span className="ops-status">{state}</span></span>
    <span className="ops-field ops-fuel" role="cell">
      <span>{left?.label ?? msg("未获取")}</span>
      {left && <span className="ops-meter" aria-hidden="true"><span style={{ width: left.percent + "%" }} /></span>}
    </span>
    <span className="ops-until" role="cell">
      {left ? <time dateTime={item.fuel_expires}>{beijingTime(item.fuel_expires)}</time> : "—"}
      {left && level !== "normal" && <small className="ops-compact-alert">{left.label}</small>}
    </span>
  </div>;
}

function WatchPanel({ items, query, now, to }: {
  items: Structure[]; query: NonNullable<Props["sites"]>; now: number; to: string;
}) {
  return <section className="ops-panel mt-watch">
    <Caption title={msg("建筑值守")}>
      <Link className="ops-jump" to={to}>{msg("全部建筑")} <ArrowUpRight size={15} aria-hidden="true" /></Link>
    </Caption>
    {query.isError || !items.length ? <ReadState query={query} empty={msg("暂无数据")} /> :
      <div className="ops-list" role="table" aria-label={msg("建筑值守")} tabIndex={0}>
        <div className="ops-site ops-columns" role="row">
          <span role="columnheader">{msg("建筑")}</span>
          <span role="columnheader">{msg("所在星系")}</span>
          <span role="columnheader" className="ops-service">{msg("建筑服务")}</span>
          <span role="columnheader">{msg("当前状态")}</span>
          <span role="columnheader">{msg("剩余燃料")}</span>
          <span role="columnheader">{msg("燃料到期（北京）")}</span>
        </div>
        {items.map(item => <WatchRow key={item.kind + item.id} item={item} now={now} />)}
      </div>}
  </section>;
}

export function OperationsOverview(props: Props) {
  const { corpId, population, online, recent, sites, pap } = props;
  const now = useMinute();
  const items = buildingList(sites?.data?.items ?? [], corpId, "", "", false, now);
  const measured = items.some(s => fuelLevel(s.fuel_expires, now) !== "unknown");
  const alerts = !sites?.data || sites.isError || (!measured && items.length > 0)
    ? null : items.filter(s => fuelAlert(s, now)).length;
  const to = "/structures?corporation_id=" + encodeURIComponent(corpId);
  const count = online.isError ? null : online.data?.online_members;
  // Public corporation size is a character count, while activity is per account.
  const observed = online.data?.members.filter(member => member.samples > 0).length ?? 0;
  return <>
    <section className="ops-stats" aria-label={msg("运营指标")}>
      <Stat icon={UsersRound} name={msg("军团成员")} value={population}
        hint={population == null ? msg("暂无公开快照") : msg("公开快照")} />
      <Stat icon={CalendarDays} name={msg("本月军团 PAP")} value={pap?.points}
        hint={pap ? msg("{0} 场活动", format.format(pap.events)) : msg("等待同步")} to="/attendance?view=pap" />
      <Stat icon={Activity} name={msg("近 7 日在线成员")} value={count}
        hint={count != null && observed ? msg("采样成员占比 {0}%", Math.round(count / observed * 100)) : msg("等待采样")} to="/attendance?view=online" />
      {sites && <Stat icon={Building2} name={msg("燃料告警")} value={alerts}
        hint={sites.data && !sites.isError ? msg("{0} 座建筑", items.length) : "—"} to={to + "&alerts=1"} />}
    </section>
    <div className="ops-panels">
      <OnlinePanel {...props} />
      <EventsPanel query={recent} />
      {sites && <WatchPanel items={items} query={sites} now={now} to={to} />}
    </div>
  </>;
}
