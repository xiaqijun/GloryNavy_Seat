import type { Fit } from "@/modules/fittings/model";

// DNA is a frozen snapshot: later library edits must not change a saved notice.
export function fittingDNA(fit: Fit): string {
  if (!/^[1-9]\d*$/.test(fit.ship_type_id)) return "";
  const items = new Map<string, number>();
  const add = (id: string, amount: number) => {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(amount) || amount < 1) return false;
    const total = (items.get(id) ?? 0) + amount;
    if (!Number.isSafeInteger(total) || total > 1000000000) return false;
    items.set(id, total);
    return true;
  };
  for (const item of fit.items) {
    if (!add(item.type_id, item.quantity)) return "";
    if (item.charge_id && !add(item.charge_id, item.quantity)) return "";
  }
  const dna = `${fit.ship_type_id}${[...items].map(([id, count]) => `:${id};${count}`).join("")}::`;
  return dna.length <= 6000 ? dna : "";
}
