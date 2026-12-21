import { describe, expect, it } from "vitest";
import { balanceScale } from "./balance-scale";

describe("workbench balance axis", () => {
  it("keeps small changes distinct on large balances", () => {
    const ticks = [13_500_000_000_000, 13_500_200_000_000, 13_500_400_000_000];
    const { format } = balanceScale(ticks, 4);
    expect(ticks.map(format)).toEqual(["13.5T", "13.5002T", "13.5004T"]);
  });

  it("uses one unit across the entire axis, including negative balances", () => {
    const { format } = balanceScale([-1_000_000_000, 500_000_000], 3);
    expect(format(-1_000_000_000)).toBe("-1B");
    expect(format(500_000_000)).toBe("0.5B");
  });

  it.each([0, -1200, 8_362_540_000])("centers a flat balance of %s with one label", value => {
    const { axis, format } = balanceScale([value], 3);
    expect(axis.min).toBeLessThan(value);
    expect(axis.max).toBeGreaterThan(value);
    expect(format(value)).not.toBe("");
    expect(format(axis.min!)).toBe("");
    expect(format(axis.max!)).toBe("");
  });
});
