import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ timezoneId: "Asia/Shanghai" });

const pilot = { id: "111", name: "QA Pilot" };
const owner = { ...pilot, kind: "character" };
const user = "borrower";
const date = "2026-01-01T08:00:00Z";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("glorynavy.locale", "zh-CN"));
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  await page.route("**/api/v1/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    let data: unknown = {};
    if (path.endsWith("/modules")) {
      data = ["system", "identity", "access", "eve", "loan", "wallet"].map(
        (id) => ({ id, version: "0.1.0", api_version: 1 }),
      );
    } else if (path.endsWith("/identity/session")) {
      data = {
        authenticated: true,
        member_preview: true,
        session: { user_id: user, character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
      };
    } else if (path.endsWith("/identity/characters")) {
      data = { characters: [{ ...pilot, status: "active", is_main: true }] };
    } else if (path.endsWith("/access/me")) {
      data = { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] };
    }
    return r.fulfill({ json: { data } });
  });
});

const button = (root: Page | Locator, name: string) =>
  root.getByRole("button", { name, exact: true });

async function fits(region: Locator) {
  await expect.poll(() => region.evaluate((el) =>
    Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - innerWidth),
  )).toBeLessThanOrEqual(1);
}

test("contracts group by local issue date within a cursor page and retain disclosure across detail", async ({ page }) => {
  const nobody = { id: "0", name: "", category: "character" };
  const contract = (id: string, title: string, issued: string) => ({
    id, title, type: "item_exchange", status: "outstanding", availability: "public",
    for_corporation: false, issuer: { ...pilot, category: "character" },
    assignee: nobody, acceptor: nobody, start: nobody, end: nobody,
    price: "123456789012345.67", reward: null, collateral: null, buyout: null,
    volume: "4250", days_to_complete: null, date_issued: issued,
    date_expired: "2026-01-31T00:00:00Z", date_accepted: "", date_completed: "", checked_at: date,
  });
  const items = [
    { ...contract("9004", "舰队物资交接", "2026-01-01T16:00:00Z"),
      trade_direction: "exchange", summary: "提供 燃料块 × 2 · 换取 三钛合金 × 50" },
    { ...contract("9003", "后勤补给", "2026-01-01T15:59:59Z"),
      type: "courier", trade_direction: "transport", summary: "Jita → Amarr", reward: "23456789" },
    contract("9002", "旗舰装备交接 · " + "QA-123456789".repeat(4), "2026-01-02T02:00:00Z"),
    contract("9001", "历史合同", ""),
  ];
  let unavailable = true;
  await page.route("**/api/v1/eve/contracts/**", (r) => {
    const { pathname, searchParams } = new URL(r.request().url());
    const current = items.find((c) => pathname.endsWith("/" + c.id));
    let data: unknown;
    if (pathname.endsWith("/owners")) data = { owners: [owner] };
    else if (pathname.endsWith("/filters")) data = { types: ["item_exchange", "courier"], statuses: ["outstanding"] };
    else if (pathname.endsWith("/items")) data = { items: [], next_cursor: "" };
    else if (current) data = { contract: current, details: [] };
    else if (searchParams.get("q") === "空结果") {
      data = { items: [], next_cursor: "" };
    } else if (searchParams.get("q") === "重试" && unavailable) {
      return r.fulfill({ status: 503, json: { error: { code: "unavailable", message: "合同暂不可用" } } });
    } else if (searchParams.get("before") === "9001") {
      data = { items: [contract("8999", "上一批物资", date)], next_cursor: "" };
    } else data = { items, next_cursor: "9001" };
    return r.fulfill({ json: { data } });
  });
  await page.goto("/member.html#/contracts");
  const groups = page.locator(".sv-issue button");
  const titles = page.locator(".contract-title-link");
  await expect(groups).toHaveCount(3);
  await expect(groups.first()).toContainText(/1月2日|Jan 2/);
  await expect(groups.first()).toContainText("2 份");
  const records = page.locator(".sv-contract-row");
  await expect(records.nth(2).locator(".sv-price")).toContainText("23,456,789");
  await expect(records.nth(2).locator(".sv-goods")).toContainText("Jita → Amarr");
  await expect(records.nth(2).locator(".sv-goods")).toContainText("4,250 m³");
  await expect(records.first().locator(".sv-price")).toContainText("123,456,789,012,345.67");
  await expect(records.first().locator(".sv-goods small")).toHaveText("换取 三钛合金 × 50");
  const sort = button(page, "按本页签发时间排序");
  const filters = button(page, "筛选合同");
  if (!(await filters.isVisible())) {
    await expect(page.getByRole("combobox", { name: "查看角色" })).toHaveAttribute("aria-required", "true");
    await expect(page.locator(".sv-contract-head [role=columnheader]")).toHaveCount(8);
  } else {
    const type = page.getByRole("combobox", { name: "合同类型" });
    await expect(type).toBeHidden();
    await filters.click();
    await expect(type).toBeVisible();
    await fits(page.locator(".contract-toolbar"));
    await filters.click();
  }
  const header = page.locator(".sv-contract-head [aria-sort]");
  await sort.click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(titles.first()).toHaveText(items[2].title);
  await sort.click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect(titles.first()).toHaveText(items[1].title);
  await sort.click();
  await expect(header).toHaveAttribute("aria-sort", "none");
  await expect(groups.last()).toContainText("日期未知");
  await expect(titles).toHaveText([items[0].title, items[2].title, items[1].title, items[3].title]);
  await fits(page.locator(".contract-table"));
  const pager = page.locator(".contract-pager");
  const offset = () => pager.evaluate((el) =>
    el.getBoundingClientRect().top - el.closest(".contract-list-card")!.getBoundingClientRect().top,
  );
  const before = await offset();
  await groups.first().press("ArrowLeft");
  await expect(groups.first()).toHaveAttribute("aria-expanded", "false");
  await expect(titles).toHaveCount(2);
  if (page.viewportSize()!.width >= 1100) expect(await offset()).toBeCloseTo(before, 0);
  await groups.first().press("ArrowDown");
  await expect(groups.nth(1)).toBeFocused();
  await titles.first().click();
  const dialog = page.getByRole("dialog", { name: "合同详情" });
  await expect(dialog).toContainText("后勤补给");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(titles.first()).toBeFocused();
  await expect(groups.first()).toHaveAttribute("aria-expanded", "false");
  await titles.first().press("ArrowLeft");
  await expect(groups.nth(1)).toBeFocused();
  await groups.nth(1).press("ArrowLeft");
  await pager.getByRole("button", { name: /^下一页/ }).click();
  await expect(titles).toHaveText(["上一批物资"]);
  await expect(groups.first()).toBeFocused();
  await expect(groups.first()).toHaveAttribute("aria-expanded", "true");
  if (page.viewportSize()!.width >= 1100) expect(await offset()).toBeCloseTo(before, 0);

  const search = page.locator("#contract-search");
  await search.fill("空结果");
  await search.press("Enter");
  await expect(page.locator(".contract-feedback")).toContainText("没有匹配的合同");
  await expect(groups).toHaveCount(0);
  await expect(pager.getByRole("button", { name: /^上一页/ })).toBeDisabled();
  await search.fill("重试");
  await search.press("Enter");
  const retry = button(page, "重试读取合同");
  await expect(retry).toBeVisible();
  await expect(titles).toHaveCount(0);
  unavailable = false;
  await retry.click();
  await expect(groups).toHaveCount(3);
});

test("loan records load schedules on demand and isolate a failed request", async ({ page }) => {
  const pool = { id: "1", name: "军团公共贷款池", state: "open", lender_kind: "corporation", config: {} };
  const loan = {
    pool_id: pool.id, pool_name: pool.name, lender_kind: "corporation",
    borrower_account_id: user, borrower_character_id: pilot.id, version: 1,
    principal_minor: 100000000, interest_minor: 120000, total_due_minor: 100120000,
    interest_rate_bps: 250, interval_days: 30, created_at: date,
  };
  const items = [
    { ...loan, id: "1", public_id: "LN-20260101-000001", state: "active", installment_count: 2 },
    { ...loan, id: "2", public_id: "LN-20260101-000002", state: "submitted", installment_count: 1 },
  ];
  const schedule = ["paid", "pending"].map((state, i) => ({
    id: String(i + 1), state, sequence: i + 1, due_at: "2026-0" + (i + 2) + "-01T00:00:00Z",
    principal_minor: 50000000, interest_minor: 60000,
    paid_principal_minor: i ? 0 : 50000000, paid_interest_minor: i ? 0 : 60000,
  }));
  const requests: string[] = [];
  let deny = true;
  await page.route("**/api/v1/loan/**", (r) => {
    const { pathname } = new URL(r.request().url());
    const current = items.find((c) => pathname.endsWith("/cases/" + c.id));
    let data: unknown = { items: [] };
    if (pathname.endsWith("/context")) {
      data = { administrator: false, pools: [pool], credit: { score: 80, total_limit_minor: 100000000, state: "active" }, pool_summary: {} };
    } else if (pathname.endsWith("/cases")) data = { items };
    else if (current) {
      requests.push(current.id);
      if (current.id === "2" && deny) {
        return r.fulfill({ status: 403, json: { error: { code: "denied", message: "拒绝访问" } } });
      }
      data = { case: current, guarantees: [], collateral: [], installments: current.id === "1" ? schedule : [] };
    }
    return r.fulfill({ json: { data } });
  });
  await page.goto("/member.html#/loans/operations?view=business");
  const toggles = page.locator(".ms-loan-toggle");
  await expect(toggles).toHaveCount(2);
  await expect(page.locator(".loan-cases-table thead th")).toHaveText(["借款记录", "借款本金", "状态", "详情"]);
  await expect(toggles.first()).toContainText(pilot.name);
  await expect(page.locator(".ms-principal").first()).toContainText("1,000,000 ISK");
  await fits(page.locator(".ms-loan-tools"));
  expect(requests).toEqual([]);
  await toggles.first().press("ArrowRight");
  const detail = page.locator(".ms-loan-detail");
  await expect(detail.first()).toContainText("2.5%");
  await expect(detail.first()).toContainText(items[0].public_id);
  await expect(detail.first()).toContainText("1,001,200 ISK");
  await expect(detail.first()).toContainText(pool.name);
  await expect(detail.first().getByRole("listitem")).toHaveCount(2);
  await expect(detail.first()).toContainText("已还清");
  await expect(detail.first()).toContainText("待还款");
  expect(requests).toEqual(["1"]);
  await fits(page.locator(".loan-table-wrap"));
  await button(page, "查看详情").first().click();
  const dialog = page.getByRole("dialog", { name: "贷款详情" });
  await expect(dialog).toContainText("第 2 期");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(detail).toBeVisible();
  await expect(button(page, "查看详情").first()).toBeFocused();
  await toggles.first().press("ArrowDown");
  await expect(toggles.last()).toBeFocused();
  await toggles.last().click();
  await expect(detail.last()).toContainText("当前身份无权查看该页面");
  await expect(detail.first()).toContainText("第 2 期");
  deny = false;
  await button(detail.last(), "重试").click();
  await expect(detail.last()).toContainText("到期一次还清");
  await expect(detail.last().locator(".ms-loan-terms")).toBeInViewport({ ratio: 0.95 });
  await expect(detail.last().getByRole("listitem")).toHaveCount(0);
  await expect(toggles.last()).toBeFocused();
  await toggles.last().press("Escape");
  await expect(detail).toHaveCount(1);
  await toggles.first().click();
  await expect(detail).toHaveCount(0);
  await expect(button(page, "撤销申请")).toHaveCount(1);
  const more = button(page, "更多贷款操作");
  await more.click();
  const chartToggle = page.getByRole("menuitem", { name: /^(显示|收起)本金图表$/ });
  const willShow = (await chartToggle.innerText()).includes("显示");
  await chartToggle.click();
  const chart = page.getByRole("region", { name: "本页借款本金" });
  await expect(chart).toHaveCount(willShow ? 1 : 0);
  if (!willShow) {
    await more.click();
    await page.getByRole("menuitem", { name: "显示本金图表" }).click();
  }
  await expect(chart.locator("h2 small")).toHaveText("ISK");
  await expect(chart.locator("li small")).toHaveText(["#2 · 30 天", "#1 · 分期还款"]);
  await expect(chart.locator("li b").first()).toHaveText("1,000,000");
  await expect(chart.locator("li").first()).toHaveAttribute("title", "#2 · 30 天 · 1,000,000 ISK");
  await fits(chart);
  expect(await chart.evaluate((el) => {
    const title = el.querySelector("h2")!.getBoundingClientRect();
    const plot = el.querySelector("ol")!.getBoundingClientRect();
    return plot.top - title.bottom;
  })).toBeGreaterThan(0);
  if (await page.evaluate(() => matchMedia("(max-width: 709px)").matches)) {
    await more.click();
    await page.getByRole("menuitem", { name: "出借记录" }).click();
    await expect(page.getByText("暂无出借记录")).toBeVisible();
    await more.click();
    await page.getByRole("menuitem", { name: "我的贷款" }).click();
    await expect(toggles.first()).toBeVisible();
  }
});

test("daily table compares all metrics, keeps exact amounts and respects privacy", async ({ page }) => {
  const row = { division: 0, date, observed_at: date, ref_type: "market_transaction" };
  const items = [
    { ...row, id: "2", first_party_id: pilot.id, second_party_id: "555", reason: "Trade receipt", amount: "-12.00", balance: "9007199254740981.00" },
    { ...row, id: "1", amount: "9007199254740993.00", balance: "9007199254740993.00" },
  ];
  let empty = false;
  await page.route("**/api/v1/wallet/**", (r) => {
    const data = new URL(r.request().url()).pathname.endsWith("/context")
      ? { owners: [{ ...owner, journal: true, transactions: true, divisions: [0] }] }
      : { items: empty ? [] : items, names: { "555": "Test Merchant" }, next_cursor: "" };
    return r.fulfill({ json: { data } });
  });
  await page.goto("/member.html#/wallet?from=2026-01-01&until=2026-01-31");
  const point = page.locator(".lm-analysis .lm-chart circle title").first();
  await expect(point).toHaveText("2026-01-01 · 收入 9,007,199,254,740,993");
  const latest = page.locator(".lm-latest");
  const custom = button(page, "自定义");
  await expect(page.locator(".lm-period-inline button")).toHaveText(["近 7 天", "近 14 天", "近 30 天", "自定义"]);
  await expect(custom).toHaveAttribute("aria-pressed", "true");
  await custom.click();
  const picker = page.getByRole("dialog", { name: "统计周期" });
  await expect(picker.getByLabel("开始日期")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(custom).toBeFocused();
  await expect(page).toHaveURL(/from=2026-01-01&until=2026-01-31/);
  // Wait for the expected layout. The desktop table is loaded on demand.
  if (test.info().project.name === "desktop") {
    await expect(latest.getByRole("columnheader")).toHaveText(["类型", "交易对象", "内容", "时间", "金额（ISK）", "余额（ISK）"]);
    await expect(latest).toContainText("Test Merchant");
    const credit = latest.getByText("+9,007,199,254,740,993", { exact: true });
    await expect(credit).toBeVisible();
    await expect.poll(() => credit.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.y))).size;
    })).toBe(1);
  } else {
    await expect(latest.locator(".lm-brief").first()).toContainText("余额");
  }
  await latest.locator('[data-grid-action="open"]').first().click();
  const receipt = page.getByRole("dialog", { name: "流水详情" });
  await expect(receipt).toContainText("Test Merchant");
  await expect(receipt).toContainText("Trade receipt");
  await page.keyboard.press("Escape");
  await expect(receipt).toBeHidden();
  const height = () => page.locator(".lm-analysis > .mn-card").first().evaluate((el) => el.clientHeight);
  const chartHeight = await height();
  await button(page, "柱状图").click();
  await expect(page.locator(".lm-analysis .lm-chart rect").first()).toBeAttached();
  await button(page, "余额").click();
  await button(page, "每日数据表").click();
  await expect(button(page, "每日数据表")).toHaveAttribute("aria-pressed", "true");
  const panel = page.locator(".lm-chart-table");
  const region = panel.getByRole("region");
  const table = panel.getByRole("table");
  const rows = table.locator("tbody tr");
  await expect(table.getByRole("columnheader")).toHaveText(["日期", "收入", "支出", "净收入", "余额"]);
  await expect(rows).toHaveCount(31);
  await expect.poll(height).toBe(chartHeight);
  await expect(rows.first().locator("time")).toHaveAttribute("datetime", "2026-01-31");
  await expect(rows.first().locator("td b")).toHaveText(["0", "0", "0", "9,007,199,254,740,981"]);
  await expect(rows.last().locator("td b")).toHaveText([
    "9,007,199,254,740,993", "12", "9,007,199,254,740,981", "9,007,199,254,740,981",
  ]);
  await fits(panel);
  await region.focus();
  await region.evaluate((el) => { el.scrollTop = el.scrollHeight; el.scrollLeft = el.scrollWidth; });
  await expect(region).toBeFocused();
  await expect(rows.last().locator("time")).toBeInViewport();
  await expect(table.getByRole("columnheader").first()).toBeInViewport();
  await button(page, "隐藏金额").click();
  await expect(table).toHaveCount(0);
  await expect(latest).not.toContainText("Trade receipt");
  await expect(page.locator("main")).not.toContainText("9,007,199,254,740,993");
  await expect(page.locator(".mt-donut, .lm-parts button, .lm-spark")).toHaveCount(0);
  await expect.poll(height).toBe(chartHeight);
  await button(page, "显示金额").click();
  await expect(rows).toHaveCount(31);
  await button(page.locator(".lm-breakdown"), "支出").click();
  const expense = page.locator(".lm-parts button").first();
  await expect(expense).toHaveAttribute("title", /12 ISK/);
  await expense.click();
  await expect(expense).toHaveAttribute("aria-pressed", "true");
  await button(page, "重置筛选").click();
  await page.goto("/member.html#/wallet?from=2026-01-01&until=2026-01-02");
  await expect(rows).toHaveCount(2);
  await expect(region).toHaveJSProperty("scrollTop", 0);
  await expect(panel.getByRole("navigation")).toHaveCount(0);
  empty = true;
  await page.goto("/member.html#/wallet?from=2026-01-03&until=2026-01-04");
  await expect(page.locator(".lm-analysis")).toContainText("暂无符合条件的记录");
  await button(page, "折线图").click();
  await expect(button(page, "余额")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".lm-analysis")).toContainText("暂无余额记录");
  await expect.poll(height).toBe(chartHeight);
  await button(page, "收支").click();
  await expect(page.locator(".lm-analysis")).toContainText("暂无符合条件的记录");
  await expect(table).toHaveCount(0);
});
