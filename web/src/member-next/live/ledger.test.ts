import { afterEach, describe, expect, it, vi } from "vitest";
import type { QueueItem } from "@/modules/approval/api";
import type { Owner, Row } from "@/modules/wallet/api";
import { mayOpen } from "./access";
import { personal, readPeriod } from "./funds";
import { groupRecords, summarize, whole, summaryISK } from "./ledger";
import { apiRange, daysBack, localDay, validRange } from "./period";
import { award } from "./queue";

const owner: Owner = {
  kind: "character",
  id: "1",
  divisions: [0],
  journal: true,
  transactions: true,
  name: "Alpha",
};
const date = new Date(2024, 1, 29, 12).toISOString();
const range = { from: "2024-02-28", until: "2024-02-29" };
function row(
  id: string,
  amount: string,
  ref_type = "bounty_prizes",
  other: Partial<Row> = {},
): Row {
  return {
    id,
    amount,
    ref_type,
    division: 0,
    date,
    observed_at: date,
    ...other,
  };
}
afterEach(() => vi.unstubAllGlobals());
describe("member navigation", () => {
  it("requires the matching capability, including on direct links", () => {
    const specialist = {
      administrator: false,
      can_manage: true,
      can_manage_sync: false,
    };
    expect(mayOpen({ permission: "access.manage" }, specialist, false)).toBe(
      true,
    );
    expect(
      mayOpen({ permission: "access.members.read" }, specialist, true),
    ).toBe(false);
    expect(mayOpen({ permission: "eve.sync.manage" }, specialist, true)).toBe(
      false,
    );
    expect(mayOpen({ permission: "approval.self" }, specialist, true)).toBe(
      true,
    );
    expect(
      mayOpen(
        { permission: "approval.self" },
        { ...specialist, administrator: true },
        false,
      ),
    ).toBe(false);
    expect(mayOpen({ administratorOnly: true }, undefined, true)).toBe(false);
    expect(
      mayOpen(
        { administratorOnly: true },
        { ...specialist, administrator: true },
        false,
      ),
    ).toBe(true);
    expect(mayOpen({ layout: "standalone" }, specialist, true)).toBe(false);
    expect(mayOpen({ permission: "unknown" as never }, specialist, true)).toBe(
      false,
    );
  });
  it("keeps exact ISK for the accessible name and shortens only the visible review amount", () => {
    const item = {
      source: "loan",
      unit: "ISK",
      amount_minor: 127548000000,
    } as QueueItem;
    expect(award(item)).toBe("1,275,480,000 ISK");
    expect(award(item, "compact")).toBe("1.28B ISK");
  });
  it("shows the loss quote without a prefix in the workbench review row", () => {
    const item = {
      source: "welfare",
      kind: "srp",
      state: "submitted",
      unit: "ISK",
      amount_minor: 0,
      payload: { detail: { base_minor: 127548000000 } },
    } as QueueItem;
    expect(award(item)).toBe("1,275,480,000 ISK");
    expect(award(item, "compact")).toBe("1.28B ISK");
  });
  it("lists named items and fittings even if the approval queue has only a generic title", () => {
    const item = {
      source: "welfare",
      kind: "reward",
      title: "Reward",
      unit: "",
      amount_minor: 0,
      payload: {
        detail: {
          rewards: {
            items: [{ name: "Item", quantity: 3 }],
            fittings: [{ name: "Fit", quantity: 1 }],
          },
        },
      },
    } as QueueItem;
    expect(award(item)).toBe("Fit × 1 · Item × 3");
    expect(
      award({
        ...item,
        source: "exchange",
        payload: { name: "Pack", quantity: 2 },
      }),
    ).toBe("Pack × 2");
    const mixed = {
      ...item,
      source: "exchange",
      unit: "reward",
      payload: {
        content: { items: [{ name: "Fuel", quantity: 4 }], isk_minor: 12550 },
      },
    } as QueueItem;
    expect(award(mixed)).toBe("Fuel × 4 · 125.5 ISK");
    expect(award(mixed, "compact")).toBe("Fuel × 4 · 125.5 ISK");
    expect(award({ ...mixed, unit: "ISK", amount_minor: 12550 })).toBe(
      "Fuel × 4 · 125.5 ISK",
    );
  });
});
describe("personal wallet", () => {
  it("never mixes personal totals with corporation divisions or balance-only owners", () => {
    expect(
      personal([
        owner,
        { ...owner, kind: "corporation" },
        { ...owner, journal: false },
        { ...owner, divisions: [2] },
      ]),
    ).toEqual([owner]);
  });
  it("uses local calendar days and an exclusive end even for a leap day", () => {
    const bounds = apiRange(range);
    expect(localDay(new Date(bounds.from))).toBe(range.from);
    expect(new Date(bounds.until)).toEqual(new Date(2024, 2, 1));
    expect(daysBack(30, "2024-03-01").from).toBe("2024-02-01");
    expect(validRange(range, range.until)).toBe(true);
    for (const p of [
      { ...range, from: "0001-01-01" },
      { ...range, from: "2024-03-01" },
      { ...range, until: "2024-02-30" },
      { ...range, until: "2024-03-01" },
    ])
      expect(validRange(p, range.until)).toBe(false);
  });
  it("splits withheld tax once, nets market costs and excludes transfers from activity rates", () => {
    const rows = [
      row("1", "90", "bounty_prizes", { tax: "10" }),
      row("2", "50", "player_donation"),
      row("3", "200", "market_transaction"),
      row("4", "-60", "market_transaction"),
      row("5", "-2", "transaction_tax"),
      row("6", "-1", "brokers_fee"),
    ];
    const report = summarize([{ owner, rows, closing: "300" }], range);
    expect(report).toMatchObject({
      income: "350.00",
      expense: "73.00",
      tax: "10.00",
      net: "277.00",
      market: "137.00",
      fees: "3.00",
      earned: "290.00",
      spent: "63.00",
    });
    expect(report.points.map((p) => p.balance)).toEqual([23, 300]);
    expect(report.points.map((p) => p.exact.balance)).toEqual([
      "23.00",
      "300.00",
    ]);
    expect(report.entries).toHaveLength(7);
    expect(report.composition.income.map((p) => p.amount)).toEqual([
      "200.00",
      "100.00",
      "50.00",
    ]);
    expect(report.composition.expense.map((p) => p.amount)).toEqual([
      "60.00",
      "10.00",
      "2.00",
      "1.00",
    ]);
  });
  it("shortens only the requested summary and leaves missing values unknown", () => {
    expect(summaryISK(null, true)).toBe("—");
    expect(summaryISK("968900.12", true)).toBe("968,900");
    expect(summaryISK("10320000.00", true)).toBe("10.32M");
    expect(summaryISK("-6543000000", true)).toBe("-6.54B");
    expect(summaryISK("3250000000000", true)).toBe("3.25T");
    expect(summaryISK("9007199254740993.00", false)).toBe(
      "9,007,199,254,740,993",
    );
  });
  it("de-duplicates only the same owner and variant, preserving exact decimal amounts", () => {
    const a = row("9", "9007199254740993.007", undefined, { entry_key: "a" });
    const b = { ...a, entry_key: "b", amount: "-1e-3" };
    const report = summarize(
      [
        {
          owner,
          rows: [
            a,
            a,
            b,
            row("10", "8", undefined, { date: apiRange(range).until }),
          ],
          closing: "5",
        },
        { owner: { ...owner, id: "2" }, rows: [b] },
      ],
      range,
    );
    expect(report.entries).toHaveLength(3);
    expect(report.net).toBe("9007199254740993.005");
    expect(report.composition.income[0].amount).toBe("9007199254740993.007");
    expect(report.composition.expense[0].amount).toBe("0.002");
    expect(whole(report.net)).toBe("9,007,199,254,740,993");
    expect(report.points[0].exact).toEqual({
      income: "0.000",
      expense: "0.000",
      net: "0.000",
      balance: null,
    });
    expect(report.points[1].exact).toEqual({
      income: "9007199254740993.007",
      expense: "0.002",
      net: "9007199254740993.005",
      balance: null,
    });
    expect(report.balance).toBeNull();
    expect(report.points.every((p) => p.balance === null)).toBe(true);
  });
  it("keeps tax with its gross row when only one space is left on the page", () => {
    const { entries } = summarize(
      [
        {
          owner,
          rows: [row("1", "10"), row("2", "90", undefined, { tax: "10" })],
        },
      ],
      range,
    );
    expect(groupRecords(entries, 2).map((p) => p.map((e) => e.row.id))).toEqual(
      [["1"], ["2", "2"]],
    );
  });
  it("merges counterparty names from every page within each wallet", async () => {
    const data = (id: string, party: string, name: string, next = "") =>
      Response.json({
        data: {
          items: [row(id, "2", undefined, { first_party_id: party })],
          names: { [party]: name },
          next_cursor: next,
        },
      });
    const get = vi
      .fn()
      .mockResolvedValueOnce(data("3", "7", "First", "2"))
      .mockResolvedValueOnce(data("2", "8", "Second"));
    vi.stubGlobal("fetch", get);
    const { entries } = await readPeriod(
      [owner],
      range,
      new AbortController().signal,
    );
    expect(get).toHaveBeenCalledTimes(2);
    expect(entries).toHaveLength(2);
    for (const e of entries)
      expect(e.names).toEqual({ "7": "First", "8": "Second" });
    const separate = summarize(
      [
        { owner, rows: [row("1", "1")], names: { "7": "First" } },
        { owner: { ...owner, id: "2" }, rows: [row("2", "1")], names: {} },
      ],
      range,
    );
    expect(separate.entries.find((e) => e.owner.id === "2")?.names).toEqual({});
  });
  it("rejects an incomplete ledger instead of showing the first page as totals", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          data: { items: [row("1", "2")], names: {}, next_cursor: "13" },
        }),
      )
      .mockResolvedValueOnce(Response.json({ error: {} }, { status: 503 }));
    vi.stubGlobal("fetch", get);
    await expect(
      readPeriod([owner], range, new AbortController().signal),
    ).rejects.toMatchObject({ status: 503 });
    expect(get.mock.calls[1][0]).toContain("before=13");
  });
  it("looks up the last known balance before the cut-off on a quiet period", async () => {
    const data = (items: Row[]) =>
      Response.json({ data: { items, names: {}, next_cursor: "" } });
    const get = vi
      .fn()
      .mockResolvedValueOnce(data([]))
      .mockResolvedValueOnce(
        data([
          row("3", "12", undefined, {
            balance: "43.21",
            date: new Date(2024, 1, 1).toISOString(),
          }),
        ]),
      );
    vi.stubGlobal("fetch", get);
    const report = await readPeriod(
      [owner],
      range,
      new AbortController().signal,
    );
    expect(get.mock.calls[1][0]).not.toContain("from=");
    expect(get.mock.calls[1][0]).toContain("until=");
    expect(report.points.map((p) => p.balance)).toEqual([43.21, 43.21]);
    expect(report.entries).toHaveLength(0);
  });
});
