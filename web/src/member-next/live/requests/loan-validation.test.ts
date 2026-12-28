import { describe, expect, it, vi } from "vitest";
import { LoanWriteError } from "@/modules/loan/api";
import type {
  AssetCatalog,
  CollateralQuote,
  Guarantee,
  Pool,
} from "@/modules/loan/api";
import {
  canAnswerInvitation,
  validAssetCatalog,
  validQuoteData,
  collateralLines,
  maxCollateralItems,
  poolIssue,
  submitNewLoan,
} from "./loan-validation";
import { scheduleIssue } from "./loan-rules";
import { initialRepayment } from "@/modules/loan/repayment-model";

describe("member request API contracts", () => {
  it("does not allow decisions on a closed parent, a self-invitation or an already processed guarantee", () => {
    const open = {
      id: "2",
      case_id: "1",
      case_state: "submitted",
      state: "invited",
      guarantor_account_id: "a",
      borrower_account_id: "b",
      version: 1,
      amount_minor: 1,
    } satisfies Guarantee;
    expect(canAnswerInvitation(open, "a")).toBe(true);
    expect(canAnswerInvitation({ ...open, case_state: undefined }, "a")).toBe(false);
    expect(canAnswerInvitation({ ...open, borrower_account_id: undefined }, "a")).toBe(false);
    for (const state of ["submitted", "awaiting_acceptance"])
      expect(canAnswerInvitation({ ...open, case_state: state }, "a")).toBe(
        true,
      );
    for (const state of [
      "approved",
      "settled",
      "rejected",
      "cancelled",
      "defaulted",
      "",
    ])
      expect(canAnswerInvitation({ ...open, case_state: state }, "a")).toBe(
        false,
      );
    expect(canAnswerInvitation({ ...open, state: "accepted" }, "a")).toBe(
      false,
    );
    expect(
      canAnswerInvitation({ ...open, borrower_account_id: "a" }, "a"),
    ).toBe(false);
    expect(canAnswerInvitation(open, "other")).toBe(false);
  });
  it("requires a valid pool, rejects self borrowing and matches the Go interval allowlist", () => {
    const pool: Pool = {
      id: "1",
      is_shared: true,
      name: "Test",
      state: "open",
      lender_kind: "personal",
      lender_user_id: "other",
      version: 1,
      config: { min_principal_minor: 50, max_installments: 6 },
    };
    expect(poolIssue(pool, "a")).toBe("");
    expect(poolIssue(pool, "other")).not.toBe("");
    expect(
      poolIssue({ ...pool, config: { max_installments: 6 } }, "a"),
    ).not.toBe("");
    for (const interval of ["1", "3", "7", "14", "30", "2", "15", "31"]) {
      const error = scheduleIssue(
        { ...initialRepayment, mode: "installments", interval },
        pool,
      );
      expect(!error).toBe(["1", "3", "7", "14", "30"].includes(interval));
    }
  });
  it("distinguishes a missing acknowledgement from a definite business rejection", async () => {
    const unknown = vi.fn();
    const ok = { id: "102" };
    await expect(submitNewLoan(async () => ok, unknown)).resolves.toBe(ok);
    await expect(
      submitNewLoan(async () => {
        throw new LoanWriteError("limit", 409, "request", "loan_limit_exceeded");
      }, unknown),
    ).rejects.toThrow("limit");
    expect(unknown).not.toHaveBeenCalled();
    for (const write of [
      async () => ({ id: "0" }),
      async () => {
        throw new TypeError("Offline");
      },
      async () => {
        throw new Error("贷款服务暂不可用");
      },
    ]) {
      await expect(submitNewLoan(write, unknown)).rejects.toThrow();
    }
    expect(unknown).toHaveBeenCalledTimes(3);
  });
  it("counts all items in fitted assets, rejects broken catalogues and checks the quote before use", () => {
    const item = {
      item_id: "9007199254740996",
      name: "Ship",
      type_id: "2",
      quantity: "1",
      included: true,
    };
    const ship = { ...item, available: "1", location_id: "3", items: [item] };
    const catalog = {
      character_id: "4",
      observed_at: "2026-12-25T08:22:33Z",
      items: [ship],
    } satisfies AssetCatalog;
    expect(validAssetCatalog(catalog, "4")).toBe(true);
    expect(validAssetCatalog(catalog, "7")).toBe(false);
    expect(validAssetCatalog({ ...catalog, items: [ship, ship] }, "4")).toBe(
      false,
    );
    expect(
      validAssetCatalog({ ...catalog, items: [{ ...ship, items: [] }] }, "4"),
    ).toBe(false);
    const large = { ...ship, items: Array(500).fill(item) };
    expect(collateralLines([large])).toBe(maxCollateralItems);
    expect(collateralLines([large, ship])).toBeGreaterThan(maxCollateralItems);
    const quote: CollateralQuote = {
      security: {
        credit_ready: true,
        legacy_pending: false,
        unallocated_minor: 80,
        available_credit_minor: 0,
        effective_minor: 0,
        pending_minor: 0,
        required_minor: 80,
      },
      valuation_minor: 100,
      covered_minor: 80,
      required_minor: 80,
      target_minor: 80,
      shortfall_minor: 0,
      can_submit: true,
    };
    expect(validQuoteData(quote)).toBe(true);
    expect(validQuoteData({ ...quote, covered_minor: NaN })).toBe(false);
    expect(
      validQuoteData({
        ...quote,
        security: null,
      } as unknown as CollateralQuote),
    ).toBe(false);
  });
});
