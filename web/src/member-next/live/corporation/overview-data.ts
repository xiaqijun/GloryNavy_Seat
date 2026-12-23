import { getData } from "@/lib/http";
import { getLocale, msg } from "@/lib/i18n";
import { isEventList, isOnline, type Event, type Online } from "@/modules/attendance/api";

export type RecentEvent = Event & {
  solar_system?: string;
  doctrine?: string;
  commander?: string;
};
type Headcount = { date: string; online_members?: number | null };
export type OnlineStats = Omit<Online, "days"> & {
  online_members?: number | null;
  days: (Online["days"][number] & Headcount)[];
  weeks?: Headcount[];
};

function isHeadcount(point: unknown): point is Headcount {
  if (!point || typeof point !== "object" || !("date" in point) ||
      typeof point.date !== "string" || !/^\d{4}-\d\d-\d\d$/.test(point.date)) return false;
  return !("online_members" in point) || validCount(point.online_members);
}
function validCount(value: unknown) {
  return value == null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

// A rolling deploy can still serve time-only samples. Missing headcounts never mean zero.
export function isOnlineStats(value: unknown): value is OnlineStats {
  return isOnline(value) && value.days.every(isHeadcount) &&
    (!("online_members" in value) || validCount(value.online_members)) &&
    (!("weeks" in value) || (Array.isArray(value.weeks) && value.weeks.length === 4 && value.weeks.every(isHeadcount)));
}

export function getOnlineStats(corporation: string, days: "7" | "28", signal: AbortSignal) {
  const params = new URLSearchParams({ corporation_id: corporation, days, member: "" });
  return getData("/api/v1/attendance/online?" + params, isOnlineStats, signal);
}

export function isRecentList(value: unknown): value is { events: RecentEvent[]; next_cursor: string } {
  return isEventList(value) && value.events.every((event: RecentEvent) =>
    [event.solar_system, event.doctrine, event.commander].every(v => v == null || typeof v === "string"));
}

export async function getRecentEvents(corporation: string, signal: AbortSignal) {
  const params = new URLSearchParams({ recent_corporation_id: corporation });
  const result = await getData("/api/v1/attendance/events?" + params, isRecentList, signal);
  return result.events.filter(event => event.corporation_id === corporation).slice(0, 11);
}

export function headcountSummary(points: Headcount[]) {
  const values = points.flatMap(p => p.online_members == null ? [] : [p.online_members]);
  if (!values.length) return null;
  return {
    mean: Math.round(values.reduce((total, n) => total + n, 0) / values.length),
    min: Math.min(...values), max: Math.max(...values),
  };
}

const beijing = new Intl.DateTimeFormat(getLocale(), {
  timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function beijingTime(iso?: string) {
  const time = Date.parse(iso ?? "");
  return Number.isFinite(time) ? beijing.format(time) : "—";
}

export function fuelRemaining(iso: string | undefined, now: number) {
  const ms = Date.parse(iso ?? "") - now;
  if (!Number.isFinite(ms)) return null;
  const h = Math.floor(ms / 3600000);
  const label = ms <= 0 ? msg("已耗尽")
    : h < 1 ? msg("不足 1 小时")
    : h < 72 ? msg("{0} 小时", h)
    : msg("{0} 天 {1} 小时", Math.floor(h / 24), h % 24);
  return { label, percent: Math.min(100, Math.max(0, ms / (30 * 86400000) * 100)) };
}
