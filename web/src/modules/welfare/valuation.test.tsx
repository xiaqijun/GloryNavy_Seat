import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Case, Valuation } from "./api";
import { ValuationView } from "./valuation";

const unavailable = "市场估价服务暂不可用";
function renderQuote(values: Partial<Valuation>, detailOnly = false) {
  const valuation: Valuation = {
    source: "market", state: "ready", amount_minor: 123456,
    at: "2026-12-12T00:00:00Z", settings_version: "3", reason: unavailable,
    ...values,
  };
  const item = { id: "42", detail: { valuation } } as Case;
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ValuationView item={item} csrf="" refresh={false} detailOnly={detailOnly} />
    </QueryClientProvider>,
  );
}

describe("reimbursement valuation messages", () => {
  it("hides the stale service warning on successful historical quotes, even in the summary without lines", () => {
    const html = renderQuote({});
    expect(html).toContain("1,234.56 ISK");
    expect(html).not.toContain(unavailable);
    expect(renderQuote({}, true)).not.toContain(unavailable);
  });
  it("keeps failures, skipped prices and other review reasons visible", () => {
    expect(renderQuote({ state: "unavailable", amount_minor: 0 })).toContain(unavailable);
    expect(renderQuote({ amount_minor: 0 })).toContain(unavailable);
    const partial = "部分物品缺少价格，已跳过缺价物品";
    expect(renderQuote({ reason: partial })).toContain(partial);
    const missing = "没有可用价格的物品，需人工核价";
    expect(renderQuote({ state: "incomplete", amount_minor: 0, reason: missing })).toContain(missing);
  });
});
