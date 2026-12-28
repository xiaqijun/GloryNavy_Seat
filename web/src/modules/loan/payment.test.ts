import { expect, it } from "vitest";
import type { Contract, Owner } from "@/modules/eve/contracts-api";
import { confirmedPayment, matchPayment, paymentId, paymentInput, paymentKind, paymentLimit, type PaymentDetail } from "./payment";

const borrower = { id: "321", name: "Borrower", account_id: "member", category: "character" };
const officer = { id: "865", name: "Officer", account_id: "operator", category: "character" };
const owner: Owner = { kind: "character", id: "321", name: "Borrower" };
const detail: PaymentDetail = {
  case: {
    id: "5", version: 2, principal_minor: 125001, borrower_account_id: "member",
    borrower_character_id: "321", state: "active", created_at: "2026-01-01T00:00:00Z",
    public_id: "LN-5", pool_id: "6", pool_name: "A", lender_kind: "personal",
    total_due_minor: 127001, interest_minor: 2000, installment_count: 1, interval_days: 30,
  },
  can_repay: true, guarantees: [], collateral: [],
  installments: [{
    id: "66", sequence: 1, due_at: "2026-02-01T00:00:00Z", principal_minor: 125001, interest_minor: 2000,
    paid_principal_minor: 24000, paid_interest_minor: 1000, state: "partial",
  }],
};
const offer: Contract = {
  id: "91", issuer: borrower, acceptor: officer, title: "", price: "0", reward: "5.0001E2",
  status: "finished", type: "item_exchange", for_corporation: false,
  date_completed: "2026-01-09T00:00:00Z",
  availability: "private", assignee: officer, start: officer, end: officer,
  date_issued: "", date_expired: "", date_accepted: "", checked_at: "",
  collateral: null, volume: null, days_to_complete: null, buyout: null,
};
const match = (patch: Partial<Contract>) => matchPayment(detail, "repayment", { ...offer, ...patch }, [officer]);

it("requires an explicit payment grant and an applicable state, and blocks self-disbursement", () => {
  expect(paymentKind(detail, "member")).toBe("repayment");
  expect(paymentKind({ ...detail, can_repay: undefined }, "member")).toBeUndefined();
  expect(paymentKind({ ...detail, case: { ...detail.case, state: "defaulted" } }, "member")).toBe("repayment");
  const approved = { ...detail, case: { ...detail.case, state: "approved" }, can_disburse: true };
  expect(paymentKind(approved, "operator")).toBe("disbursement");
  expect(paymentKind(approved, "member")).toBeUndefined();
  expect(paymentKind({ ...approved, can_disburse: false }, "operator")).toBeUndefined();
});

it("matches exactly the outstanding amount or a partial payment in either legal contract layout", () => {
  expect(paymentLimit(detail, "repayment")).toBe(102001);
  expect(paymentLimit({ ...detail, installments: [] }, "repayment")).toBe(0);
  expect(match({})?.amount).toBe(50001);
  expect(match({ price: "1020.01", reward: "0", issuer: officer, acceptor: borrower })?.amount).toBe(102001);
  const funding = matchPayment(detail, "disbursement", { ...offer, price: "1250.01", reward: "0" }, [officer]);
  expect(funding?.amount).toBe(125001);
  expect(paymentInput("disbursement", 2, owner, funding!)).not.toHaveProperty("expected_minor");
  expect(matchPayment(detail, "disbursement", { ...offer, price: "1250.00", reward: "0" }, [officer])).toBeUndefined();
});

it("excludes ambiguous, stale, reserved, unrelated, reused and fractional contracts", () => {
  for (const patch of [
    { reward: "1020.02" }, { reward: "0.001" }, { reward: "1e19" }, { reward: "0" }, { price: "1" },
    { date_completed: "2025-12-31T23:59:59Z" }, { date_completed: "" }, { status: "outstanding" },
    { title: " Gnv-Loan-Deposit-81" }, { for_corporation: true }, { issuer: officer, acceptor: borrower },
    { acceptor: { ...officer, id: "888" } }, { type: "auction" }, { id: "0" },
  ]) expect(match(patch)).toBeUndefined();
  expect(matchPayment(detail, "repayment", offer, [{ ...officer, account_id: "member" }])).toBeUndefined();
  expect(matchPayment({ ...detail, payments: [{ kind: "repayment", expected_minor: 50001, contract_id: "91" }] },
    "repayment", offer, [officer])).toBeUndefined();
});

it("compares repayments against the game disbursement time, including equality and offsets", () => {
  const choose = (repayment_not_before: string) =>
    matchPayment({ ...detail, repayment_not_before }, "repayment", offer, [officer]);
  expect(choose("2026-01-09T08:00:00+08:00")?.amount).toBe(50001);
  expect(choose("2026-01-09T00:00:01Z")).toBeUndefined();
  expect(choose("2026-01-08T23:59:59Z")?.amount).toBe(50001);
  expect(choose("invalid")).toBeUndefined();
});

it("sends safe numeric IDs and accepts only the corresponding verified receipt", () => {
  const selected = match({})!;
  const payload = paymentInput("repayment", 2, owner, selected);
  expect(payload).toEqual({
    version: 2, kind: "repayment", contract_kind: "character", contract_owner_id: 321,
    contract_id: 91, expected_minor: 50001,
  });
  expect(paymentId("9007199254740993")).toBe(false);
  expect(paymentInput("repayment", 2, { ...owner, id: "0" }, selected)).toBeUndefined();
  const receipt = {
    ...payload, id: "6", case_id: "5", contract_id: "91", state: "verified",
    contract_owner_id: "321", recipient_character_id: "865",
  };
  expect(confirmedPayment(receipt, "5", "repayment", owner, selected)).toBe(true);
  for (const patch of [{ state: "pending" }, { contract_id: "92" }, { expected_minor: 100 }, { recipient_character_id: "222" }])
    expect(confirmedPayment({ ...receipt, ...patch }, "5", "repayment", owner, selected)).toBe(false);
});
