import type { CatalogEntry } from "@/modules/exchange/catalog-api";
import type { Reward } from "@/modules/exchange/rewards-api";
import type { SyncTarget } from "@/modules/eve/sync-api";

export type Row = { entry: CatalogEntry; offer?: Reward };
export function availability(r: Row) {
  if (r.entry.archived) return "archived";
  if (!r.offer) return "unknown";
  return r.offer.enabled ? "listed" : "hidden";
}
export function catalogRows(
  entries: CatalogEntry[],
  rewards: Reward[] | undefined,
  term: string,
  state: string,
): Row[] {
  const offers = new Map(rewards?.map((r) => [r.id, r]));
  const keyword = term.trim().toLocaleLowerCase();
  return entries
    .map((entry) => ({ entry, offer: offers.get(entry.id) }))
    .filter((row) => {
      if (state !== "all" && availability(row) !== state) return false;
      if (!keyword) return true;
      const { name, id, content } = row.entry;
      const match = (value?: string) =>
        value?.toLocaleLowerCase().includes(keyword);
      return (
        match(name) ||
        match(id) ||
        content.items.some((i) => match(i.name) || match(i.type_id)) ||
        content.fittings.some((f) => match(f.name) || match(f.fitting_id))
      );
    });
}
export function mayRetry(
  state: SyncTarget["state"],
  available: boolean,
  pending: boolean,
) {
  return (
    available &&
    !pending &&
    (state === "idle" || state === "failed" || state === "deferred")
  );
}
export function taskPath(t: Pick<SyncTarget, "state" | "character_id">) {
  return (
    "/sync?" + new URLSearchParams({ state: t.state, search: t.character_id })
  );
}
