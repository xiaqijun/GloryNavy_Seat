import { describe, it, expect } from "vitest";
import type { Case as Welfare } from "@/modules/welfare/api";
import type { Order } from "@/modules/exchange/rewards-api";
import {
  loanState,
  pages,
  project,
  recentOrderBenefits,
  recentOrderPhase,
  validLoans,
  validBenefits,
  type Loan,
  type Invitation,
} from "./data";
import { mine, tasks, ticketPhase } from "./model";

const now = "2026-12-25T01:00:00Z";
const base = { id: "152", created_at: now, updated_at: now, version: "2" };
const user = "owner";
const benefit = {
  ...base,
  kind: "solo",
  account_id: user,
  corporation_id: "10",
  state: "approved",
  award_minor: 20000,
  detail: {
    character_name: "A",
    ship_type_id: "621",
    description: "",
    evidence: "",
    payment_status: "awaiting_acceptance",
  },
} as Welfare;
const order = {
  ...base,
  type_id: "621",
  coins_minor: 2000,
  isk_per_coin: 100,
  isk_value: 2000,
  note: "",
  recipient_id: "1",
  recipient_name: "B",
  state: "pending",
  quantity: 2,
  name: "Hulls",
  delivery: { status: "awaiting_acceptance", checked_at: now, contracts: [] },
} satisfies Order;
const loan = {
  ...base,
  version: 2,
  state: "submitted",
  borrower_account_id: user,
  borrower_character_id: "22",
  principal_minor: 30000,
  public_id: "LN",
  security_gap_minor: 1200,
  security_pending: false,
  collateral_pending: false,
} as Loan;
const invitation = {
  ...base,
  version: 1,
  case_id: "23",
  case_state: "submitted",
  state: "invited",
  guarantor_account_id: user,
  amount_minor: 2500,
} as Invitation;
const loans = {
  cases: [loan],
  guarantees: [invitation],
  contributions: [],
  available_credit_minor: null,
  lender_corporations: [],
  next_before: "",
};
const snapshot = {
  items: [benefit],
  batches: [],
  history: [],
  next_cursor: "",
};
it.each([
  ["contract_deleted", "合同已删除"],
  ["contract_cancelled", "合同已取消"],
  ["contract_rejected", "合同已拒绝"],
  [undefined, "核验异常"],
] as const)("explains a confirmed inactive single welfare contract (%s) without creating a collection task", (status, label) => {
  const item = {
    ...benefit, detail: {
      ...benefit.detail, payment_status: "contract_unavailable", payment_contract_status: status,
    },
  };
  const [ticket] = project([{ ...snapshot, items: [item] }], [], []);
  expect(ticketPhase(ticket)).toEqual([label, "rose"]);
  expect(tasks([ticket])).toEqual([]);
  expect(ticketPhase({ ...ticket, state: "closed" })[0]).toBe("已完成");
  expect(ticketPhase({ ...ticket, batch: "BATCH" })[0]).toBe("核验异常");
});

it("treats unavailable delivery evidence as an exception in both personal sources", () => {
  const status = "evidence_unavailable";
  const rows = project(
    [{ ...snapshot, items: [{ ...benefit, detail: { ...benefit.detail, payment_status: status } }] }],
    [{ ...order, delivery: { ...order.delivery, status } }],
    [],
  );
  expect(rows.map((r) => r.state)).toEqual(["blocked", "blocked"]);
  expect(tasks(rows)).toHaveLength(0);
});

it("uses the same delivery status for recent orders, individual requests and merged orders", () => {
  const awaiting = { ...order, delivery: { ...order.delivery, status: "waiting_contract" } };
  const batches = [
    { source: "welfare" as const, id: order.id, reference: "OTHER", status: "awaiting_acceptance" },
    { source: "exchange" as const, id: order.id, reference: "BATCH", status: "waiting_contract", contract_check: "sync_error" as const },
  ];
  const summary = [{ ...snapshot, batches }];
  expect(recentOrderPhase(order)).toEqual(["待领取", "mint"]);
  expect(recentOrderPhase(awaiting)).toEqual(["待发放", "iris"]);
  expect(recentOrderPhase({ ...order, delivery: { ...order.delivery, status: "evidence_unavailable" } }))
    .toEqual(["核验异常", "rose"]);
  expect(recentOrderPhase(awaiting, summary)).toEqual(["合同同步异常", "rose"]);
  expect(recentOrderPhase({ ...order, state: "cancel_requested" }, summary)[0]).toBe("取消待审");
  expect(recentOrderPhase({ ...order, state: "cancelled" }, summary)[0]).toBe("已取消");
  expect(recentOrderPhase({ ...order, state: "fulfilled" }, summary)[0]).toBe("已完成");
});

it("only looks up a reviewer’s own pending orders when the requests panel is absent", () => {
  const pending = { ...order, can_withdraw: false, delivery: { ...order.delivery, status: "waiting_contract" } };
  const options = recentOrderBenefits(user, "own", [pending]);
  expect(options.enabled).toBe(true);
  expect(options.queryKey).toEqual(["requests", user, "recent", "welfare"]);
  expect(recentOrderBenefits("other", "own", [pending]).queryKey).not.toEqual(options.queryKey);
  expect(recentOrderBenefits(user, "off", [pending]).enabled).toBe(false);
  expect(recentOrderBenefits(user, "shared", [pending]).enabled).toBe(false);
  expect(recentOrderBenefits(user, "own", [
    order,
    { ...pending, state: "cancelled" },
    { ...pending, state: "fulfilled" },
    { ...pending, state: "cancel_requested" },
    { ...pending, can_withdraw: true },
  ]).enabled).toBe(false);
});

it.each([
  ["sync_pending", "等待合同同步"],
  ["not_found", "尚未找到合同"],
  ["reauthorize", "授权已失效"],
  ["sync_error", "合同同步异常"],
] as const)("shows the %s check for both merged sources without adding a claim", (contract_check, label) => {
  const batches = (["welfare", "exchange"] as const).map((source) => ({
    source, id: order.id, reference: "BATCH", status: "waiting_contract", contract_check,
  }));
  const page = { ...snapshot, batches };
  expect(validBenefits(user)(page)).toBe(true);
  const rows = project([page], [order], []);
  expect(rows.map((row) => ticketPhase(row)[0])).toEqual([label, label]);
  expect(tasks(rows)).toHaveLength(0);
  expect(ticketPhase({ ...rows[0], state: "closed" })[0]).toBe("已完成");
  expect(validBenefits(user)({ ...page, batches: [{ ...batches[0], contract_check: "paid" }] })).toBe(false);
});

it.each([
  ["contract_failed", "交付待核对"],
  ["contract_cancelled", "合同已取消"],
  ["contract_deleted", "合同已删除"],
  ["contract_rejected", "合同已拒绝"],
  ["contract_mismatch", "合同内容不匹配"],
  ["multiple_contracts", "合同重复"],
  ["", "交付待核对"],
  ["unrecognized", "交付待核对"],
] as const)("keeps merged %s consistent in both member sources and recent orders", (status, label) => {
  const batches = (["welfare", "exchange"] as const).map((source) => ({
    source, id: order.id, reference: "BATCH", status, contract_recipient_id: "203",
  }));
  const page = { ...snapshot, batches };
  expect(validBenefits(user)(page)).toBe(true);
  const rows = project([page], [order], []);
  expect(rows.map((r) => ticketPhase(r)[0])).toEqual([label, label]);
  expect(rows.map((r) => r.contractRecipientId)).toEqual(["203", "203"]);
  expect(recentOrderPhase(order, [page])).toEqual([label, "rose"]);
  expect(tasks(rows)).toHaveLength(0);
  const ended = project(
    [{ ...page, items: [{ ...benefit, state: "reversed" }] }],
    [{ ...order, state: "fulfilled" }],
    [],
  );
  expect(ended.map((r) => ticketPhase(r)[0])).toEqual(["已冲正", "已完成"]);
  expect(tasks(ended)).toHaveLength(0);
});

it("rejects malformed contract recipient IDs while allowing legacy summaries", () => {
  const batch = { source: "welfare", id: benefit.id, reference: "BATCH", status: "awaiting_acceptance" };
  expect(validBenefits(user)({ ...snapshot, batches: [batch] })).toBe(true);
  for (const contract_recipient_id of ["0", "-1", "", "name", 203, null]) {
    expect(validBenefits(user)({ ...snapshot, batches: [{ ...batch, contract_recipient_id }] })).toBe(false);
  }
});

it("keeps a new merged payout separate from a legacy batch with unresolved progress", () => {
  const batch = { source: "exchange" as const, id: order.id, reference: "BATCH", status: "waiting_contract" };
  expect(recentOrderPhase(order, [{ ...snapshot, batches: [batch] }])).toEqual(["待发放", "iris"]);
  expect(recentOrderPhase(order, [{ ...snapshot, batches: [{ ...batch, status: "" }] }]))
    .toEqual(["交付待核对", "rose"]);
});

it.each([
  ["approved", "pledge"],
  ["active", "active"],
  ["settled", "settled"],
  ["cancelled", "withdrawn"],
  ["rejected", "rejected"],
] as const)("only prompts for an existing collateral handoff in eligible loan states (%s)", (state, expected) => {
  const cases = [{ ...loan, state, collateral_pending: true }];
  const [row] = project([], [], [{ ...loans, cases }]);
  expect(row.state).toBe(expected);
  expect(tasks([row])).toHaveLength(state === "approved" ? 1 : 0);
});

describe("personal request projection", () => {
  it("displays ordered packs separately from their total item count", () => {
    const rows = project(
      [],
      [
        { ...order, quantity: 20, units: 2 },
        { ...order, id: "153" },
      ],
      [],
    );
    expect(rows.map((r) => r.item)).toEqual(["Hulls × 2", "Hulls × 1"]);
  });
  it("only restores a pending invitation after the loan is reopened", () => {
    const read = (case_state: string, state = "invited") => {
      const guarantees = [
        { ...invitation, case_state, state, guarantor_character_id: "0" },
      ];
      return project([], [], [{ ...loans, cases: [], guarantees }]);
    };
    for (const state of ["rejected", "cancelled", "settled"]) {
      expect(tasks(read(state))).toHaveLength(0);
      expect(read(state, "accepted")[0].state).toBe(state);
    }
    expect(read("submitted")[0].pilot).toBe("—");
    expect(tasks(read("submitted"))).toHaveLength(1);
    expect(tasks(read("awaiting_acceptance"))).toHaveLength(1);
    expect(tasks(read("active"))).toHaveLength(0);
    expect(read("cancelled", "released")[0].state).toBe("released");
    expect(
      validLoans(user)({
        ...loans,
        guarantees: [{ ...invitation, case_state: 123 }],
      }),
    ).toBe(false);
  });
  it.each([
    "contract_mismatch",
    "contract_cancelled",
    "contract_rejected",
    "contract_failed",
    "contract_deleted",
  ])("presents %s in both sources without inventing a claim", (status) => {
    const batches = (["welfare", "exchange"] as const).map((source) => ({
      source,
      id: order.id,
      reference: "BATCH",
      status,
    }));
    const history = ["finished", "awaiting_acceptance", status].map(
      (payment_status) => ({
        case_id: benefit.id,
        action: "delivery_check",
        created_at: now,
        note: "",
        mine: false,
        payment_status,
      }),
    );
    const page = { ...snapshot, history, batches };
    expect(validBenefits(user)(page)).toBe(true);
    const rows = project([page], [order], []);
    expect(rows.map((r) => r.state)).toEqual(["blocked", "blocked"]);
    expect(rows[0].logs.map((l) => l.title)).toEqual([
      "已完成",
      "待领取",
      "核验异常",
    ]);
    expect(tasks(rows)).toHaveLength(0);
  });
  it("keeps source IDs distinct and merges only the collection task", () => {
    const batches = (["welfare", "exchange"] as const).map((source) => ({
      source,
      id: order.id,
      reference: "BATCH",
      status: "awaiting_acceptance",
    }));
    const rows = project([{ ...snapshot, batches }], [order], [loans]);
    expect(rows.map((r) => r.key)).toEqual([
      "welfare-152",
      "exchange-152",
      "loan-152",
      "guarantee-152",
    ]);
    expect(rows.filter(mine)).toHaveLength(3);
    expect(tasks(rows).map((r) => r.state)).toEqual([
      "claim",
      "secure",
      "invite",
    ]);
    expect(tasks(rows.filter((r) => r.pilot === "B"))[0].batch).toBe("BATCH");
    expect(rows[0].amount).toBe(200);
    expect(rows[2].amount).toBe(300);
  });
  it("does not prompt for completed, reversed or rejected claims", () => {
    const items = [
      "completed",
      "reversed",
      "rejected",
      "cancelled",
      "cancel_requested",
    ].map((state, i) => ({ ...benefit, state, id: String(i + 1) }));
    const rows = project(
      [{ ...snapshot, items }],
      [{ ...order, state: "fulfilled" }],
      [],
    );
    expect(tasks(rows)).toHaveLength(0);
    expect(rows.map((r) => r.state)).toEqual([
      "closed",
      "reversed",
      "rejected",
      "cancelled",
      "cancel",
      "closed",
    ]);
  });
  it("preserves ordered evidence and legacy cases without a rule snapshot", () => {
    const history = ["resubmit", "apply"].map((action) => ({
      case_id: benefit.id,
      mine: true,
      action,
      created_at: now,
      note: action,
    }));
    const [row] = project(
      [
        {
          ...snapshot,
          items: [{ ...benefit, kind: "titan", award_minor: 0 }],
          history,
        },
      ],
      [],
      [],
    );
    expect(row.amount).toBe(0);
    expect(row.logs.map((h) => h.note)).toEqual(["resubmit", "apply"]);
  });
  it("does not infer available credit when an evaluation is missing", () => {
    expect(loanState({ ...loan, security_gap_minor: null })).toBe("unknown");
    expect(loanState({ ...loan, collateral_pending: true })).toBe("pledge");
    expect(
      loanState({ ...loan, security_gap_minor: 0, security_pending: true }),
    ).toBe("securing");
    expect(loanState({ ...loan, security_gap_minor: 0 })).toBe("review");
    expect(loanState({ ...loan, state: "approved" })).toBe("funding");
  });
  it("rejects records outside the authenticated member and malformed responses", () => {
    expect(validLoans(user)(loans)).toBe(true);
    expect(validLoans("other")(loans)).toBe(false);
    expect(
      validLoans(user)({
        ...loans,
        guarantees: [{ ...invitation, guarantor_account_id: "other" }],
      }),
    ).toBe(false);
    expect(validBenefits(user)(snapshot)).toBe(true);
    expect(validBenefits("other")(snapshot)).toBe(false);
    expect(validBenefits(user)({ ...snapshot, history: [{}] })).toBe(false);
  });
  it("exhausts cursors, fails closed on cycles and stops on abort", async () => {
    const signal = new AbortController().signal;
    expect(
      await pages(
        async (v) => (v ? "" : "150"),
        (v) => v,
        signal,
      ),
    ).toEqual(["150", ""]);
    await expect(
      pages(
        async () => "100",
        (v) => v,
        signal,
      ),
    ).rejects.toThrow();
    await expect(
      pages(
        async () => "",
        (v) => v,
        AbortSignal.abort(),
      ),
    ).rejects.toThrow();
  });
});
