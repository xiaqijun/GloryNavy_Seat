import { describe, it, expect } from "vitest";
import type { CollateralRequest, Contribution, Pool } from "@/modules/loan/api";
import type { Contract } from "@/modules/eve/contracts-api";
import { parseSecurityAmount } from "@/modules/loan/security-format";
import { initialRepayment } from "@/modules/loan/repayment-model";
import {
  availableGap,
  minorText,
  scheduleIssue,
  matchesHandoff,
  mayCancelFunding,
} from "./loan-rules";

describe("application center loans", () => {
  it("uses available credit and preserves single cents without floating-point conversion", () => {
    expect(availableGap(100000000100, 80000000000)).toBe(20000000100);
    expect(availableGap(100, 0)).toBe(100);
    expect(availableGap(500, 600)).toBe(0);
    expect(availableGap(100, null)).toBeNull();
    expect(availableGap(null, 0)).toBeNull();
    for (const amount of [1, 10, 20000000100, 9007199254740899]) {
      expect(parseSecurityAmount(minorText(amount))).toBe(amount);
    }
    expect(minorText(100000000101, true)).toBe("1,000,000,001.01");
  });
  it("checks the pool's installment cap and the Shanghai business date", () => {
    const pool: Pool = {
      id: "1",
      is_shared: true,
      lender_kind: "personal",
      name: "Test",
      state: "open",
      config: { max_installments: 4 },
      version: 1,
    };
    const now = new Date("2026-12-25T16:00:01Z");
    const issue = (overrides: Partial<typeof initialRepayment>) =>
      scheduleIssue({ ...initialRepayment, ...overrides }, pool, now);
    expect(issue({ mode: "installments", count: "4" })).toBe("");
    expect(issue({ mode: "installments", count: "5" })).not.toBe("");
    expect(issue({ mode: "date", date: "2026-12-26" })).not.toBe("");
    expect(issue({ mode: "date", date: "2026-12-27" })).toBe("");
    expect(issue({ mode: "term", term: "custom", customDays: "366" })).not.toBe(
      "",
    );
  });
  it("limits contribution cancellation to the account and authorized corporation", () => {
    const item = {
      account_id: "a",
      state: "pending",
      lender_kind: "corporation",
      corporation_id: "10",
    } as Contribution;
    const corp = [{ id: "10", name: "A" }];
    expect(mayCancelFunding(item, "a", corp)).toBe(true);
    expect(mayCancelFunding(item, "a", [])).toBe(false);
    expect(mayCancelFunding(item, "b", corp)).toBe(false);
    expect(mayCancelFunding({ ...item, state: "funded" }, "a", corp)).toBe(
      false,
    );
    expect(
      mayCancelFunding({ ...item, lender_kind: "personal" }, "a", []),
    ).toBe(true);
  });
  it("only offers completed personal zero-ISK handoffs after registration", () => {
    const req = {
      source_character_id: "1",
      recipient_character_id: "2",
      created_at: "2026-12-25T09:00:00.654Z",
    } as CollateralRequest;
    const accepted = {
      id: "321",
      type: "item_exchange",
      status: "finished",
      issuer: { id: "1" },
      acceptor: { id: "2" },
      for_corporation: false,
      price: "0",
      reward: "0.0",
      date_completed: "2026-12-25T09:00:00Z",
    } as Contract;
    expect(matchesHandoff(accepted, req)).toBe(true);
    const invalid: Partial<Contract>[] = [
      { status: "outstanding" },
      { issuer: accepted.acceptor },
      { acceptor: accepted.issuer },
      { price: "1" },
      { reward: null },
      { date_completed: "2026-12-25T08:59:59Z" },
      { for_corporation: true },
      { id: "9007199254740992" },
    ];
    for (const changes of invalid)
      expect(matchesHandoff({ ...accepted, ...changes }, req)).toBe(false);
  });
});
