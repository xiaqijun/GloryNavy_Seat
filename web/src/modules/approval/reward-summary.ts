import { getLocale, msg } from "@/lib/i18n";
import type { Order } from "@/modules/exchange/rewards-api";
import type { Case } from "@/modules/welfare/api";
import type { QueueItem } from "./api";

export function queueRewardSummary(item: QueueItem) {
  const order = item.source === "exchange" ? item.payload as Partial<Order> : undefined;
  const welfare = item.source === "welfare" && !["srp", "solo"].includes(item.kind)
    ? (item.payload as Partial<Case>).detail?.rewards
    : undefined;
  const content = order?.content ?? welfare;
  const iskMinor = content?.isk_minor ?? 0;
  const parts: string[] = [];
  const add = (name: string | undefined, id: string | undefined, quantity: number | undefined) => {
    if (!id || id === "0" || !quantity || !Number.isSafeInteger(quantity) || quantity < 1) return;
    parts.push(`${name || `#${id}`} ×${quantity.toLocaleString(getLocale())}`);
  };
  for (const fit of content?.fittings ?? []) add(fit.name, fit.fitting_id, fit.quantity);
  for (const row of content?.items ?? []) add(row.name, row.type_id, row.quantity);
  if (!parts.length && !iskMinor && order) add(order.name, order.type_id, order.quantity);

  const physical = parts.slice(0, 2).join(" · ") +
    (parts.length > 2 ? msg(" · 另有 {0} 项", parts.length - 2) : "");
  return { physical, iskMinor, coinsMinor: welfare?.coins_minor ?? 0 };
}
