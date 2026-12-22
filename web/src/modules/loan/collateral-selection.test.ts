import { describe, expect, it } from "vitest";
import type { AssetChoice, CollateralQuote } from "./api";
import {
  collateralSelection,
  quoteCoversSelection,
} from "./collateral-selection";

const ore: AssetChoice = {
  item_id: "501",
  name: "Ore",
  type_id: "34",
  location_id: "A",
  quantity: "20",
  available: "10",
  items: [],
};
const quote: CollateralQuote = {
  security: {
    credit_ready: true,
    legacy_pending: false,
    required_minor: 2000,
    effective_minor: 0,
    available_credit_minor: 0,
    pending_minor: 0,
    unallocated_minor: 2000,
  },
  valuation_minor: 2500,
  covered_minor: 2000,
  target_minor: 2000,
  required_minor: 2000,
  shortfall_minor: 0,
  can_submit: true,
};

describe("collateral selection", () => {
  it("only uses an automatic amount before manual editing or after reset", () => {
    const select = (draft: string | null) =>
      collateralSelection([ore], { "501": "1" }, draft, 2000);
    expect(select(null)).toMatchObject({ allocation: 0, valid: true });
    expect(select("0.01")).toMatchObject({ allocation: 1, valid: true });
    expect(select("20.00")).toMatchObject({ allocation: 2000, valid: true });
    for (const draft of ["", "0", "-1", "20.01", "1.001", "1e0"]) {
      expect(select(draft)).toMatchObject({
        invalidAmount: true,
        valid: false,
      });
    }
  });

  it("rejects non-integer quantities, unavailable items and different locations", () => {
    for (const amount of ["", "0", "-1", "11", "1.0", "1e1"]) {
      expect(
        collateralSelection([ore], { "501": amount }, null, 2000).valid,
      ).toBe(false);
    }
    const both = { "501": "1", "502": "1" };
    const mineral = { ...ore, item_id: "502", location_id: "B" };
    expect(collateralSelection([ore], both, null, 2000).changed).toBe(true);
    expect(collateralSelection([ore, mineral], both, null, 2000).valid).toBe(
      false,
    );
    expect(
      collateralSelection(
        [ore, { ...mineral, location_id: "A" }],
        both,
        null,
        2000,
      ).valid,
    ).toBe(true);
  });

  it("requires the full quantity for a fitted or loaded asset", () => {
    const mod = { type_id: "1", quantity: "1", name: "Module", included: true };
    const assembled = { ...ore, quantity: "2", items: [mod, mod] };
    expect(
      collateralSelection([assembled], { "501": "1" }, null, 2000).valid,
    ).toBe(false);
    expect(
      collateralSelection([assembled], { "501": "2" }, null, 2000).valid,
    ).toBe(true);
  });

  it("only accepts the current target with sufficient discounted value and server approval", () => {
    expect(quoteCoversSelection(quote, 0)).toBe(true);
    expect(quoteCoversSelection(quote, 2000)).toBe(true);
    expect(quoteCoversSelection(quote, 1000)).toBe(false);
    for (const changes of [
      { can_submit: false },
      { shortfall_minor: 1 },
      { covered_minor: 1999 },
      { security: { ...quote.security, credit_ready: false } },
      { security: { ...quote.security, legacy_pending: true } },
    ]) {
      expect(quoteCoversSelection({ ...quote, ...changes }, 0)).toBe(false);
    }
  });
});
