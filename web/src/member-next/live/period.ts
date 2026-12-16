import { useState } from "react";
import { useSearchParams } from "react-router-dom";
export type Interval = { from: string; until: string };
// Daily charts materialize even days without transactions. Exclude pre-epoch URL dates.
export const earliestDay = "1970-01-01";
export const localDay = (date: Date) =>
  [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
const start = (s: string) => new Date(s + "T00:00:00");
export function dayAfter(day: string, delta = 1) {
  const date = start(day);
  date.setDate(date.getDate() + delta);
  return localDay(date);
}
export function validRange(p: Interval, today = localDay(new Date())) {
  return (
    [p.from, p.until].every(
      (s) =>
        /^\d{4}-\d\d-\d\d$/.test(s) &&
        s >= earliestDay &&
        localDay(start(s)) === s,
    ) &&
    p.from <= p.until &&
    p.until <= today
  );
}
export function apiRange(p: Interval) {
  return {
    from: start(p.from).toISOString(),
    until: start(dayAfter(p.until)).toISOString(),
  };
}
export function daysBack(n: number, today = localDay(new Date())): Interval {
  return { from: dayAfter(today, 1 - n), until: today };
}
export const rangeQuery = (p: Interval) =>
  new URLSearchParams({ ...p }).toString();
export function usePeriod() {
  const [params, setParams] = useSearchParams();
  const [saved, save] = useState<Interval>(() => daysBack(14));
  const requested = {
    from: params.get("from") ?? "",
    until: params.get("until") ?? "",
  };
  const value = validRange(requested) ? requested : saved;
  // Direct links and history navigation must also update the shared workspace period.
  if (value.from !== saved.from || value.until !== saved.until) save(value);
  const change = (p: Interval) => {
    if (!validRange(p)) return;
    setParams((old) => {
      const next = new URLSearchParams(old);
      next.set("from", p.from);
      next.set("until", p.until);
      return next;
    });
  };
  return { value, change };
}
export type MoneyControls = {
  period: ReturnType<typeof usePeriod>;
  hidden: boolean;
  toggle: () => void;
};
