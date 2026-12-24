import type { Event, Entry } from "@/modules/attendance/api";
import type { Structure } from "@/modules/structures/api";
import { contains } from "../operations/records";

export function buildingName(item: Pick<Structure, "name" | "id">) {
  return item.name.trim() || "#" + item.id;
}

export function eventStage(event: Event, now: number) {
  return event.state === "closed"
    ? "closed"
    : Date.parse(event.starts_at) > now
      ? "upcoming"
      : "active";
}
const rank = { active: 0, upcoming: 1, closed: 2 };
export function eventPage(
  events: Event[],
  stage: string,
  query: string,
  now: number,
) {
  return events
    .filter(
      (e) =>
        (!stage || stage === eventStage(e, now)) &&
        contains(query, e.title, e.id),
    )
    .sort((a, b) => {
      const group = eventStage(a, now);
      return (
        rank[group] - rank[eventStage(b, now)] ||
        (Date.parse(a.starts_at) - Date.parse(b.starts_at)) *
          (group === "upcoming" ? 1 : -1)
      );
    });
}
export function fleetMix(entries: Entry[]) {
  const ships = new Map<string, { id: string; name: string; count: number }>(),
    seen = new Set<string>();
  for (const e of entries) {
    const id = e.ship_type_id;
    if (!e.present || !id || id === "0" || seen.has(e.character_id)) continue;
    seen.add(e.character_id);
    const value = ships.get(id) ?? {
      id,
      name: e.ship_name || "#" + id,
      count: 0,
    };
    value.count++;
    ships.set(id, value);
  }
  return [...ships.values()].sort((a, b) => b.count - a.count);
}
export function fuelLevel(expires: string | undefined, now: number) {
  if (!expires) return "unknown";
  const delta = Date.parse(expires) - now;
  return !Number.isFinite(delta)
    ? "unknown"
    : delta <= 0
      ? "expired"
      : delta <= 86400000
        ? "critical"
        : delta <= 259200000
          ? "warning"
          : "normal";
}
export function fuelAlert(item: Structure, now: number) {
  const level = fuelLevel(item.fuel_expires, now);
  return level !== "unknown" && level !== "normal";
}
export const buildingType = (s: Structure) => s.kind + ":" + s.type_id;
export function buildingList(
  items: Structure[],
  corp: string,
  type: string,
  query: string,
  alerts: boolean,
  now: number,
) {
  return items
    .filter(
      (s) =>
        (!corp || s.corporation_id === corp) &&
        (!type || buildingType(s) === type) &&
        (!alerts || fuelAlert(s, now)) &&
        contains(
          query,
          s.name,
          s.solar_system_name,
          s.type_name,
          s.corporation_name,
        ),
    )
    .sort((a, b) => expiry(a) - expiry(b));
}
function expiry(item: Structure) {
  const t = Date.parse(item.fuel_expires ?? "");
  return Number.isFinite(t) ? t : Infinity;
}
export function paneSize(
  container: number,
  kind: "events" | "members" | "fittings" | "feedback",
  preferred?: number,
) {
  if (kind === "fittings" || kind === "feedback") {
    const max = Math.min(
      kind === "feedback" ? 720 : 520,
      Math.floor(container * 0.45),
    );
    const min = Math.min(256, max);
    const initial =
      preferred && Number.isFinite(preferred)
        ? preferred
        : Math.round(container * (kind === "feedback" ? 0.34 : 0.22));
    return { min, max, width: Math.min(max, Math.max(min, initial)) };
  }
  const directory = kind === "members";
  const max = Math.min(
    directory ? 720 : 460,
    Math.floor(container * (directory ? 0.45 : 0.4)),
  );
  const min = Math.min(directory ? 320 : 288, max);
  const fallback = directory ? Math.round(container * 0.28) : 340;
  return {
    min,
    max,
    width: Math.min(
      max,
      Math.max(
        min,
        preferred && Number.isFinite(preferred) ? preferred : fallback,
      ),
    ),
  };
}
