import { describe, expect, it } from "vitest";
import { isSummary } from "@/modules/wallet/api";
import { monthlyWallet } from "./wallet-month";

const item = {
  owner_id: "101", balance: "123.00", observed_at: null,
  income: "9999", expense: "9999", earned_income: "200.90", spent_expense: "50.99",
  corporation_tax_paid: "10.5", market_transaction_net: "-100.02",
};
const now = new Date(2026, 11, 3, 12);

describe("workbench monthly wallet", () => {
  it("uses transfer-adjusted income, signed market net and fractional elapsed days", () => {
    expect(monthlyWallet([item], now)).toMatchObject({
      income: "200.90", expense: "50.99", net: "149.91",
      tax: "10.50", market: "-100.02", earnedPerDay: "80", spentPerDay: "20",
    });
    const first = monthlyWallet([{ ...item, earned_income: "9007199254740993.99" }], new Date(2026, 11, 1, 1));
    expect(first.earnedPerDay).toBe("9007199254740993");
  });
  it("leaves unreadable fields unavailable without substituting transfers or zero", () => {
    expect(monthlyWallet([item, undefined], now)).toMatchObject({
      tax: null, market: null, earnedPerDay: null, spentPerDay: null, net: null,
    });
    const old = { ...item, earned_income: undefined, corporation_tax_paid: undefined, market_transaction_net: undefined };
    expect(isSummary({ items: [old] })).toBe(true);
    expect(monthlyWallet([old], now)).toMatchObject({ tax: null, market: null, earnedPerDay: null, net: null });
    for (const key of ["corporation_tax_paid", "market_transaction_net"]) {
      expect(isSummary({ items: [{ ...item, [key]: 99 }] })).toBe(false);
    }
  });
});
