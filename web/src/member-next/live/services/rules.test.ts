import { describe, it, expect } from "vitest";
import type { Skill } from "@/modules/skills/api";
import type { Contract } from "@/modules/eve/contracts-api";
import type { Appraisal } from "@/modules/market/api";
import type { Routes } from "@/modules/courier/api";
import {
  matchSkills,
  skillGroups,
  routeOptions,
  itemText,
  transferable,
  canEstimate,
} from "./rules";
const skills = [
  { id: "1", name: "无人机", group: "A", points: 30, trained: 5, active: 4 },
  { id: "2", name: "机械学", group: "B", points: 40, trained: 4, active: null },
  {
    id: "3",
    name: "无人机操控",
    group: "A",
    points: 15,
    trained: 1,
    active: 1,
  },
] as Skill[];
const english = new Map([["1", "Drones"]]);
const contract = {
  type: "item_exchange",
  status: "outstanding",
  date_expired: "2026-12-16T00:00:00Z",
  acceptor: { id: "0" },
} as Contract;
const result = {
  complete: true,
  lines: [
    {
      name: "物品 A",
      type_id: "10",
      quantity: "9007199254740993",
      status: "ready",
      buy: "0.00",
      mid: "2.00",
      sell: "4.00",
    },
  ],
} as Appraisal;
describe("member services", () => {
  it("groups invested SP without counting free SP", () =>
    expect(skillGroups(skills)).toEqual([
      ["A", 45],
      ["B", 40],
    ]));
  it("distinguishes inactive levels from unobserved levels", () => {
    expect(matchSkills(skills, english, "A", "limited", "dron 1")).toEqual([
      skills[0],
    ]);
    expect(matchSkills(skills, english, "", "unknown", "")).toEqual([
      skills[1],
    ]);
    expect(matchSkills(skills, english, "", "effective", "3")).toEqual([
      skills[2],
    ]);
    expect(matchSkills(skills, english, "B", "", "无人机")).toEqual([]);
  });
  it("only allows active unclaimed exchange and auction contracts", () => {
    const now = Date.parse(contract.date_expired) - 1;
    expect(canEstimate(contract, now)).toBe(true);
    expect(canEstimate({ ...contract, type: "auction" }, now)).toBe(true);
    expect(canEstimate(contract, now + 1)).toBe(false);
    for (const change of [
      { date_accepted: "2026-12-01" },
      { status: "finished" },
      { type: "courier" },
      { acceptor: { id: "5" } },
      { date_expired: "" },
    ])
      expect(canEstimate({ ...contract, ...change } as Contract, now)).toBe(
        false,
      );
  });
  it("passes only names and exact integer quantities to the carrier", () => {
    expect(transferable(result)).toBe(true);
    expect(itemText(result)).toBe("物品 A\t9007199254740993");
  });
  it("blocks partial or inconsistent quotes even when a total exists", () => {
    expect(transferable({ ...result, complete: false })).toBe(false);
    expect(transferable({ ...result, lines: [] })).toBe(false);
    for (const change of [
      { quantity: "0" },
      { status: "unknown_type" },
      { name: "X\nY" },
      { sell: null },
    ])
      expect(
        transferable({ ...result, lines: [{ ...result.lines[0], ...change }] }),
      ).toBe(false);
  });
  it("orders locations by priority, excludes paused routes and uses the original destination", () => {
    const defaults = {
      paused: 0,
      cost_per_m3: 10,
      collateral_percentage: 1,
      transport_type: "JF",
      transport_volume: 100,
      minimum_cost: 10,
      expiration: 3,
      completion: 2,
    };
    const d: Routes = {
      fetched_at: "2026-12-15T00:00:00Z",
      routes: [
        { ...defaults, start: "A", end: "X", id: 8, paused: 1 },
        { ...defaults, start: "B", end: "Jita", id: 9 },
        { ...defaults, start: "A", end: "Y", id: 6 },
      ],
      location_categories: { B: { category_priority: 1, category_name: null } },
    };
    expect(routeOptions(d, "B").origins.map((x) => x.value)).toEqual([
      "B",
      "A",
    ]);
    expect(routeOptions(d, "A").destinations.map((r) => r.id)).toEqual([6]);
    expect(routeOptions(d, "B").options[0]).toMatchObject({
      label: "Jita",
      value: "9",
    });
  });
});
