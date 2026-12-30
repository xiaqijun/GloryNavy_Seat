import type { Draft, Ticket } from "./model";
import { t } from "./copy";

// Stable, local fixture IDs. Never use translated labels or character names as hull IDs.
export const training = [
  { hull: 621, name: t("新人成长 · 狞獾级", "New pilot · Caracal") },
  { hull: 620, name: t("后勤训练 · 鱼鹰级", "Logistics · Osprey") },
];
export const rewards = [
  {
    id: "redeemer-v1",
    name: t("救世级配装", "Redeemer fit"),
    cost: 120,
    stock: 8,
  },
  { id: "muninn-v1", name: t("缪宁级配装", "Muninn fit"), cost: 60, stock: 12 },
];
export const assets = [
  {
    id: "control",
    name: t("损伤控制 II × 100", "Damage Control II × 100"),
    value: 250_000_000,
  },
  {
    id: "shield",
    name: t("大型护盾扩展装置 II × 50", "Large Shield Extender II × 50"),
    value: 125_000_000,
  },
];
export const officers = ["青岚", "北辰"];
export type Pledge = {
  ref: string;
  ids: string[];
  officer: string;
  amount: number;
  status: "pending" | "linked" | "released";
};
export type RequestData = {
  hull?: number;
  contract?: string;
  killmail?: string;
  event?: string;
  redemption?: { id: string; count: number; charge: number };
  pledges?: Pledge[];
  payer?: string;
};
export const cashLimit = Math.floor(Number.MAX_SAFE_INTEGER / 100);
export function validCash(value: string) {
  return /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= cashLimit;
}
export function holdsClaim(r: Ticket) {
  return !["withdrawn", "cancelled", "rejected"].includes(r.state);
}
export function conflict(
  rows: Ticket[],
  d: RequestData & Pick<Draft, "kind" | "pilot">,
) {
  return rows.find(
    (r) =>
      holdsClaim(r) &&
      ((d.killmail && d.killmail === r.killmail) ||
        (d.contract && d.contract === r.contract) ||
        ((d.kind === "supercarrier" || d.kind === "titan") &&
          r.kind === d.kind) ||
        (d.kind === "growth" &&
          r.kind === "growth" &&
          d.hull !== undefined &&
          r.hull === d.hull) ||
        (d.kind === "activity" &&
          d.event &&
          d.event === r.event &&
          d.pilot === r.pilot)),
  );
}

// The opening balance precedes the sample debit #152. Only the current catalogue version reserves stock.
export function quote(rows: Ticket[], reward: (typeof rewards)[number]) {
  let stock = reward.stock;
  let balance = 1800;
  for (const r of rows) {
    const order = r.redemption;
    if (!order) continue;
    if (!holdsClaim(r)) continue;
    if (order.id === reward.id) stock -= order.count;
    balance -= order.charge;
  }
  return {
    stock,
    balance,
    limit: Math.min(stock, Math.floor(balance / reward.cost)),
  };
}
export function canWithdrawTicket(r: Ticket) {
  if (r.author) return false;
  switch (r.kind) {
    case "exchange":
      return ["payout", "cancel"].includes(r.state) && !r.started;
    case "contribution":
      return r.state === "verify";
    case "loan":
      return ["review", "secure", "securing", "pledge"].includes(r.state);
    default:
      return r.state === "review" || r.state === "info";
  }
}
export function canCancelTicket(r: Ticket) {
  return r.state === "payout" && !canWithdrawTicket(r);
}
export function unreservedAssets(rows: Ticket[], pilot: string) {
  const reserved = new Set(
    rows
      .filter((r) => r.pilot === pilot)
      .flatMap(
        (r) =>
          r.pledges?.flatMap((p) => (p.status !== "released" ? p.ids : [])) ??
          [],
      ),
  );
  return assets.filter((a) => !reserved.has(a.id));
}
export function pledgeRef() {
  const utc = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return (
    "LNC-" + utc + "-" + crypto.randomUUID().replaceAll("-", "").toUpperCase()
  );
}
