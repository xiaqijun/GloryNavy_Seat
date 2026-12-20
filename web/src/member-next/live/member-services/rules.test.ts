import { it, expect } from "vitest";
import guide from "@/modules/system/help-content.json";
import { translate } from "@/lib/i18n";
import type { Offer } from "@/modules/lp/api";
import type { Case } from "@/modules/loan/api";
import { paneSize } from "../corporation/data";
import { ownLoans, loanView, lpRows, matchGuide } from "./rules";

it("keeps the two loan URLs and explicit view bookmarks distinct", () => {
  expect(loanView("/loans", null)).toBe("dashboard");
  expect(loanView("/loans/operations", null)).toBe("business");
  expect(loanView("/loans", "evaluations")).toBe("evaluations");
  expect(loanView("/loans/operations", "other")).toBe("business");
});
it("limits the dashboard to the borrower even for operators, preserving the source", () => {
  const rows = [
    ["a", "2026-11-01"],
    ["b", "2026-12-02"],
    ["a", "2026-12-01"],
  ].map(
    ([borrower_account_id, created_at]) =>
      ({ borrower_account_id, created_at }) as Case,
  );
  expect(ownLoans(rows, "a")).toEqual([rows[2], rows[0]]);
  expect(ownLoans(rows, "c")).toEqual([]);
});
it("keeps feedback width within reach on compact desktops and large screens", () => {
  expect(paneSize(900, "feedback", 1000).width).toBe(405);
  expect(paneSize(1636, "feedback").width).toBe(556);
  expect(paneSize(3300, "feedback").width).toBe(720);
  expect(paneSize(1636, "feedback", 420).width).toBe(420);
  expect(paneSize(1636, "fittings").width).toBe(360);
  expect(paneSize(1400, "feedback", -5).width).toBe(256);
});
it("matches full width characters and searches the localized guide and body", () => {
  expect(
    matchGuide(guide.articles, "ＱＱ 入群", (s) => s)[0]?.excerpt,
  ).toContain("绑定码");
  expect(
    matchGuide(guide.articles, "GROUP Binding", (s) => translate("en", s))[0]
      ?.article.id,
  ).toBe("account");
  expect(matchGuide(guide.articles, "QQ xyz-no-such-topic", (s) => s)).toEqual(
    [],
  );
});
const offers: Offer[] = [
  { type_id: 1, lp_cost: 100, ak_cost: 0 },
  { type_id: 2, lp_cost: 1, ak_cost: 0 },
  { type_id: 3, lp_cost: 0, ak_cost: 100 },
  { type_id: 4, lp_cost: 1, ak_cost: 2 },
].map((o) => ({
  ...o,
  offer_id: o.type_id,
  isk_cost: 100,
  required_items: [],
  quantity: 1,
}));
const prices = {
  1: { sell: 200, buy: 130 },
  3: { sell: 300, buy: 180 },
  4: { sell: 400, buy: 350 },
};
it("separates currencies, sorts missing quotes last and never invents a mixed rate", () => {
  const rows = lpRows(offers, {}, prices, "sell", 0, "", "efficiency", "en");
  expect(rows.map((r) => r.offer.type_id)).toEqual([1, 3, 4, 2]);
  expect(rows.map((r) => r.efficiency)).toEqual([1, 2, null, null]);
  expect(rows[3].profit).toBeNull();
  expect(
    lpRows(offers, {}, prices, "buy", 101, "", "profit", "en").every(
      (r) => r.profit === null,
    ),
  ).toBe(true);
});
it("matches blueprint outputs by ID or name and recalculates after fees", () => {
  const plan = {
    ...offers[0],
    blueprint: { product: { type_id: 3, quantity: 2 }, materials: [] },
  };
  const rows = lpRows(
    [plan],
    { 3: { en: "Hull", zh: "舰船" } },
    prices,
    "buy",
    10,
    "ｈｕｌｌ 3 舰船",
    "profit",
    "en",
  );
  expect(rows[0].profit).toBe(224);
});
