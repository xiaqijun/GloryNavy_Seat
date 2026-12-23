import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import type { Appraisal, Line } from "@/modules/market/api";
import type { Case, Config, Loss, Policy } from "./api";
import { LossApproval } from "./loss-approval";
import { LossMarket, LossReport } from "./loss-review-evidence";

const policy = {
  config: { loss_rate_bps: 8000, loss_cap_minor: 18000000000 },
} as Policy;
const record = {
  id: "42",
  kind: "solo",
  state: "submitted",
  award_minor: 0,
  created_at: "2026-12-10T12:00:00Z",
  detail: {
    ship_type_id: "626",
    character_name: "Pilot",
    killmail_id: "123",
    base_minor: 23125000000,
    rule: { loss_rate_bps: 5000 } as Config,
    valuation: { state: "ready", source: "market", amount_minor: 23125000000 },
  },
} as Case;

function render(item: Case) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ToastProvider>
          <LossApproval
            item={item}
            user="reviewer"
            manage
            csrf=""
            policy={policy}
            history={[]}
          />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("approval loss overview", () => {
  it("puts the supplement before the submission in distinct chronological entries", () => {
    const html = render({
      ...record, kind: "srp",
      detail: { ...record.detail, loss_evidence: wreck, description: "Fleet loss", evidence: "Extra note" },
    });
    const [summary, rest] = html.split('class="rv-steps"');
    const [history, evidence] = rest.split('class="rv-tabs"');
    expect(summary).toContain("补损核价");
    expect(summary).not.toContain("case-review-note");
    expect(history).toMatch(/待审核[^]*补充说明[^]*Extra note[^]*<\/li><li>[^]*提交申请[^]*Fleet loss/);
    expect(history).not.toContain("申请说明");
    expect(evidence).not.toContain("case-review-note");
    expect(html.match(/Fleet loss|Extra note/g)).toEqual(["Extra note", "Fleet loss"]);
    expect(html).toContain("击毁报告");
  });

  it("shows the pending estimate using the current rate and per-claim limit", () => {
    const html = render(record);
    expect(html).toContain("80%");
    expect(html).toContain("231,250,000");
    expect(html).toMatch(/rv-amount[^]*180,000,000/);
    expect(html).toContain('class="rv-columns"');
    expect(html).toContain("战报摘要");
    expect(html).toContain("核价明细");
  });

  it("does not recalculate an approved claim with a later rate", () => {
    const html = render({
      ...record,
      state: "completed",
      award_minor: 11562500000,
    });
    expect(html).toContain("50%");
    expect(html).toContain("115,625,000");
    expect(html).not.toContain("180,000,000");
  });

  it("does not present a previously entered base as a ready PVP valuation", () => {
    const html = render({
      ...record,
      detail: { ...record.detail, valuation: undefined },
    });
    expect(html).not.toContain("231,250,000");
    expect(html).toContain("<dd>180,000,000 ISK</dd>");
    expect(html).toMatch(/rv-amount"[^>]*><dt>[^<]+<\/dt><dd>—<\/dd>/);
  });

  it("keeps a corporate claim's written proof without inventing KM or battle tabs", () => {
    const html = render({
      ...record,
      kind: "srp",
      detail: { ...record.detail, valuation: undefined, killmail_id: "", description: "Manual proof" },
    });
    expect(html).toContain("Manual proof");
    expect(html).not.toContain("击毁报告");
    expect(html).not.toContain("welfare-battle-report");
    expect(html).toContain("231,250,000");
  });

  it("opens delivery first for approved claims and keeps the original amount", () => {
    const html = render({ ...record, state: "approved", award_minor: 200000000 });
    expect(html).toContain("合同发放");
    expect(html).toContain("等待合同同步");
    expect(html).toContain("2,000,000");
  });
});

const wreck: Loss = {
  id: "17", ship_type_id: "626", ship_name: "Test hull", attackers: [],
  character_id: "23", corporation_id: "42", solar_system_id: "30000142", solar_system_name: "Jita",
  observed_at: record.created_at, occurred_at: record.created_at,
  items: [
    { type_id: "20", name: "Test module", slot: "27", quantity: 1, dropped: 1, destroyed: 0 },
    { type_id: "20", name: "Test module", slot: "28", quantity: 1, dropped: 0, destroyed: 1 },
    { type_id: "99", name: "Loaded charge", slot: "28/5", quantity: 10, dropped: 0, destroyed: 10 },
    { type_id: "99", name: "Cargo charge", slot: "5", quantity: 30, dropped: 30, destroyed: 0 },
  ],
};

describe("loss report and market tables", () => {
  it("groups by actual mount, keeps nested charges on the mount and excludes cargo from the rack", () => {
    const html = renderToStaticMarkup(<LossReport loss={wreck} />);
    expect(html.match(/aria-pressed=/g)).toHaveLength(2);
    expect(html).toMatch(/aria-label="[^"]*Test module × 1 · Loaded charge × 10"/);
    expect(html).toContain("Cargo charge");
    expect(html).toContain("KM #17");
  });

  it("adds line totals only once and rounds half cents only after grouping", () => {
    const line: Line = { type_id: "20", name: "Test module", quantity: "5", status: "ready",
      input: "", buy: "10.00", sell: "10.01", mid: "10.01", observed_at: null };
    const market = { lines: [
      { ...line, type_id: "626", name: "Test hull" }, line, line,
      { ...line, type_id: "99", status: "missing_orders", name: "Missing", mid: null, buy: null },
    ] } as Appraisal;
    const props = { loss: wreck, market, choose: () => {}, gaps: 1 };
    const html = renderToStaticMarkup(<LossMarket {...props} missing={false} />);
    expect(html).toContain("20.01");
    expect(html).not.toContain("20.02");
    const missing = renderToStaticMarkup(<LossMarket {...props} missing />);
    expect(missing).toContain("缺买单");
    expect(missing).not.toContain("Test module");
  });
});
