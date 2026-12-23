import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewContext } from "@/components/review-context";
import { ToastProvider } from "@/components/ui/toast";
import type { Case } from "./api";
import { BenefitReview } from "./benefit-review";
import { BenefitFittings } from "./benefit-evidence";
import { FulfillmentSummary } from "./fulfillment-summary";

const sample = {
  id: "91", account_id: "applicant", kind: "activity_8", state: "submitted",
  created_at: "2026-11-01T00:00:00Z", reference: "WF-20261101-000001",
  detail: {
    character_name: "Pilot", description: "Patrol", image_count: 1,
    rule: { project_name: "Flight" },
    rewards: { fittings: [], coins_minor: 0, items: [{ type_id: "34", name: "Tritanium", quantity: 2 }] },
  },
} as unknown as Case;

function render(item: Case, user = "reviewer") {
  return renderToStaticMarkup(
    <ToastProvider>
      <ReviewContext.Provider value={{ kind: item.kind, number: item.id, state: item.state, status: item.state }}>
        <BenefitReview item={item} user={user} manage history={[]} />
      </ReviewContext.Provider>
    </ToastProvider>,
  );
}

describe("welfare review tabs", () => {
  it("uses the original screenshot URL and the frozen rewards", () => {
    const html = render(sample);
    for (const value of ["rv-columns", "Flight", "Tritanium", "Patrol", "/api/v1/welfare/cases/91/images/1"]) {
      expect(html).toContain(value);
    }
    expect(html).not.toContain("复制合同结算 ID");
  });

  it("keeps the duplicate warning without prompting the reviewer to create another contract", () => {
    const item = { ...sample, state: "approved", detail: { ...sample.detail, payment_status: "multiple_contracts" } };
    const html = render(item);
    expect(html).toContain("核验差异");
    expect(html).toContain("合同重复");
    expect(html).toContain(item.reference);
    expect(html).not.toContain("请核对");
    expect(html).not.toContain("将结算 ID");
    expect(render(item, "applicant")).not.toContain("复制合同结算 ID");
    const personal = renderToStaticMarkup(<FulfillmentSummary item={item} user="applicant" manage={false} />);
    expect(personal).toContain("存在多个同编号合同，请核对");
  });

  it("keeps cancellation evidence visible and prevents a new handoff", () => {
    const html = render({ ...sample, state: "cancel_requested", detail: {
      ...sample.detail, cancellation: { reason: "Changed ship", requested_at: sample.created_at },
    } });
    expect(html).toContain("Changed ship");
    expect(html).not.toContain("复制合同结算 ID");
  });

  it("shows missing capital purchase evidence without inventing an amount", () => {
    const html = render({ ...sample, kind: "titan", detail: {
      ...sample.detail, rewards: undefined, ship_type_id: "11567", contract_id: "76543", base_minor: 100000,
    } });
    expect(html).toContain("76543");
    expect(html).toContain("未保存购舰合同明细");
    expect(html).toContain("旧申请缺少购舰合同核验证据");
  });

  it("uses only observed skill levels, including a missing observation", () => {
    const skill_evidence = {
      state: "missing", total: 2, met: 1, observed_at: null, checks: [
        { skill_id: "1", name: "Test A", required: 1, trained: 2 },
        { skill_id: "2", name: "Test B", required: 1, trained: null },
      ],
    };
    const html = render({ ...sample, kind: "growth_fitting_5", detail: { ...sample.detail, skill_evidence } });
    expect(html).toContain("1 / 2 项满足");
    expect(html).toContain("Test A");
    expect(html).toContain("Test B");
    expect(html).toContain('data-short="true">—');
  });

  it("draws the frozen modules and groups their quantities independently from the number of hulls", () => {
    const fittings = [{
      fitting_id: "9", name: "Test ship", quantity: 3, fit: {
        name: "Test", ship_type_id: "626", skill_mode: "all5",
        items: [0, 1].map(index => ({ slot: "low", index, type_id: "2048", quantity: 1, state: "online" })),
      },
    }];
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}><BenefitFittings fittings={fittings} /></QueryClientProvider>,
    );
    expect(html).toContain("Test ship × 3");
    expect(html).toContain("loss-rack");
    expect(html).toContain("<td>2</td>");
  });
});
