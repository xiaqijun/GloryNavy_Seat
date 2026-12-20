import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Case, Config, Policy } from "./api";
import { LossApproval } from "./loss-approval";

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
        <LossApproval
          item={item}
          user="reviewer"
          manage
          csrf=""
          policy={policy}
          history={[]}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("approval loss overview", () => {
  it("shows the pending estimate using the current rate and per-claim limit", () => {
    const html = render(record);
    expect(html).toContain("80%");
    expect(html).toContain("231,250,000");
    expect(html).toMatch(/rv-amount[^]*180,000,000/);
    expect(html).toContain('data-split="true"');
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
    expect(html).toMatch(/rv-amount"><dt>[^<]+<\/dt><dd>—<\/dd>/);
  });

  it("keeps manually entered corporate claims in one column when evidence is absent", () => {
    const html = render({
      ...record,
      kind: "srp",
      detail: { ...record.detail, valuation: undefined },
    });
    expect(html).toContain('data-split="false"');
    expect(html).not.toContain("welfare-battle-report");
    expect(html).toContain("231,250,000");
  });
});
