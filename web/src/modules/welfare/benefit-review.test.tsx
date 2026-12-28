import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewContext } from "@/components/review-context";
import { ToastProvider } from "@/components/ui/toast";
import type { Case } from "./api";
import { BenefitReview } from "./benefit-review";
import { caseReviewSteps } from "./case-review-steps";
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

it.each(["completed", "cancelled", "rejected", "submitted"])(
  "preserves contract evidence without prompting payment after transitioning to %s",
  state => {
    const item: Case = { ...sample, state, detail: {
      ...sample.detail,
      payment_status: "waiting_contract",
      delivery: {
        confirmed_at: sample.created_at, confirmed_by: "operator",
        contract: {
          id: "728", issued: sample.created_at, checked_at: sample.created_at,
          owner_kind: "character", owner_id: "20", type: "item_exchange",
          status: "cancelled", title: sample.reference ?? "", completed: "",
          issuer_id: "10", issuer_corporation_id: "1", for_corporation: false,
          assignee_id: "20", acceptor_id: "0", price: "0", reward: "0",
          items_ready: true, content_token: "", items: [],
        },
      },
    } };
    const html = renderToStaticMarkup(<FulfillmentSummary item={item} user="operator" manage />);
    expect(html).toContain("合同 #728");
    expect(html).not.toContain("等待合同同步");
    expect(html).not.toContain("复制");
  },
);

it.each([
  ["contract_deleted", "合同已删除"],
  ["contract_cancelled", "合同已取消"],
  ["contract_rejected", "合同已拒绝"],
  [undefined, "已关联合同暂不可读取"],
] as const)("shows the original contract status (%s) without offering another handoff", (status, label) => {
  const item = {
    ...sample, state: "executing", detail: {
      ...sample.detail, payment_status: "contract_unavailable", payment_contract_status: status,
    },
  };
  const html = render(item);
  expect(html).toContain(label);
  expect(html).not.toContain("复制合同结算 ID");
  expect(html).not.toContain("将结算 ID");
});

it.each(["multiple_contracts", "issuer_unverified", "contract_claimed", "mismatch", "awaiting_acceptance", "waiting_items", "unknown"])(
  "does not offer a new contract when the single payment status is %s", payment_status => {
    const html = render({ ...sample, state: "approved", detail: { ...sample.detail, payment_status } });
    expect(html).not.toContain("复制合同结算 ID");
    expect(html).not.toContain("将结算 ID");
  },
);

describe("welfare review tabs", () => {
  it("keeps currency in the summary and shows each item once when the list is the only tab", () => {
    const html = render({ ...sample, detail: {
      ...sample.detail, image_count: 0, evidence: "Fleet log",
      rewards: { ...sample.detail.rewards!, coins_minor: 2750, isk_minor: 125000 },
    } });
    const summary = html.split('class="rv-steps"')[0];
    expect(summary).not.toContain("Fleet log");
    expect(html).toMatch(/rv-steps[^]*Fleet log[^]*rv-tabs/);
    expect(summary).toContain("27.5");
    expect(summary).toContain("1,250");
    expect(summary).not.toContain("Tritanium");
    expect(html.match(/Tritanium/g)).toHaveLength(1);
    expect(html.match(/27\.5/g)).toHaveLength(1);
  });

  it("keeps the supplement separate from the original submission and the screenshot", () => {
    const html = render({ ...sample, detail: { ...sample.detail, evidence: "Fleet log" } });
    const [summary, rest] = html.split('class="rv-steps"');
    const [history, evidence] = rest.split('class="rv-tabs"');
    expect(summary).not.toContain("case-review-note");
    expect(history).toMatch(/待审核[^]*补充说明[^]*Fleet log[^]*<\/li><li>[^]*提交申请[^]*Patrol/);
    expect(evidence).not.toContain("case-review-note");
    expect(html.match(/Patrol|Fleet log/g)).toEqual(["Fleet log", "Patrol"]);
    expect(html).toContain("/api/v1/welfare/cases/91/images/1");
  });

  it("keeps the original application and each later supplement at their own times", () => {
    const entries = caseReviewSteps({ ...sample, detail: { ...sample.detail, evidence: "Flight log" } }, [
      { action: "apply", note: "", created_at: sample.created_at,
        snapshot: { id: sample.id, detail: { description: "Initial flight" } } },
      { action: "information", note: "Need log", created_at: sample.created_at },
      { action: "resubmit", note: "Earlier note", created_at: "2026-11-02T00:00:00Z",
        snapshot: { id: sample.id, detail: { description: "Earlier note", evidence: "First attachment" } } },
      { action: "information", note: "Need time", created_at: sample.created_at },
      { action: "resubmit", note: "Patrol", created_at: "2026-11-03T05:00:00Z" },
    ]);
    const html = renderToStaticMarkup(<>{entries.map((step, i) => (
      <div key={i}>{step.label}{"detail" in step && step.detail}</div>
    ))}</>);
    expect(html).toMatch(/提交申请[^]*Initial flight[^]*Need log[^]*补充说明[^]*Earlier note[^]*First attachment[^]*Need time[^]*补充说明[^]*Patrol[^]*Flight log/);
    expect(entries[2]).toMatchObject({ label: "补充说明", at: "2026-11-02T00:00:00Z" });
    expect(entries[4]).toMatchObject({ label: "补充说明", at: "2026-11-03T05:00:00Z" });
    expect(html.match(/Earlier note/g)).toHaveLength(1);
    expect(html.match(/Patrol|Flight log/g)).toEqual(["Patrol", "Flight log"]);
    expect(html.match(/提交申请/g)).toHaveLength(1);
  });

  it("does not backfill a missing or unrelated original snapshot with the current text", () => {
    const entries = caseReviewSteps(sample, [
      { action: "apply", note: "", created_at: sample.created_at,
        snapshot: { id: "999", detail: { description: "Other case" } } },
      { action: "resubmit", note: "Patrol", created_at: "2026-11-05T00:00:00Z" },
    ]);
    expect(entries[0]).toMatchObject({ label: "提交申请", detail: null });
    expect(entries[1]).toMatchObject({ label: "补充说明", at: "2026-11-05T00:00:00Z" });
  });

  it("omits empty and duplicate notes, preserving long multiline content", () => {
    const note = "Patrol\n" + "A".repeat(500);
    const html = render({ ...sample, detail: {
      ...sample.detail, description: note, evidence: "  " + note + "  ", image_count: 0,
    } });
    expect(html).toContain(note);
    expect(html.match(/Patrol/g)).toHaveLength(1);
    expect(html).not.toContain("补充说明");
    expect(html).not.toContain(">申请凭证<");
    expect(render({ ...sample, detail: { ...sample.detail, description: "  " } })).not.toContain("case-review-note");
  });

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
