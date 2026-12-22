import type { Contract } from "@/modules/eve/contracts-api";

export function canEstimate(c: Contract, now: number) {
  return (
    c.status === "outstanding" &&
    (c.type === "item_exchange" || c.type === "auction") &&
    c.acceptor.id === "0" &&
    !c.date_accepted &&
    Date.parse(c.date_expired) > now
  );
}
