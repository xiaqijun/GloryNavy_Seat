import { expect, test } from "@playwright/test";
import { english } from "../src/lib/locales/en";

for (const conflict of [false, true]) {
  test(`本人兑换撤销等待批次并刷新审批角标（${conflict ? "合同已合并" : "撤销成功"}）`, async ({ page }) => {
    const pilot = { id: "112", name: "QA Pilot" };
    const reference = "BATCH-20261228-000007";
    const fixtures: Record<string, unknown> = {
      modules: ["system", "identity", "access", "eve", "exchange", "welfare", "approval"].map(
        (id) => ({ id, version: "0.1.0", api_version: 1 }),
      ),
      "identity/session": {
        authenticated: true, member_preview: true,
        session: { user_id: "pilot", character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
      },
      "identity/characters": { characters: [{ ...pilot, is_main: true, status: "active" }] },
      "access/me": { administrator: true, can_manage: true, can_manage_sync: true, site_roles: [], characters: [] },
      "approval/context": { allowed: true, sources: ["exchange"], corporations: [], people: [], unavailable: [] },
    };
    let writes = 0;
    let release!: () => void;
    let waiting = new Promise<void>((resolve) => { release = resolve; });
    let summaries = 0;
    const reads: number[] = [];
    await page.route("https://images.evetech.net/**", (r) => r.abort());
    await page.route("**/api/v1/**", async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname.slice("/api/v1/".length);
      let data = fixtures[path] ?? {};
      if (req.method() !== "GET") {
        expect(path).toBe("exchange/rewards/orders/152");
        expect(req.postDataJSON().state).toBe("withdrawn");
        writes++;
        if (conflict) return route.fulfill({ status: 409, json: { error: { code: "conflict", message: "Conflict" } } });
        data = { saved: true };
      } else if (path === "exchange/rewards/orders") {
        data = {
          items: [{
            id: "152", state: writes && !conflict ? "cancelled" : "pending", version: "1", type_id: "621", name: "QA Pack",
            recipient_id: pilot.id, recipient_name: pilot.name, units: 2, quantity: 20,
            coins_minor: 2400, isk_per_coin: 100, isk_value: 2400, note: "", created_at: "2026-12-28T01:00:00Z",
            can_withdraw: true, delivery: { started: false, status: "waiting_contract", checked_at: null, contracts: [] },
          }],
          next_cursor: "",
        };
      } else if (path === "welfare/requests") {
        summaries++;
        await waiting;
        data = {
          items: [], history: [], next_cursor: "",
          batches: writes && conflict ? [{ source: "exchange", id: "152", reference, status: "waiting_contract" }] : [],
        };
      } else if (path === "approval/items") {
        reads.push(writes);
        data = { items: [], counts: { pending: 1, fulfillment: writes ? 0 : 1, exceptions: 0, history: 0 }, next_cursor: "", unavailable: [] };
      }
      return route.fulfill({ json: { data } });
    });
    await page.goto("/member.html?lang=zh-CN#/requests?detail=exchange-152");
    const dialog = page.getByRole("dialog").last();
    const withdraw = dialog.getByRole("button", { name: "撤销兑换", exact: true });
    await expect(dialog).toContainText("QA Pack");
    await expect(withdraw).toHaveCount(0);
    release();
    await expect.poll(() => reads.includes(0)).toBe(true);
    await expect(withdraw).toBeVisible();
    if (conflict) {
      await page.goto("/member.html?lang=zh-CN#/approvals?view=pending");
      await expect(dialog).not.toBeVisible();
      const first = summaries;
      waiting = new Promise<void>((resolve) => { release = resolve; });
      await page.goBack();
      await expect.poll(() => summaries).toBeGreaterThan(first);
      await expect(dialog).toContainText("QA Pack");
      await expect(withdraw).toHaveCount(0);
      release();
    }
    await withdraw.click();
    await dialog.getByRole("button", { name: "确认撤销", exact: true }).click();
    await expect.poll(() => reads.includes(1), { timeout: 10000 }).toBe(true);
    if (conflict) {
      await expect(dialog).toContainText(reference);
      await expect(withdraw).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "确认撤销" })).toHaveCount(0);
    } else await expect(dialog).not.toBeVisible();
    expect(writes).toBe(1);
  });
}

test("工作台两处兑换状态与申请详情一致", async ({ page }) => {
  const pilot = { id: "112", name: "QA Pilot" };
  const now = "2026-12-28T01:00:00Z";
  const reference = "BATCH-20261228-000007";
  const cases = [
    ["152", "waiting_contract", "合同同步异常"],
    ["153", "awaiting_acceptance", "待领取"],
    ["154", "evidence_unavailable", "核验异常"],
  ] as const;
  const fixtures: Record<string, unknown> = {
    modules: ["system", "identity", "access", "eve", "exchange", "welfare"].map(
      (id) => ({ id, version: "0.1.0", api_version: 1 }),
    ),
    "identity/session": {
      authenticated: true,
      member_preview: true,
      session: { user_id: "pilot", character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, is_main: true, status: "active" }] },
    "access/me": { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] },
    "exchange/rewards": {
      admin: false, version: "1", isk_per_coin: 100, rewards: [], next_cursor: "",
      earned_minor: 10000, spent_minor: 0, reserved_minor: 7200, available_minor: 2800,
    },
    "exchange/rewards/orders": {
      items: cases.map(([id, status]) => ({
        id, state: "pending", version: "1", type_id: "621", name: "QA Pack",
        recipient_id: pilot.id, recipient_name: pilot.name, units: 2, quantity: 20,
        coins_minor: 2400, isk_per_coin: 100, isk_value: 2400, note: "", created_at: now,
        can_withdraw: false, delivery: { status, checked_at: now, contracts: [] },
      })),
      next_cursor: "",
    },
    "welfare/requests": {
      items: [], history: [], next_cursor: "",
      batches: [{ source: "exchange", id: "152", reference, status: "waiting_contract", contract_check: "sync_error" }],
    },
  };
  const writes: string[] = [];
  const scopes: (string | null)[] = [];
  const summaries: (string | null)[] = [];
  // StrictMode can cancel the first fetch on mount. Count completed reads only.
  page.on("requestfinished", (req) => {
    if (req.method() !== "GET") return;
    const { pathname, searchParams } = new URL(req.url());
    if (pathname === "/api/v1/exchange/rewards/orders") scopes.push(searchParams.get("scope"));
    if (pathname === "/api/v1/welfare/requests") summaries.push(searchParams.get("summary"));
  });
  await page.addInitScript(() => localStorage.setItem("glorynavy.locale", "zh-CN"));
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const path = pathname.slice("/api/v1/".length);
    if (req.method() !== "GET") {
      writes.push(path);
      return route.abort();
    }
    if (path === "exchange/rewards/orders") expect(searchParams.get("scope")).toBe("mine");
    return route.fulfill({ json: { data: fixtures[path] ?? {} } });
  });

  await page.goto("/member.html#/workspace");
  for (const [id, , label] of cases) {
    const link = 'a[href*="detail=exchange-' + id + '"]';
    await expect(page.locator(".lm-inbox " + link)).toContainText(label);
    await expect(page.locator(".lm-orders " + link)).toContainText(label);
  }
  await expect.poll(() => scopes).toEqual(["mine"]);
  await expect.poll(() => summaries).toEqual(["1"]);
  const order = page.locator('.lm-orders a[href*="detail=exchange-152"]');
  await expect(order.locator("b").first()).toHaveText("QA Pack × 2");
  await order.click();
  await expect(page).toHaveURL(/#\/requests\?detail=exchange-152$/);
  const detail = page.getByRole("dialog").last();
  await expect(detail).toContainText("合同同步异常");
  await expect(detail).toContainText(reference);
  expect(scopes.every((scope) => scope === "mine")).toBe(true);
  expect(writes).toEqual([]);
});

for (const language of ["zh-CN", "en"] as const) {
  test(`merged contract review and locked recipient across member pages (${language})`, async ({ page }) => {
    const main = { id: "112", name: "CurrentMain" };
    const now = "2026-12-28T01:00:00Z";
    const batches = [
      { id: "152", status: "contract_failed" },
      { id: "153", status: "awaiting_acceptance", contract_recipient_id: "203" },
      { id: "154", status: "awaiting_acceptance" },
      { id: "155", status: "awaiting_acceptance", contract_recipient_id: "205" },
      { id: "156", status: "awaiting_acceptance", contract_recipient_id: "206" },
      { id: "157", status: "" },
      { id: "158", status: "waiting_contract" },
    ].map((row) => ({ ...row, reference: "BATCH-20261228-000" + row.id, source: "exchange" }));
    const fixtures: Record<string, unknown> = {
      modules: ["system", "identity", "access", "eve", "exchange", "welfare"].map(
        (id) => ({ id, version: "0.1.0", api_version: 1 }),
      ),
      "identity/session": {
        authenticated: true, member_preview: true,
        session: { user_id: "pilot", character: main, main_character: main, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
      },
      "identity/characters": { characters: [
        { ...main, is_main: true, status: "active" },
        { id: "203", name: "LockedPilot", is_main: false, status: "active" },
        { id: "205", name: "BlockedPilot", is_main: false, status: "blocked" },
      ] },
      "access/me": { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] },
      "exchange/rewards": {
        admin: false, version: "1", isk_per_coin: 100, rewards: [], next_cursor: "",
        earned_minor: 10000, spent_minor: 0, reserved_minor: 9600, available_minor: 400,
      },
      "exchange/rewards/orders": {
        items: batches.map(({ id }) => ({
          id, state: "pending", version: "1", type_id: "621", name: "Pack " + id,
          recipient_id: "111", recipient_name: "OriginalPilot", units: 2, quantity: 20,
          coins_minor: 2400, isk_per_coin: 100, isk_value: 2400, note: "", created_at: now,
          can_withdraw: false, delivery: { status: "waiting_contract", checked_at: now, contracts: [] },
        })),
        next_cursor: "",
      },
      "welfare/requests": { items: [], history: [], next_cursor: "", batches },
    };
    const writes: string[] = [];
    await page.addInitScript((lang) => localStorage.setItem("glorynavy.locale", lang), language);
    await page.route("https://images.evetech.net/**", (r) => r.abort());
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname.slice("/api/v1/".length);
      if (route.request().method() !== "GET") {
        writes.push(path);
        return route.abort();
      }
      return route.fulfill({ json: { data: fixtures[path] ?? {} } });
    });
    await page.goto("/member.html#/workspace");
    const review = language === "zh-CN" ? "交付待核对" : "Delivery needs verification";
    const link = 'a[href*="detail=exchange-152"]';
    await expect(page.locator(".lm-inbox " + link)).toContainText(review);
    await expect(page.locator(".lm-orders " + link)).toContainText(review);
    await expect(page.locator('.lm-inbox a[href*="detail=exchange-153"]')).toContainText("LockedPilot");
    await page.locator(".lm-orders " + link).click();
    await expect(page).toHaveURL(/#\/requests\?detail=exchange-152$/);
    const detail = page.getByRole("dialog").last();
    await expect(detail).toContainText(review);
    await expect(detail).not.toContainText("CurrentMain");
    await expect(detail.getByRole("button", { name: /复制|copy/i })).toHaveCount(0);
    for (const row of batches.filter((b) => b.status === "awaiting_acceptance")) {
      await page.goto("/member.html#/requests?view=todo&detail=exchange-" + row.id);
      await expect(detail).toContainText(row.reference);
      await expect(detail).toContainText("OriginalPilot");
      if (row.id === "153") await expect(detail).toContainText("LockedPilot");
      else await expect(detail).not.toContainText("LockedPilot");
      await expect(detail).not.toContainText(/CurrentMain|BlockedPilot/);
    }
    await page.goto("/member.html#/requests?detail=exchange-157");
    await expect(detail).toContainText("BATCH-20261228-000157");
    await expect(detail).toContainText(review);
    await expect(detail).not.toContainText("CurrentMain");
    await page.goto("/member.html#/requests?detail=exchange-158");
    await expect(detail).toContainText("BATCH-20261228-000158");
    await expect(detail).toContainText("CurrentMain");
    expect(writes).toEqual([]);
  });
}

for (const lang of ["zh-CN", "en"]) {
test(`approved loan links to its existing collateral handoff without starting a new pledge (${lang})`, async ({ page }) => {
  const tr = (s: string) => lang === "en" ? english[s] ?? s : s;
  const now = "2026-12-28T01:00:00Z";
  const pilot = { id: "111", name: "Borrower" };
  const loan = {
    id: "12", public_id: "LN-12", pool_id: "1", pool_name: "Pool",
    borrower_account_id: "pilot", borrower_character_id: pilot.id,
    principal_minor: 200000, total_due_minor: 200000, installment_count: 1, interval_days: 30,
    security_gap_minor: 0, security_pending: false, collateral_pending: true,
    state: "approved", version: 1, created_at: now, updated_at: now,
  };
  const fixtures: Record<string, unknown> = {
    modules: ["system", "identity", "access", "eve", "loan"].map((id) => ({ id, version: "0.1.0", api_version: 1 })),
    "identity/session": {
      authenticated: true, member_preview: true,
      session: { user_id: "pilot", character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, is_main: true, status: "active" }] },
    "access/me": { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] },
    "loan/requests": {
      cases: [loan, { ...loan, id: "13", public_id: "LN-13", state: "active" }],
      contributions: [], guarantees: [], available_credit_minor: null, lender_corporations: [], next_before: "",
    },
    "loan/context": { administrator: false, pools: [], credit: {}, loan_officers: [{ id: "334", name: "Officer" }] },
    "loan/cases/12": {
      case: loan, guarantees: [], collateral: [], installments: [],
      collateral_requests: [{
        id: "23", public_id: "LNC-23", case_id: "12", source_character_id: pilot.id,
        recipient_character_id: "334", state: "awaiting_delivery", version: 1, created_at: now,
        items: [{ type_id: "34", quantity: "3", name: "Tritanium", included: true }],
      }],
    },
  };
  const writes: string[] = [];
  await page.addInitScript((l) => localStorage.setItem("glorynavy.locale", l), lang);
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice("/api/v1/".length);
    if (route.request().method() !== "GET") {
      writes.push(path);
      return route.abort();
    }
    return route.fulfill({ json: { data: fixtures[path] ?? {} } });
  });
  await page.goto("/member.html#/workspace");
  const approved = page.locator('.lm-inbox a[href*="detail=loan-12"]');
  await expect(approved).toContainText(tr("待交付抵押物"));
  await expect(page.locator('.lm-inbox a[href*="detail=loan-13"]')).toContainText(tr("还款中"));
  await approved.click();
  await expect(page).toHaveURL(/#\/requests\?detail=loan-12$/);
  const detail = page.getByRole("dialog").last();
  await expect(detail.locator(".ac-loan-handoff")).toContainText("LNC-23");
  await expect(detail).not.toContainText(tr("撤回申请"));
  await detail.getByRole("button", { name: tr("取消待交付") }).click();
  await expect(detail).toContainText(lang === "zh-CN" ? "取消后无法重新选择物品" : "cannot select replacement items");
  await page.goto("/member.html#/requests?view=todo");
  await expect(page.locator(".ac-app")).toContainText(tr("待交付抵押物"));
  await expect(page.locator(".ac-app")).not.toContainText(tr("还款中"));
  expect(writes).toEqual([]);
});
}
