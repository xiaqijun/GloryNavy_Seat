import { describe, expect, it } from "vitest";
import { indexDirectoryStats, isDirectoryStats } from "./directory-stats";

const row = { user_id: "a", name: "北辰", online: false, pap: 0 };

describe("member directory attendance", () => {
  it("distinguishes offline and zero from unobserved data", () => {
    const stats = indexDirectoryStats(["a", "b"], { items: [
      row, { ...row, user_id: "b", online: null, pap: null },
    ] });
    expect(stats.online?.get("a")).toBe(false);
    expect(stats.pap?.get("a")).toBe(0);
    expect(stats.online?.has("b")).toBe(false);
    expect(stats.pap?.has("b")).toBe(false);
  });

  it("isolates pages and drops the previous attendance projection on failure", () => {
    const page = indexDirectoryStats(["b"], { items: [row] });
    expect(page.names.size).toBe(0);
    expect(page.pap?.size).toBe(0);
    expect(page.online?.size).toBe(0);
    expect(indexDirectoryStats(["a"])).toEqual({ names: new Map(), online: null, pap: null });
  });

  it("rejects invalid, missing or duplicated values", () => {
    expect(isDirectoryStats({ items: [row] })).toBe(true);
    expect(isDirectoryStats({ items: [row, row] })).toBe(false);
    for (const invalid of [{ online: 0 }, { pap: -1 }, { pap: 2.5 }, { name: null }, { user_id: "" }]) {
      expect(isDirectoryStats({ items: [{ ...row, ...invalid }] })).toBe(false);
    }
  });
});
