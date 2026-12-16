import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoanCreditSummary, LoanDashboardPanel } from "./dashboard-page";
import type { Context } from "./api";

const context: Context = {
  administrator: true,
  pools: [],
  credit: {
    account_id: "member",
    score: 0,
    total_limit_minor: 0,
    unsecured_limit_minor: 0,
    state: "provisional",
    rule_version: "test",
    reason: "",
    version: 1,
  },
  pool_summary: {
    pending_minor: 0,
    funded_minor: 50000,
    disbursed_minor: 12000,
    cash_minor: 38000,
    reserved_minor: 8000,
    available_minor: 30000,
  },
};

describe("loan dashboard", () => {
  it("separates verified contributions, cash and cumulative disbursements", () => {
    const html = renderToStaticMarkup(<LoanDashboardPanel context={context} />);
    expect(html).toContain("120 ISK");
    expect(html).toContain("380 ISK");
    expect(html).toContain("300 ISK");
    expect(html).not.toContain("500 ISK");
  });

  it("does not substitute deposits when an older API omits disbursements", () => {
    const legacy = {
      ...context,
      pool_summary: { ...context.pool_summary, disbursed_minor: undefined },
    };
    const html = renderToStaticMarkup(<LoanDashboardPanel context={legacy} />);
    expect(html).toContain("—");
    expect(html).not.toContain("500 ISK");
  });

  it("hides the ledger from members and distinguishes pending from zero", () => {
    const member = { ...context, administrator: false };
    const html = renderToStaticMarkup(<LoanDashboardPanel context={member} />);
    expect(html).not.toContain(" ISK");
    const pending = renderToStaticMarkup(
      <LoanCreditSummary credit={context.credit} />,
    );
    expect(pending).not.toContain("/100");
    expect(pending).not.toContain("0 ISK");
    const active = renderToStaticMarkup(
      <LoanCreditSummary credit={{ ...context.credit, state: "active" }} />,
    );
    expect(active).toContain("/100");
    expect(active).toContain("0 ISK");
  });
});
