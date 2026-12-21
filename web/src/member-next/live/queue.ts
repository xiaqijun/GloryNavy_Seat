import { useQuery } from "@tanstack/react-query";
import {
  getQueue,
  lossQueueAmount,
  type QueueItem,
} from "@/modules/approval/api";
import type { Case } from "@/modules/welfare/api";
import type { Order } from "@/modules/exchange/rewards-api";
import { getLocale, msg } from "@/lib/i18n";
import { formatCompactISK } from "@/modules/loan/amount-format";
export const formatNumber = (n: number) =>
  n.toLocaleString(getLocale(), { maximumFractionDigits: 2 });
export function useQueue(user: string, view: string, enabled: boolean) {
  const params = new URLSearchParams({ view });
  return useQuery({
    queryKey: ["approval", "queue", user, params.toString()],
    queryFn: ({ signal }) => getQueue(params, signal),
    enabled,
    refetchInterval: 30000,
  });
}
export function award(item: QueueItem, display: "full" | "compact" = "full") {
  const loss = lossQueueAmount(item);
  if (loss?.label === "pending")
    return item.kind === "solo" ? msg("待核价") : msg("审核时确定");
  if (loss?.label === "incomplete") return msg("报价不完整");
  if (loss?.label === "unavailable") return msg("核价失败");
  const order =
    item.source === "exchange" ? (item.payload as Partial<Order>) : undefined;
  const reward =
    item.source === "welfare"
      ? (item.payload as Partial<Case>).detail?.rewards
      : undefined;
  const pieces = order?.content ?? reward;
  const resources: string[] = [];
  const isk = (minor: number) => display === "compact"
    ? formatCompactISK(minor, getLocale())
    : formatNumber(minor / 100) + " ISK";
  if (Array.isArray(pieces?.fittings))
    for (const f of pieces.fittings)
      resources.push(
        (f.name || "#" + f.fitting_id) + " × " + formatNumber(f.quantity),
      );
  if (Array.isArray(pieces?.items))
    for (const i of pieces.items)
      resources.push(
        (i.name || "#" + i.type_id) + " × " + formatNumber(i.quantity),
      );
  if (!resources.length && order?.name)
    resources.push(order.name + " × " + formatNumber(order.quantity ?? 1));
  if (
    item.unit.toLowerCase() === "isk" &&
    (!resources.length || item.amount_minor)
  )
    resources.push(
      (loss?.label === "quote" ? msg("核价金额") + " · " : "") +
        isk(loss?.amount ?? item.amount_minor),
    );
  else if (pieces?.isk_minor)
    resources.push(isk(pieces.isk_minor));
  const coins = item.unit === "coin" ? item.amount_minor : reward?.coins_minor;
  if (coins) resources.push(msg("{0} 果壳币", formatNumber(coins / 100)));
  return resources.join(" · ") || item.title || "—";
}
