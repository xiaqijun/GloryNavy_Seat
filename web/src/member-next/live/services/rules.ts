import type { Skill } from "@/modules/skills/api";
import type { Contract } from "@/modules/eve/contracts-api";
import type { Appraisal } from "@/modules/market/api";
import { contains } from "../operations/records";
export function skillState(s: Skill) {
  if (s.active === null) return "unknown";
  if (s.active < s.trained) return "limited";
  return "effective";
}
export function skillGroups(rows: Skill[]) {
  const totals = new Map<string, number>();
  for (const r of rows)
    totals.set(r.group, (totals.get(r.group) ?? 0) + r.points);
  return [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
export function matchSkills(
  rows: Skill[],
  english: Map<string, string>,
  group: string,
  state: string,
  q: string,
) {
  return rows.filter(
    (r) =>
      (!group || group === r.group) &&
      (!state || skillState(r) === state) &&
      contains(q, r.id, r.name, english.get(r.id), r.group),
  );
}
export function canEstimate(c: Contract, now: number) {
  return (
    c.status === "outstanding" &&
    (c.type === "item_exchange" || c.type === "auction") &&
    c.acceptor.id === "0" &&
    !c.date_accepted &&
    Date.parse(c.date_expired) > now
  );
}
export function itemText(value: Appraisal) {
  return value.lines
    .map((l) => (l.name || l.input) + "\t" + l.quantity)
    .join("\n");
}
export function transferable(value: Appraisal) {
  return (
    value.complete &&
    value.lines.length > 0 &&
    value.lines.every(
      (l) =>
        l.status === "ready" &&
        l.type_id !== "0" &&
        /^[1-9]\d*$/.test(l.quantity) &&
        !!l.name.trim() &&
        !/[\r\n\t]/.test(l.name) &&
        l.buy !== null &&
        l.mid !== null &&
        l.sell !== null,
    )
  );
}
export function routeOptions(
  routes: import("@/modules/courier/api").Routes | undefined,
  origin: string,
) {
  const open = routes?.routes.filter((r) => !r.paused) ?? [];
  const categories = routes?.location_categories ?? {};
  const compare = (a: string, b: string) =>
    (categories[a]?.category_priority ?? 999999) -
      (categories[b]?.category_priority ?? 999999) || a.localeCompare(b);
  const choice = (label: string, value = label) => ({
    value,
    label,
    group: categories[label]?.category_name || "",
  });
  const origins = [...new Set(open.map((r) => r.start))]
    .sort(compare)
    .map((v) => choice(v));
  const destinations = open
    .filter((r) => r.start === origin)
    .sort(
      (a, b) =>
        compare(a.end, b.end) ||
        a.transport_type.localeCompare(b.transport_type),
    );
  return {
    origins,
    destinations,
    options: destinations.map((r) => choice(r.end, String(r.id))),
  };
}
