import { afterEach, expect, it, vi } from "vitest";
import { create, detail, list, lookup } from "./settlement-api";

afterEach(() => vi.unstubAllGlobals());
const batch = { id: "14", request_key: "request", actor_id: "actor", note: "", state: "pending", total_count: 1, completed_count: 0, failed_count: 0, created_at: "2026-10-18T00:00:00Z", next_run_at: "2026-10-18T00:00:00Z", version: "1", settlement_reference: "BATCH-20261013-000001", account_id: "account", isk_minor: 19563315493, items: [], recipient_ids: [2117334386], contract_id: 237156587 };

for (const delivery_status of ["awaiting_acceptance", "waiting_contract", "contract_deleted", "contract_cancelled", "contract_rejected", "contract_failed", "contract_mismatch", "multiple_contracts"]) {
  it(`settlement API accepts ${delivery_status} in lists, details and create responses`, async () => {
    const current = { ...batch, delivery_status };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: { items: [current] } }))
      .mockResolvedValueOnce(Response.json({ data: { batch: current, items: [] } }))
      .mockResolvedValueOnce(Response.json({ data: { batch: current, items: [] } }));
    vi.stubGlobal("fetch", fetcher);
    expect((await list()).items[0].delivery_status).toBe(delivery_status);
    expect((await detail("14")).batch.contract_id).toBe(237156587);
    expect((await create("csrf", [{ source: "welfare", id: "89" }])).batch.delivery_status).toBe(delivery_status);
    expect(fetcher.mock.calls[2][1].method).toBe("POST");
  });
}
it("rejects unsupported merged contract check values", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: { batch: { ...batch, delivery_status: "waiting_contract", contract_check: "paid" }, items: [] } })));
  await expect(detail("14")).rejects.toThrow();
});

it("rejects unknown delivery statuses", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: { batch: { ...batch, delivery_status: "paid_without_verification" }, items: [] } })));
  await expect(detail("14")).rejects.toThrow();
});

it("looks up current page and direct-link sources separately from an exact reference", async () => {
  const entry = {
    id: "1", batch_id: "14", source: "exchange", source_id: "1",
    state: "completed", attempts: 1, created_at: batch.created_at, updated_at: batch.created_at,
  };
  const fetcher = vi.fn(async (url: string) => {
    const params = new URL(url, "https://example.invalid").searchParams;
    const items = params.has("reference") ? [batch] :
      params.getAll("source").includes("exchange:1") ? [{ ...batch, entries: [entry] }] : [];
    return Response.json({ data: { resolved: true, items } });
  });
  vi.stubGlobal("fetch", fetcher);
  const sources = Array.from({ length: 100 }, (_, i) => "welfare:" + (i + 1)).concat("exchange:1");
  const data = await lookup(sources, batch.settlement_reference);
  expect(data.bySource.has("welfare:1")).toBe(false);
  expect(data.bySource.get("exchange:1")?.id).toBe("14");
  expect(data.matches).toEqual([batch]);
  expect(fetcher.mock.calls.map(([url]) => new URL(url, "https://example.invalid").searchParams.getAll("source").length)).toEqual([100, 1, 0]);
});

it.each([{ items: [] }, { resolved: false, items: [] }, { resolved: true, items: [batch] }])(
  "never treats an unfiltered or unlinked reply as a clear settlement lookup (%o)", async data => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data })));
    await expect(lookup(["welfare:89"], "")).rejects.toThrow();
  },
);

it("follows only active or completed entries when a released order joins another batch", async () => {
  const held = { id: "1", batch_id: batch.id, source: "welfare", source_id: "89",
    state: "completed", attempts: 1, created_at: batch.created_at, updated_at: batch.created_at };
  const retry = { ...held, id: "2", source: "exchange", state: "failed", attempts: 2 };
  const released = { ...retry, attempts: 3 };
  const partial = { ...batch, state: "partial", total_count: 2, completed_count: 1, failed_count: 1 };
  const previous = { ...partial, entries: [held, released] };
  const next = { ...batch, id: "15", settlement_reference: "BATCH-20261013-000002",
    entries: [{ ...retry, id: "3", batch_id: "15", state: "pending", attempts: 0 }] };
  const reply = (items: unknown[]) => Response.json({ data: { resolved: true, items } });
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(reply([{ ...partial, entries: [held, retry] }]))
    .mockResolvedValueOnce(reply([previous]))
    .mockResolvedValueOnce(reply([next, previous])));
  const keys = ["welfare:89", "exchange:89"];
  expect((await lookup(keys, "")).bySource.get("exchange:89")?.id).toBe("14");
  expect((await lookup(keys, "")).bySource.has("exchange:89")).toBe(false);
  const active = (await lookup(keys, "")).bySource;
  expect(active.get("welfare:89")?.id).toBe("14");
  expect(active.get("exchange:89")?.id).toBe("15");
});

it("blocks standalone handoff when a matched batch has missing, duplicate or foreign entries", async () => {
  const entry = { id: "1", batch_id: batch.id, source: "welfare", source_id: "89",
    state: "pending", attempts: 0, created_at: batch.created_at, updated_at: batch.created_at };
  for (const entries of [[entry], [entry, entry], [entry, { ...entry, id: "2", source_id: "90", batch_id: "15" }]]) {
    const items = [{ ...batch, total_count: 2, entries }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: { resolved: true, items } })));
    await expect(lookup(["welfare:89", "welfare:90"], "")).rejects.toThrow();
  }
});
