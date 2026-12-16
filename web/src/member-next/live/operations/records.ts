import type { Case, Loss } from "@/modules/welfare/api";
import { activeLossKinds } from "@/modules/welfare/api";
import type { Reward, Shop, Order } from "@/modules/exchange/rewards-api";
import { maxRewardUnits } from "@/modules/exchange/reward-quantity";
import { normalizeSearch } from "@/lib/use-search-draft";

export function contains(query: string, ...fields: (string | undefined)[]) {
  const haystack = fields.join(" ").toLowerCase();
  return normalizeSearch(query)
    .toLowerCase()
    .split(" ")
    .every((part) => haystack.includes(part));
}
export function visibleCases(
  rows: Case[],
  user: string,
  corp: string,
  losses: boolean,
) {
  return rows.filter(
    (r) =>
      r.account_id === user &&
      r.corporation_id === corp &&
      (!losses || activeLossKinds.includes(r.kind)),
  );
}
export function matchesLoss(
  loss: Loss,
  corp: string,
  pilot: string,
  km?: string,
) {
  return (
    loss.corporation_id === corp &&
    loss.character_id === pilot &&
    (km === undefined || loss.id === km)
  );
}
export function eligible(loss: Loss) {
  const r = loss.reimbursement;
  return r?.status === "available"
    ? r.available_kinds.filter(
        (k) =>
          activeLossKinds.includes(k) &&
          (k !== "srp" ||
            (!!r.attendance_event_id && r.attendance_event_id !== "0")),
      )
    : [];
}
export function filterRewards(
  shop: Shop,
  search: string,
  available: boolean,
  hasCharacter: boolean,
) {
  return shop.rewards.filter(
    (r) =>
      (!available || (hasCharacter && maxRewardUnits(r, shop) > 0)) &&
      contains(
        search,
        r.name,
        r.type_id,
        ...(r.content?.items ?? []).flatMap((i) => [i.name, i.type_id]),
        ...(r.content?.fittings ?? []).flatMap((f) => [f.name, f.ship_type_id]),
      ),
  );
}
export function reviewableCancellation(
  order: Order,
  ownPilots?: readonly { id: string }[],
) {
  return (
    order.state === "cancel_requested" &&
    !order.can_withdraw &&
    !!ownPilots &&
    !ownPilots.some((pilot) => pilot.id === order.recipient_id)
  );
}
export function cancelAction(order: Order, personal: boolean) {
  if (!personal || !["pending", "cancel_requested"].includes(order.state))
    return;
  if (order.can_withdraw) return "withdrawn";
  if (order.state === "pending" && order.can_request_cancel)
    return "cancel_requested";
}
export async function listedShop(load: (after: string) => Promise<Shop>) {
  const first = await load("");
  const rewards = new Map<string, Reward>();
  const seen = new Set<string>();
  let page = first;
  for (;;) {
    if (page.version !== first.version)
      throw new Error("Catalog version changed");
    for (const row of page.rewards) if (row.enabled) rewards.set(row.id, row);
    const next = page.next_cursor;
    if (!next) break;
    if (seen.has(next)) throw new Error("Repeated catalog cursor");
    seen.add(next);
    page = await load(next);
  }
  return { ...first, rewards: Array.from(rewards.values()), next_cursor: "" };
}
