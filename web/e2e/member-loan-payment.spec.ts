import { expect, test, type Locator, type Page } from "@playwright/test";
import { english } from "../src/lib/locales/en";

const now = "2026-12-28T01:00:00Z";
const borrower = { id: "111", name: "Borrower", category: "character", account_id: "pilot" };
const officer = { id: "334", name: "Officer", category: "character", account_id: "operator" };

async function openContracts(panel: Locator, tr: (s: string) => string, selected = false) {
  const input = panel.getByRole("combobox", { name: tr("合同编号"), exact: true });
  const text = selected ? panel.getByText(/#790 ·/).first() : panel.getByText(tr("选择已完成的合同"), { exact: true });
  if ((panel.page().viewportSize()?.width ?? 0) >= 768) await input.click();
  else await text.click();
}

async function selectContract(page: Page, id: string) {
  await page.getByText(new RegExp("#" + id + " ·")).last().click();
  // The mobile search sheet stages its selection until the user confirms.
  const confirm = page.getByRole("dialog").last().getByRole("button", { name: /^(确定|Confirm|OK|Done)$/ });
  if (await confirm.isVisible()) await confirm.click();
}

async function arrange(page: Page, lang: string, mode: "pay" | "fund" | "unavailable" | "uncertain" | "approval") {
  const funding = mode === "fund" || mode === "approval";
  const pilot = funding ? officer : borrower;
  const loan = {
    id: "12", public_id: "LN-12", pool_id: "1", pool_name: "Pool", lender_kind: "personal",
    borrower_account_id: "pilot", borrower_character_id: borrower.id,
    principal_minor: 200000, interest_minor: 10000, total_due_minor: 210000, installment_count: 1, interval_days: 30,
    security_gap_minor: 0, security_pending: false, collateral_pending: false,
    state: funding ? "approved" : "active", version: 3, created_at: now, updated_at: now,
  };
  const installment = {
    id: "9", sequence: 1, due_at: "2027-01-27T01:00:00Z", state: "pending", principal_minor: 200000,
    paid_principal_minor: 0, interest_minor: 10000, paid_interest_minor: 0,
  };
  const contract = {
    id: "789", type: "item_exchange", status: "finished", title: "Loan", availability: "personal",
    for_corporation: false, issuer: pilot, acceptor: funding ? borrower : officer,
    assignee: funding ? borrower : officer, start: borrower, end: borrower,
    price: "0", reward: funding ? "2000" : "700.01", date_completed: now,
    date_issued: now, date_expired: now, date_accepted: now, checked_at: now,
    volume: null, buyout: null, collateral: null, days_to_complete: null,
  };
  const source = "eve/contracts/character/" + pilot.id;
  const details = [{ part: "items", state: "ready", reason: "", updated_at: now }];
  const receipt = {
    id: "81", kind: funding ? "disbursement" : "repayment", state: "verified",
    contract_kind: "character", contract_id: contract.id, contract_owner_id: pilot.id,
    recipient_character_id: contract.acceptor.id, case_id: loan.id, expected_minor: funding ? 200000 : 70001,
  };
  const info = {
    case: loan, borrower_character_name: borrower.name, guarantees: [], collateral: [],
    payment_officers: mode === "unavailable" ? [] : [officer],
    can_repay: !funding && mode !== "unavailable", can_disburse: funding, payment_officer_unavailable: mode === "unavailable",
    installments: funding ? [] : [installment], payments: [] as (typeof receipt)[],
  };
  const reviewed = {
    source: "loan", id: loan.id, version: String(loan.version), account_id: "pilot", corporation_id: "10",
    kind: "loan", state: "approved", status: "approved", applicant: "Borrower", recipient: "Borrower",
    title: loan.pool_name, reference: loan.public_id, amount_minor: loan.principal_minor,
    unit: "isk", time: now, action: "approve", actions: ["revert_review"], payload: loan,
  };
  const fixtures: Record<string, unknown> = {
    modules: ["system", "identity", "access", "eve", "loan", "approval"].map(id => ({ id, version: "0.1.0", api_version: 1 })),
    "approval/context": { allowed: true, sources: ["loan"], corporations: [{ id: "10", name: "Pool" }], people: [], unavailable: [] },
    "approval/items": { items: [reviewed], counts: { history: 1 }, next_cursor: "", unavailable: [] },
    "approval/items/loan/12": reviewed,
    "identity/session": {
      authenticated: true, member_preview: true,
      session: { user_id: pilot.account_id, character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, is_main: true, status: "active" }] },
    "access/me": { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] },
    "loan/requests": { cases: [loan], contributions: [], guarantees: [], available_credit_minor: null, lender_corporations: [], next_before: "" },
    "loan/context": {
      administrator: false, can_manage_pool: funding, pools: [], credit: {}, pool_summary: {},
      loan_officers: mode === "unavailable" ? [] : [officer],
    },
    "loan/cases": { items: [loan] },
    "loan/cases/12": info,
    "loan/guarantees": { items: [] },
    "loan/guarantees/candidates": { items: [] },
    "loan/contributions": { items: [] },
    "eve/contracts/owners": { owners: [{ id: pilot.id, kind: "character", name: pilot.name }] },
    [source]: { items: [contract, { ...contract, id: "790" }, { ...contract, id: "791", price: contract.reward, reward: "0" }], next_cursor: "" },
    [source + "/789"]: { contract, details },
    [source + "/789/items"]: { items: [], next_cursor: "" },
    [source + "/790"]: { contract: { ...contract, id: "790" }, details },
    [source + "/790/items"]: { items: [{ id: "31", type: borrower, quantity: "1", included: true, singleton: false, raw_quantity: null }], next_cursor: "" },
  };
  const reads: string[] = [];
  const writes: unknown[] = [];
  await page.addInitScript(l => localStorage.setItem("glorynavy.locale", l), lang);
  await page.route("https://images.evetech.net/**", r => r.abort());
  await page.route("**/api/v1/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice("/api/v1/".length);
    if (req.method() === "GET") {
      reads.push(path);
      return route.fulfill({ json: { data: fixtures[path] ?? {} } });
    }
    writes.push([path, req.method(), req.headers()["x-csrf-token"], req.postDataJSON()]);
    if (path !== "loan/cases/12/payments") return route.abort();
    if (mode === "uncertain") return route.fulfill({ json: { data: { ...receipt, contract_id: "999" } } });
    info.payments.push(receipt);
    if (!funding) {
      installment.paid_interest_minor = 10000;
      installment.paid_principal_minor = 60001;
    }
    loan.version++;
    loan.state = "active";
    info.can_disburse = false;
    info.installments = [installment];
    return route.fulfill({ json: { data: receipt } });
  });
  const tr = (s: string) => lang === "en" ? english[s] ?? s : s;
  await page.goto(mode === "approval" ? "/member.html#/approvals?view=history" :
    funding ? "/member.html#/loans/operations?view=business" : "/member.html#/requests?detail=loan-12");
  if (mode === "approval") {
    await page.locator('[data-row-key="loan:12"] .op-record-title').click();
  } else if (funding) {
    await page.getByText(tr("全部贷款"), { exact: true }).first().click();
    await page.getByRole("button", { name: tr("查看详情") }).last().click();
  }
  const panel = page.locator(".loan-payment").last();
  await expect(panel).toBeVisible();
  return { tr, panel, reads, writes, funding, pilot };
}

for (const lang of ["zh-CN", "en"]) {
  test(`approval exposes disbursement without opening contributions ${lang}`, async ({ page }) => {
    const { tr, panel, reads, writes } = await arrange(page, lang, "approval");
    await panel.getByRole("button", { name: tr("核验放款") }).click();
    await expect(panel).toContainText("#334");
    expect(reads).not.toContain("loan/contributions");
    expect(writes).toEqual([]);
  });
  for (const mode of ["fund", "pay"] as const) {
    test(`loan payment ${mode} ${lang}`, async ({ page }) => {
      const { tr, panel, reads, writes, funding, pilot } = await arrange(page, lang, mode);
      await panel.getByRole("button", { name: tr(funding ? "核验放款" : "核验还款") }).click();
      await expect(panel).toContainText("#" + pilot.id);
      await openContracts(panel, tr);
      await expect(page.getByText(/#791 ·/)).toHaveCount(0);
      await selectContract(page, "790");
      await expect(panel).toContainText(tr("请使用明细已同步且不含物品的纯 ISK 合同。"));
      await openContracts(panel, tr, true);
      await selectContract(page, "789");
      await expect(panel).toContainText(funding ? "Officer → Borrower" : "Borrower → Officer");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      await panel.getByRole("button", { name: funding ? /2,000 ISK/ : /700.01 ISK/ }).click();
      await expect(panel.locator(".loan-payment-history")).toContainText("#789");
      if (!funding) await expect(panel).toContainText("1,399.99 ISK");
      expect(writes).toEqual([["loan/cases/12/payments", "POST", "test", {
        version: 3, kind: funding ? "disbursement" : "repayment", contract_kind: "character",
        contract_owner_id: Number(pilot.id), contract_id: 789, ...(funding ? {} : { expected_minor: 70001 }),
      }]]);
      expect(reads).not.toContain("loan/contributions");
      if (funding) {
        // The hash is unchanged. Reload the list to close the detail dialog.
        await page.reload();
        if ((page.viewportSize()?.width ?? 0) < 768) {
          await page.getByRole("button", { name: tr("更多贷款操作") }).click();
          await page.getByRole("menuitem", { name: tr("出借记录"), exact: true }).click();
        } else {
          await page.getByText(tr("出借记录"), { exact: true }).filter({ visible: true }).click();
        }
        await expect.poll(() => reads).toContain("loan/contributions");
      }
    });
  }
  test(`no eligible loan officer ${lang}`, async ({ page }) => {
    const { tr, panel, reads, writes } = await arrange(page, lang, "unavailable");
    await expect(panel).toContainText(tr("暂无可用贷款专员"));
    await expect(panel.getByRole("button")).toHaveCount(0);
    expect(reads).not.toContain("eve/contracts/owners");
    expect(writes).toEqual([]);
  });
  test(`uncertain loan verification ${lang}`, async ({ page }) => {
    const { tr, panel, writes } = await arrange(page, lang, "uncertain");
    await panel.getByRole("button", { name: tr("核验还款") }).click();
    await openContracts(panel, tr);
    await selectContract(page, "789");
    await panel.getByRole("button", { name: /700.01 ISK/ }).click();
    await panel.getByRole("button", { name: tr("刷新核对") }).click();
    await expect(panel).toContainText("#789");
    await expect(panel.getByRole("button", { name: tr("核验还款") })).toHaveCount(0);
    expect(writes).toHaveLength(1);
  });
}
