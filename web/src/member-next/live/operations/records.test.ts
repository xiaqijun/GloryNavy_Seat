import { describe, it, expect, vi } from "vitest";
import type { Case, Loss } from "@/modules/welfare/api";
import type { Order, Reward, Shop } from "@/modules/exchange/rewards-api";
import {
  cancelAction,
  contains,
  eligible,
  filterRewards,
  listedShop,
  matchesLoss,
  reviewableCancellation,
  visibleCases,
} from "./records";
const item = {
  id: "1",
  type_id: "626",
  name: "Vexor",
  stock: 5,
  quantity: 1,
  coins_minor: 100,
  enabled: true,
  isk_value: 200,
  version: "1",
  content: {
    items: [{ type_id: "34", quantity: 1, name: "三钛合金" }],
    fittings: [
      {
        fitting_id: "202",
        ship_type_id: "652",
        name: "Alpha Fit",
        quantity: 1,
      },
    ],
  },
} satisfies Reward;
const base = {
  version: "1",
  rewards: [item],
  available_minor: 200,
  isk_per_coin: 2,
  next_cursor: "",
  spent_minor: 0,
  earned_minor: 200,
  reserved_minor: 0,
  admin: false,
} satisfies Shop;
describe("member services", () => {
  it("matches one or more words across the same record", () => {
    expect(contains("  JITA   海军 ", "Jita", "海军型")).toBe(true);
    expect(contains("Jita 900", "Jita", "19")).toBe(false);
  });
  it("restricts direct links and lists to the matching account and corporation", () => {
    const mine = {
      id: "7",
      kind: "solo",
      account_id: "1",
      corporation_id: "2",
    } as Case;
    const rows = [
      mine,
      { ...mine, account_id: "3" },
      { ...mine, corporation_id: "3" },
      { ...mine, kind: "titan" },
    ];
    expect(visibleCases(rows, "1", "2", true)).toEqual([mine]);
    expect(visibleCases(rows, "1", "2", false)).toHaveLength(2);
  });
  it("does not reuse evidence from a different pilot, corporation or killmail", () => {
    const loss = { id: "10", character_id: "9", corporation_id: "3" } as Loss;
    expect(matchesLoss(loss, "3", "9")).toBe(true);
    expect(matchesLoss(loss, "3", "9", "10")).toBe(true);
    expect(matchesLoss(loss, "4", "9", "10")).toBe(false);
    expect(matchesLoss(loss, "3", "8", "10")).toBe(false);
    expect(matchesLoss(loss, "3", "9", "12")).toBe(false);
  });
  it("withholds standalone cancellation review for own recipients and unresolved roles", () => {
    const order = { state: "cancel_requested", recipient_id: "5" } as Order;
    expect(reviewableCancellation(order)).toBe(false);
    expect(reviewableCancellation(order, [{ id: "1" }, { id: "5" }])).toBe(
      false,
    );
    expect(reviewableCancellation(order, [{ id: "4" }])).toBe(true);
    expect(
      reviewableCancellation({ ...order, can_withdraw: true }, [{ id: "4" }]),
    ).toBe(false);
    expect(
      reviewableCancellation({ ...order, state: "pending" }, [{ id: "4" }]),
    ).toBe(false);
  });
  it("only offers active kinds and requires attendance for fleet reimbursement", () => {
    const loss = {
      reimbursement: {
        status: "available",
        available_kinds: ["srp", "alliance", "solo"],
        attendance_event_id: "0",
        state: "",
        kind: "",
      },
    } as Loss;
    expect(eligible(loss)).toEqual(["solo"]);
    loss.reimbursement!.attendance_event_id = "4";
    expect(eligible(loss)).toEqual(["srp", "solo"]);
    loss.reimbursement!.status = "processing";
    expect(eligible(loss)).toEqual([]);
  });
  it("distinguishes immediate withdrawal, cancellation review and delivery", () => {
    const o = { state: "pending", can_request_cancel: true } as Order;
    expect(cancelAction(o, true)).toBe("cancel_requested");
    expect(cancelAction({ ...o, can_withdraw: true }, true)).toBe("withdrawn");
    expect(
      cancelAction({ ...o, state: "cancel_requested" }, true),
    ).toBeUndefined();
    expect(
      cancelAction({ ...o, state: "fulfilled", can_withdraw: true }, true),
    ).toBeUndefined();
    expect(cancelAction(o, false)).toBeUndefined();
    expect(cancelAction({ state: "pending" } as Order, true)).toBeUndefined();
  });
  it("checks a recipient, exchange rate, stock and balance in the available filter", () => {
    for (const q of ["alpha fit", "三钛", "Vexor", "652"])
      expect(filterRewards(base, q, true, true)).toHaveLength(1);
    expect(filterRewards(base, "", true, false)).toEqual([]);
    for (const shop of [
      { ...base, available_minor: 99 },
      { ...base, isk_per_coin: 0 },
      { ...base, rewards: [{ ...item, stock: 0 }] },
    ])
      expect(filterRewards(shop, "", true, true)).toEqual([]);
  });
  it("searches the complete listed catalog, excluding duplicates and unlisted items", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({ ...base, next_cursor: "20" })
      .mockResolvedValueOnce({
        ...base,
        rewards: [
          item,
          { ...item, id: "3", enabled: false },
          { ...item, id: "5", name: "Ishtar" },
        ],
      });
    const result = await listedShop(get);
    expect(get.mock.calls).toEqual([[""], ["20"]]);
    expect(result.rewards.map((r) => r.id)).toEqual(["1", "5"]);
    expect(filterRewards(result, "Ishtar", false, true)).toHaveLength(1);
  });
  it("rejects repeated cursors, a changed rate or a failed catalog page", async () => {
    await expect(
      listedShop(async () => ({ ...base, next_cursor: "4" })),
    ).rejects.toThrow("cursor");
    await expect(
      listedShop(async (after) =>
        after ? { ...base, version: "3" } : { ...base, next_cursor: "1" },
      ),
    ).rejects.toThrow("version");
    await expect(
      listedShop(async (after) => {
        if (after) throw Error("offline");
        return { ...base, next_cursor: "2" };
      }),
    ).rejects.toThrow("offline");
  });
});
