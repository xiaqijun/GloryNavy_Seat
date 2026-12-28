import { afterEach, expect, it, vi } from "vitest";
import { detail, type SettlementView } from "./settlement-api";
import { canRetrySettlement, copyPolicy, handoffKey, type DuplicateCheck } from "./settlement-safety";

const issued = "2026-12-26T02:30:00Z";
const candidate = {
  contract_id: "34567890", issuer_id: "101", recipient_id: "201",
  issued_at: issued, status: "finished", title: "", reward: "105315450", match: "total",
} as const;
const clear: DuplicateCheck = { state: "clear", candidates: [], truncated: false };
const suspected: DuplicateCheck = { ...clear, state: "suspected", candidates: [candidate] };
const batch: SettlementView["batch"] = {
  id: "7", request_key: "request", actor_id: "admin", note: "", state: "pending", version: "1",
  total_count: 2, completed_count: 0, failed_count: 0, created_at: issued, next_run_at: issued,
  settlement_reference: "BATCH-20261226-000007", isk_minor: 10531545066, items: [],
  recipient_ids: ["201"], recipient_names: ["Pilot"], delivery_status: "waiting_contract",
};
const view = { batch, items: [], duplicate_check: clear };
afterEach(() => vi.unstubAllGlobals());

it.each([
  [undefined, "confirm"], [clear, "ready"], [suspected, "confirm"],
  [{ ...clear, state: "incomplete" }, "confirm"], [{ ...clear, state: "source_conflict" }, "blocked"],
  [{ ...suspected, candidates: [{ ...candidate, match: "reference" }] }, "blocked"],
] as [DuplicateCheck | undefined, string][])("guards the handoff using the detail response (%o)", async (duplicate_check, expected) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: { ...view, duplicate_check } })));
  expect(copyPolicy(await detail("7"))).toBe(expected);
});

it.each([
  { ...clear, state: "paid" }, { ...clear, truncated: true }, { ...clear, candidates: [candidate] },
  { ...suspected, candidates: [] }, { ...suspected, candidates: [{ ...candidate, match: "unknown" }] },
  { ...suspected, candidates: [{ ...candidate, contract_id: 991 }] },
  { ...suspected, candidates: [{ ...candidate, reward: "NaN" }] },
])("rejects inconsistent duplicate evidence (%o)", async duplicate_check => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: { ...view, duplicate_check } })));
  await expect(detail("7")).rejects.toThrow();
});

it("retains a previously observed contract until it is explicitly retired", () => {
  const observed = { ...batch, contract_id: 1234 };
  expect(copyPolicy({ ...view, batch: { ...batch, contract_id: "1234" } })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: observed })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: { ...observed, delivery_status: undefined } })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: { ...observed, delivery_status: "contract_cancelled" } })).toBe("ready");
});

it("does not let a clear scan override existing deliveries or contract conflicts", () => {
  for (const delivery_status of ["awaiting_acceptance", "multiple_contracts", "contract_mismatch", "contract_failed"] as const) {
    expect(copyPolicy({ ...view, batch: { ...batch, delivery_status } })).toBe("blocked");
  }
  expect(copyPolicy({ ...view, batch: { ...batch, state: "completed" } })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: { ...batch, state: "failed" } })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: { ...batch, state: "partial" } })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: { ...batch, settlement_reference: undefined } })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: { ...batch, completed_count: 1 } })).toBe("blocked");
  for (const delivery_status of ["contract_deleted", "contract_cancelled", "contract_rejected"] as const) {
    expect(copyPolicy({ ...view, batch: { ...batch, delivery_status } })).toBe("ready");
  }
});

it("requires a single identified recipient even after a clear scan or manual confirmation", () => {
  for (const recipient of [
    { recipient_ids: [] }, { recipient_ids: [0] }, { recipient_ids: ["201", "202"] },
    { recipient_names: [] }, { recipient_names: undefined }, { recipient_names: ["  "] },
    { recipient_names: ["Pilot", "Other"] },
  ]) {
    const invalid = { ...batch, ...recipient };
    expect(copyPolicy({ ...view, batch: invalid })).toBe("blocked");
    expect(copyPolicy({ ...view, batch: invalid, duplicate_check: suspected })).toBe("blocked");
  }
  expect(copyPolicy({ ...view, batch: { ...batch, recipient_ids: [201] } })).toBe("ready");
  expect(copyPolicy({ ...view, batch: { ...batch, delivery_status: "contract_failed", contract_id: 1234 } })).toBe("blocked");
});

it("invalidates confirmation for changed recipients, amounts and evidence, not routine polling", () => {
  const original = { ...view, duplicate_check: suspected };
  const key = handoffKey(original);
  for (const changes of [{ id: "8" }, { recipient_ids: ["202"] }, { isk_minor: 1 }, { settlement_reference: "new" }]) {
    expect(handoffKey({ ...original, batch: { ...batch, ...changes } })).not.toBe(key);
  }
  expect(handoffKey({ ...original, duplicate_check: { ...suspected, candidates: [{ ...candidate, status: "outstanding" }] } })).not.toBe(key);
  expect(handoffKey({ ...original, batch: { ...batch, next_run_at: "2026-12-26T03:30:00Z" } })).toBe(key);
});

it("blocks copying a known unclaimed contract while the upstream cache is incomplete", () => {
  const held: SettlementView["batch"] = {
    ...batch, delivery_status: "awaiting_acceptance", contract_id: "1234", contract_recipient_id: "201",
  };
  expect(copyPolicy({ ...view, batch: held, duplicate_check: { ...clear, state: "incomplete" } })).toBe("blocked");
  expect(copyPolicy({ ...view, batch: held, duplicate_check: undefined })).toBe("blocked");
});

it("allows retry only with complete, distinct and idle batch entries and an unexhausted failure", () => {
  const first = {
    id: "1", batch_id: "7", source: "exchange", source_id: "9", state: "failed", attempts: 2,
    created_at: issued, updated_at: issued,
  } as const;
  const second = { ...first, id: "2", source: "welfare", state: "completed" } as const;
  const details: SettlementView = {
    batch: { ...batch, state: "processing", completed_count: 1, failed_count: 1 },
    items: [first, second],
  };
  expect(canRetrySettlement(details)).toBe(true);
  expect(canRetrySettlement({ ...details, batch: { ...details.batch, state: "partial" } })).toBe(true);
  expect(canRetrySettlement({ ...details, batch: { ...details.batch, state: "completed" } })).toBe(false);
  const ineligible: SettlementView["items"][] = [
    [first], [first, first], [first, { ...first, id: "2" }], [first, { ...second, batch_id: "8" }],
    [{ ...first, attempts: 3 }, second], [{ ...first, attempts: -1 }, second],
    [first, { ...second, state: "processing" }], [{ ...first, state: "pending" }, second],
  ];
  for (const items of ineligible) expect(canRetrySettlement({ ...details, items })).toBe(false);
});
