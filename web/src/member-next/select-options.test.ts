import { describe, expect, it } from "vitest";
import { filterOptions, groupOptions } from "./select-options";

const all = { value: "", label: "全部个人钱包" };
const pilot = {
  value: "9223372036854775806",
  label: "Pilot 101",
  group: "个人钱包",
};
const corp = { value: "corp:10", label: "Glory  Navy", group: "军团钱包" };
const alt = { value: "option:alt", label: "二号角色", group: "个人钱包" };
const items = [all, pilot, corp, alt];

describe("member select options", () => {
  it("keeps all, groups and original values in display order", () => {
    expect(groupOptions(items)).toEqual([
      { label: "", options: [all] },
      { label: "个人钱包", options: [pilot, alt] },
      { label: "军团钱包", options: [corp] },
    ]);
    expect(groupOptions([])).toEqual([]);
  });

  it("searches both names and exact string IDs without changing the selection", () => {
    expect(filterOptions(items, "   ")).toBe(items);
    expect(filterOptions(items, "   GLORY   navy ")).toEqual([corp]);
    expect(filterOptions(items, "全部")).toEqual([all]);
    expect(filterOptions(items, "角色")).toEqual([alt]);
    expect(filterOptions(items, "OPTION:ALT")).toEqual([alt]);
    expect(filterOptions(items, "9223372036854775806")).toEqual([pilot]);
    expect(filterOptions(items, "9223372036854775807")).toEqual([]);
  });
});
