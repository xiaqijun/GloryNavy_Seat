import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const admin = "00000000-0000-4000-8000-000000000001",
  member = "00000000-0000-4000-8000-000000000002";
const reference = "EX-20260921-11111111-1111-4111-8111-111111111111";

const rule = {
  enabled: true,
  effective_at: "",
  ship_type_id: "12005",
  fitting_id: "1",
  skill_plan_id: "1",
  reference_minor: 0,
  day_zone: "",
  note: "",
  project_name: "伊什塔成长福利",
};
const item = {
  id: "7",
  version: "2",
  account_id: member,
  corporation_id: "10",
  kind: "growth_fitting_1",
  state: "submitted",
  award_minor: 0,
  reference: "WF-7",
  claim_keys: [],
  created_at: "2026-09-21T01:00:00Z",
  updated_at: "2026-09-21T01:00:00Z",
  detail: {
    character_id: "123",
    character_name: "Recipient",
    ship_type_id: "12005",
    description: "",
    evidence: "",
    rule,
    base_minor: 0,
    receipt: "",
    reviewer: "",
    executor: "",
    review_note: "",
    rewards: {
      isk_minor: 50000000,
      fittings: [],
      items: [
        { type_id: "34", quantity: 100, name: "三钛合金" },
        { type_id: "44992", quantity: 2, name: "PLEX" },
      ],
      coins_minor: 100,
    },
  },
};
const lossItem = {
  ...item,
  id: "9",
  kind: "solo",
  detail: {
    ...item.detail,
    character_name: "Loss Pilot",
    ship_type_id: "12005",
    killmail_id: "137007123",
    description: "主动 PVP 损失",
    base_minor: 5352666651,
    rule: { ...rule, project_name: "", loss_rate_bps: 8000, loss_cap_minor: 0 },
    valuation: {
      source: "market",
      state: "ready",
      reason: "",
      at: "2026-09-21T01:01:00Z",
      amount_minor: 5352666651,
      settings_version: "1",
    },
    loss_evidence: {
      id: "137007123",
      character_id: "123",
      corporation_id: "10",
      ship_type_id: "12005",
      ship_name: "厄里斯级",
      solar_system_id: "30000142",
      solar_system_name: "J1-KJP",
      occurred_at: "2026-09-21T00:23:00Z",
      observed_at: "2026-09-21T00:30:00Z",
      damage_taken: 66387,
      attackers: [
        {
          character_id: "9001",
          corporation_id: "1001",
          ship_type_id: "587",
          weapon_type_id: "34",
          name: "Attacker One",
          corporation_name: "Test Corporation",
          alliance_name: "Test Alliance",
          ship_name: "裂谷级",
          weapon_name: "三钛合金",
          damage_done: 52739,
          final_blow: true,
        },
        {
          character_id: "9002",
          corporation_id: "1002",
          ship_type_id: "587",
          name: "Attacker Two",
          ship_name: "裂谷级",
          damage_done: 13648,
          final_blow: false,
        },
      ],
      items: [
        { type_id: "34", name: "三钛合金", slot: "cargo", quantity: 3, destroyed: 3, dropped: 0 },
      ],
    },
  },
};
const lossRow = {
  source: "welfare",
  id: "9",
  version: "2",
  account_id: member,
  applicant: "Main Character",
  corporation_id: "10",
  kind: "solo",
  state: "submitted",
  status: "",
  recipient: "Loss Pilot",
  title: "厄里斯级",
  reference: "WF-9",
  amount_minor: 0,
  unit: "isk",
  time: item.created_at,
  action: "",
  actions: ["approve", "reject", "information"],
  payload: lossItem,
};
const order = {
  id: "8",
  version: "2",
  type_id: "34",
  name: "新兵礼包",
  quantity: 100,
  recipient_id: "123",
  recipient_name: "Recipient",
  coins_minor: 12300,
  isk_per_coin: 10000,
  isk_value: 1230000,
  content: {
    isk_minor: 150000,
    fittings: [],
    items: [{ type_id: "34", quantity: 10, name: "三钛合金" }],
  },
  state: "cancel_requested",
  reference,
  note: "误选奖励",
  created_at: "2026-09-21T02:00:00Z",
  delivery: { status: "waiting_contract", contracts: [], checked_at: null },
};
const rows = [
  {
    source: "welfare",
    id: "7",
    version: "2",
    account_id: member,
    applicant: "Main Character",
    corporation_id: "10",
    kind: item.kind,
    state: "submitted",
    status: "",
    recipient: "Recipient",
    title: rule.project_name,
    reference: "WF-7",
    amount_minor: 0,
    unit: "reward",
    time: item.created_at,
    action: "",
    actions: ["approve", "reject", "information"],
    payload: item,
  },
  {
    source: "exchange",
    id: "8",
    version: "2",
    account_id: member,
    applicant: "Main Character",
    corporation_id: "",
    kind: "exchange",
    state: "cancel_requested",
    status: "waiting_contract",
    recipient: "Recipient",
    title: "新兵礼包",
    reference,
    amount_minor: 12300,
    unit: "coin",
    time: order.created_at,
    action: "",
    actions: ["cancelled", "pending"],
    payload: order,
  },
];

for (const language of ["zh-CN", "en"]) {
  test(`capital subsidy list amounts ${language}`, async ({ page }, info) => {
    await setup(page, { language });
    const cases = [
      { kind: "supercarrier", state: "submitted", base: 12345678901, rate: 1250, award: 0, purchase: true, expected: "15,432,098.62 ISK", estimate: true },
      { kind: "titan", state: "information", base: 100000000000, rate: undefined, award: 0, purchase: true, expected: "50,000,000 ISK", estimate: true },
      { kind: "supercarrier", state: "approved", base: 12345678901, rate: 1250, award: 222222222, purchase: true, expected: "2,222,222.22 ISK", estimate: false },
      { kind: "supercarrier", state: "submitted", base: 100000000000, rate: 1000, award: 0, purchase: false, expected: "—", estimate: false },
    ];
    const capitals = cases.map((c, i) => ({
      ...rows[0], id: String(125 + i), kind: c.kind, state: c.state, unit: "ISK", amount_minor: c.award,
      payload: { ...item, kind: c.kind, state: c.state, award_minor: c.award,
        estimated_award_minor: c.estimate ? (i === 0 ? 1543209862 : 5000000000) : undefined,
        detail: { ...item.detail, rewards: undefined, base_minor: c.base,
          rule: { project_name: rule.project_name }, purchase: undefined } },
    }));
    await page.route("**/api/v1/approval/items?**", route => route.fulfill({ json: { data: { items: capitals, counts: { pending: 4, fulfillment: 0, exceptions: 0, history: 0 }, next_cursor: "", unavailable: [] } } }));
    await page.goto("/approvals?view=pending");
    const values = page.locator(".approval-value");
    await expect(values).toHaveCount(4, { timeout: 30000 });
    for (const [i, c] of cases.entries()) {
      await expect(values.nth(i)).toHaveText(c.estimate ? `${language === "en" ? "Estimated subsidy" : "预计补贴"} · ${c.expected}` : c.expected);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`capital-amount-${language}.png`), fullPage: true });
  });
}
test("approval title and queue names wrap between words", async ({ page }) => {
  await setup(page, { language: "en" });
  await page.goto("/approvals");
  const labels = page.locator(".window-title-outlet h1, .approval-tab-label");
  await expect(labels).toHaveCount(5);
  for (const width of [320, 375, 768, 1024, 1600]) {
    await page.setViewportSize({ width, height: 810 });
    const broken = await labels.evaluateAll((elements) => {
      const result: string[] = [];
      for (const element of elements) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          for (const match of node.textContent!.matchAll(/[a-z]+/gi)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            if (range.getClientRects().length > 1) result.push(match[0]);
          }
        }
      }
      return result;
    });
    expect(broken, String(width)).toEqual([]);
  }
});

async function setup(
  page: Page,
  { allowed = true, language = "zh-CN", partial = false, loss = false, manyAttackers = false } = {},
) {
  const writes: any[] = [];
  const reads: string[] = [];
  await page.addInitScript(
    (l) => localStorage.setItem("glorynavy.locale", l),
    language,
  );
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  await page.route("**/api/v1/**", (r) => {
    const u = new URL(r.request().url()),
      p = u.pathname;
    reads.push(p + u.search);
    let data: any = {};
    if (p === "/api/v1/modules")
      data = [
        "system",
        "identity",
        "eve",
        "access",
        "exchange",
        "welfare",
        "approval",
      ].map((id) => ({ id, api_version: 1, version: "0.1.0" }));
    else if (p === "/api/v1/identity/session")
      data = {
        authenticated: true,
        session: {
          user_id: allowed ? admin : member,
          character: { id: "123", name: "Reviewer" },
          csrf_token: "csrf",
          expires_at: "2099-01-01T00:00:00Z",
        },
      };
    else if (p === "/api/v1/access/me")
      data = {
        administrator: allowed,
        can_manage: allowed,
        can_manage_sync: false,
        site_roles: [],
        characters: [],
      };
    else if (p === "/api/v1/approval/context")
      data = {
        allowed,
        sources: allowed ? ["welfare", "exchange"] : [],
        corporations: allowed ? [{ id: "10", name: "Glory Navy" }] : [],
        people: allowed ? [{ id: member, name: "Main Character" }] : [],
        unavailable: [],
      };
    else if (p === "/api/v1/approval/items")
      data = {
        items: u.searchParams.get("cursor") ? [] : loss ? [lossRow] : rows,
        counts: { pending: 2, fulfillment: 8, exceptions: 1, history: 12 },
        next_cursor: u.searchParams.get("cursor") ? "" : "page-2",
        unavailable: partial ? ["welfare"] : [],
      };
    else if (p.startsWith("/api/v1/approval/items/"))
      data = structuredClone(
        (loss ? [lossRow] : rows).find((v) => p.endsWith(`/${v.source}/${v.id}`)),
      );
    else if (p === "/api/v1/welfare/settlements") data = { items: [], resolved: true };
    else if (p === "/api/v1/welfare/context")
      data = {
        administrator: allowed,
        corporations: [{ id: "10", name: "Glory Navy", can_manage: allowed, can_compensate: allowed }],
        characters: [
          {
            id: "123",
            name: "Recipient",
            account_id: allowed ? admin : member,
            corporation_id: "10",
          },
        ],
        policies: [
          { corporation_id: "10", kind: loss ? "solo" : item.kind, version: "1", config: loss ? { ...rule, project_name: "", loss_rate_bps: 8000 } : rule },
        ],
      };
    else if (p === "/api/v1/welfare/cases/9/loss-quota")
      data = { policy_version: "1", case_version: "2", checked_at: "2026-10-19T00:00:00Z", quota: { kind: "solo", daily: { used_minor: 0, reserved_minor: 0 }, weekly: { used_minor: 0, reserved_minor: 0 }, monthly: { used_minor: 0, reserved_minor: 0 } } };
    else if (p === "/api/v1/welfare/cases/7")
      data = {
        item,
        history: [{ action: "apply", note: "", created_at: item.created_at }],
      };
    else if (p === "/api/v1/welfare/cases/9")
      data = {
        item: lossItem,
        history: [{ action: "apply", note: "", created_at: item.created_at }],
      };
    else if (p === "/api/v1/welfare/cases")
      data = { items: [], next_cursor: "" };
    else if (
      p === "/api/v1/welfare/commands" ||
      p === "/api/v1/exchange/rewards/orders/8"
    ) {
      expect(r.request().headers()["x-csrf-token"]).toBe("csrf");
      writes.push(r.request().postDataJSON());
      data = { saved: true };
    } else if (p === "/api/v1/exchange/context")
      data = {
        sources: [],
        characters: [{ id: "123", name: "Recipient" }],
        admin: allowed,
      };
    else if (p === "/api/v1/exchange/rewards")
      data = {
        admin: allowed,
        isk_per_coin: 10000,
        version: "1",
        earned_minor: 12300,
        reserved_minor: 12300,
        spent_minor: 0,
        available_minor: 0,
        rewards: [],
        next_cursor: "",
      };
    else if (p === "/api/v1/exchange/rewards/orders")
      data = {
        items: [{ ...order, can_request_cancel: false }],
        next_cursor: "",
      };
    else if (p.endsWith("/handoff"))
      data = {
        reference,
        recipient_id: "123",
        recipient_name: "Recipient",
        state: "pending",
      };
    if (manyAttackers && p === "/api/v1/welfare/cases/9") {
      data = structuredClone(data);
      data.item.detail.loss_evidence.attackers = Array.from({ length: 51 }, (_, index) => ({
        character_id: String(9000 + index),
        name: `Attacker ${index + 1}`,
        damage_done: 51 - index,
        final_blow: index === 50,
      }));
    }
    return r.fulfill({ json: { data } });
  });
  return { writes, reads };
}
for (const view of ["history", "fulfillment"]) {
  test(`合并发放 ${view} 缺少昵称时仅在详情显示接收角色`, async ({ page }) => {
    await setup(page);
    await page.route("https://images.evetech.net/**", (route) => route.fulfill({
      contentType: "image/png",
      body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aN0AAAAASUVORK5CYII=", "base64"),
    }));
    const batch = {
      id: "14", request_key: admin, actor_id: admin, note: "", state: "pending",
      total_count: 2, completed_count: 0, failed_count: 0,
      created_at: "2026-10-13T00:00:00Z", next_run_at: "2026-10-18T00:00:00Z", version: "1",
      settlement_reference: "BATCH-20261013-000002", account_id: member, isk_minor: 0,
      items: [{ type_id: "12005", quantity: "1", name: "舰船" }, { type_id: "34", quantity: "123456789", name: "三钛合金" }],
      recipient_ids: ["123"], recipient_names: ["Main Pilot"],
      delivery_status: view === "history" ? "awaiting_acceptance" : "waiting_contract",
      entries: [],
    };
    await page.route("**/api/v1/approval/items?**", (route) => route.fulfill({ json: { data: { items: [], counts: { pending: 0, fulfillment: 1, exceptions: 0, history: 1 }, next_cursor: "", unavailable: [] } } }));
    await page.route("**/api/v1/welfare/settlements**", (route) => route.fulfill({ json: { data: new URL(route.request().url()).pathname.endsWith("/14") ? { batch, items: [] } : { items: [batch] } } }));
    await page.goto(`/approvals?view=${view}`);
    const row = page.getByRole("row").filter({ hasText: "#14" });
    await expect(row.locator(".approval-applicant")).toHaveText("—");
    await expect(row).not.toContainText("Main Pilot");
    await row.getByRole("button", { name: "查看批量结算" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("合同接收角色", { exact: true })).toHaveValue("Main Pilot");
    await dialog.getByRole("tab", { name: "发放清单" }).click();
    const list = dialog.locator(".approval-settlement-items");
    await expect(list).toBeVisible();
    await expect(list.locator("li")).toHaveCount(2);
    await expect(list.locator(".eve-image")).toHaveCount(2);
    await expect(list.locator('img[src*="/types/12005/icon"]')).toHaveCount(1);
    await expect(list.locator('img[src*="/types/34/icon"]')).toHaveCount(1);
    await expect(list).toContainText("舰船");
    await expect(list).toContainText("三钛合金");
    await expect(list).toContainText("123456789");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`settlement-${view}.png`) });
  });
}

test("search approval filter options without applying an unfinished query", async ({ page }) => {
  await setup(page);
  await page.goto("/approvals?view=pending&cursor=page-2", { waitUntil: "domcontentloaded" });

  const kindTrigger = page.getByLabel("业务类型", { exact: true });
  await kindTrigger.click();
  const kindSearch = page.getByRole("combobox", { name: "搜索业务类型" });
  await expect(kindSearch).toBeFocused();
  await kindSearch.fill("PVP");
  await expect(page.getByRole("option")).toHaveCount(1);
  await expect(page.getByRole("option", { name: "PVP补损" })).toBeVisible();
  await expect(page).toHaveURL(/cursor=page-2/);
  await kindSearch.press("ArrowDown");
  await kindSearch.press("Enter");
  await expect(page).toHaveURL(/view=pending&kind=solo$/);

  await page.getByLabel("军团", { exact: true }).click();
  await page.getByRole("combobox", { name: "搜索军团" }).fill("navy");
  await page.getByRole("option", { name: "Glory Navy" }).click();
  await expect(page).toHaveURL(/kind=solo&corporation=10$/);

  await page.getByText("更多筛选", { exact: true }).click();
  const applicantTrigger = page.getByLabel("申请人", { exact: true });
  await applicantTrigger.click();
  const applicantSearch = page.getByRole("combobox", { name: "搜索申请人" });
  await expect(applicantSearch).toBeFocused();
  await applicantSearch.fill("unknown");
  await expect(page.getByText("没有匹配的选项", { exact: true })).toBeVisible();
  await applicantSearch.press("Escape");
  await expect(applicantTrigger).toBeFocused();
  await applicantTrigger.click();
  await expect(applicantSearch).toHaveValue("");
  await applicantSearch.fill("character");
  await page.getByRole("option", { name: "Main Character" }).click();
  await expect(page).toHaveURL(new RegExp(`account=${member}$`));

  await page.getByLabel("待办类型", { exact: true }).click();
  await page.getByRole("combobox", { name: "搜索待办类型" }).fill("补充");
  await page.getByRole("option", { name: "待补充" }).click();
  await expect(page).toHaveURL(/view=information/);

  await page.getByRole("button", { name: /^已处理/ }).click();
  await page.getByRole("button", { name: "状态", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索状态" }).fill("驳回");
  await page.getByRole("option", { name: "已驳回" }).click();
  await expect(page).toHaveURL(/status=rejected$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("审批列表、双语和响应式", async ({ page }, info) => {
  await setup(page);
  await page.goto("/approvals");
  await expect(page.getByRole("heading", { name: "审批中心" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "查看 成长福利 #7" }),
  ).toBeVisible();
  const welfareRow = page.getByRole("row").filter({ hasText: "#7" });
  await expect(welfareRow.locator(".approval-applicant")).toHaveText("Main Character");
  await expect(welfareRow).not.toContainText("Recipient");
  await expect(welfareRow).toContainText("500,000 ISK");
  await expect(welfareRow).toContainText("三钛合金 ×100");
  await expect(welfareRow).toContainText("PLEX ×2");
  const exchangeRow = page.getByRole("row").filter({ hasText: "#8" });
  await expect(exchangeRow.locator(".approval-applicant")).toHaveText("Main Character");
  await expect(exchangeRow).not.toContainText("Recipient");
  await expect(exchangeRow).toContainText("1,500 ISK");
  await expect(exchangeRow).toContainText("123 果壳币");
  await expect(exchangeRow).toContainText("三钛合金 ×10");
  mkdirSync("../docs/ui/reviews/approval", { recursive: true });
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const queue = (await page.locator(".approval-tabs").boundingBox())!;
    const results = (await page.locator(".approval-results").boundingBox())!;
    const views = page.locator(".approval-tabs button");
    const first = (await views.first().boundingBox())!;
    const last = (await views.last().boundingBox())!;
    if (width === 1440) {
      expect(queue.x + queue.width).toBeLessThan(results.x);
      expect(queue.y).toBeCloseTo(results.y, 0);
      expect(first.x).toBeCloseTo(last.x, 0);
      expect(first.y + first.height).toBeLessThanOrEqual(last.y);
      expect(results.width).toBeGreaterThan(queue.width);
    } else {
      expect(queue.y + queue.height).toBeLessThan(results.y);
      expect(first.y + first.height).toBeLessThanOrEqual(last.y);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `../docs/ui/reviews/approval/${info.project.name}-${width}.png`,
      fullPage: true,
    });
  }
  await page.goto("/approvals?lang=en");
  await expect(
    page.getByRole("heading", { name: "Approval center" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("审批页预读历史和聚焦的队列，切换时复用数据", async ({ page }) => {
  const { reads } = await setup(page);
  const otherViews = ["fulfillment", "exceptions", "history"];
  const historyRead = page.waitForResponse(response => response.url().endsWith("/api/v1/approval/items?view=history"));
  await page.goto("/approvals");
  await historyRead;
  await expect(page.getByRole("button", { name: "查看 成长福利 #7" })).toBeVisible();
  for (const [index, view] of otherViews.entries()) {
    const tab = page.locator(".approval-tabs button").nth(index + 1);
    const queuePath = `/api/v1/approval/items?view=${view}`;
    if (view !== "history") {
      expect(reads).not.toContain(queuePath);
      const nextRead = page.waitForResponse(response => response.url().endsWith(queuePath));
      await tab.focus();
      await nextRead;
    }
    await tab.click();
    await expect(tab).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "查看 成长福利 #7" })).toBeVisible();
    expect(reads.filter((path) => path === queuePath)).toHaveLength(1);
  }
});
test("审批列表预读下一页并复用相同筛选游标", async ({ page }) => {
  const { reads } = await setup(page);
  const nextPage = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/v1/approval/items" &&
      url.searchParams.get("cursor") === "page-2" &&
      url.searchParams.get("view") === "pending";
  });
  await page.goto("/approvals");
  await nextPage;
  await expect(page.getByRole("button", { name: "下一页" })).toBeEnabled();
  const before = reads.filter((path) => path.includes("cursor=page-2")).length;
  expect(before).toBe(1);
  await page.getByRole("button", { name: "下一页" }).click();
  await expect(page.getByText("暂无符合条件的记录")).toBeVisible();
  expect(reads.filter((path) => path.includes("cursor=page-2"))).toHaveLength(before);
});
test("中心复用福利详情直接批准并保留备注、版本和CSRF", async ({ page }) => {
  const { writes } = await setup(page);
  await page.goto("/approvals?source=welfare&id=7");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("接收角色", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Recipient", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "批准", exact: true }),
  ).toBeVisible();
  await dialog.getByRole("textbox", { name: "处理说明" }).fill("核验通过");
  await dialog.getByRole("button", { name: "批准", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ action: "approve", id: "7", version: "2", note: "核验通过" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has("source")).toBe(false);
});
test("补损详情读取完成前不可直接批准，本人单据不显示审批控件或读取额度", async ({ page }) => {
  const { reads, writes } = await setup(page, { loss: true });
  let release!: () => void;
  const response = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/welfare/cases/9", async (route) => {
    await response;
    await route.fulfill({ json: { data: { item: { ...lossItem, account_id: admin }, history: [] } } });
  });
  await page.goto("/approvals?source=welfare&id=9");
  const dialog = page.getByRole("dialog");
  const approve = dialog.getByRole("button", { name: "批准", exact: true });
  await expect(approve).toBeDisabled();
  release();
  await expect(approve).toHaveCount(0);
  await expect(dialog.getByText("厄里斯级", { exact: true }).first()).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "处理说明" })).toHaveCount(0);
  expect(reads.some((path) => path.endsWith("/loss-quota"))).toBe(false);
  expect(writes).toHaveLength(0);
});
test("已批准补损回退需要确认并提交当前版本", async ({ page }) => {
  const { writes } = await setup(page, { loss: true });
  const approved = { ...lossItem, state: "approved", award_minor: 4282133332 };
  const reviewed = { ...lossRow, state: "approved", actions: ["revert_approval"], payload: approved };
  await page.route("**/api/v1/approval/items/welfare/9", (route) => route.fulfill({json: {data: reviewed}}));
  await page.route("**/api/v1/welfare/cases/9", (route) => route.fulfill({json: {data: {item: approved, history: []}}}));
  await page.goto("/approvals?source=welfare&id=9");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", {name: "回退审批", exact: true}).click();
  await dialog.getByRole("textbox", {name: "处理说明"}).fill("审批错误");
  const submit = dialog.getByRole("button", {name: "确认", exact: true});
  await expect(submit).toBeDisabled();
  await dialog.getByRole("checkbox", {name: /已在游戏中核对/}).check();
  await submit.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({action: "revert_approval", id: "9", version: "2", confirmed_not_delivered: true});
});
test("回退后先同步来源再刷新待发放列表", async ({ page }) => {
  await setup(page, { loss: true });
  const approved = { ...lossItem, state: "approved", award_minor: 4282133332 };
  const reviewed = { ...lossRow, state: "approved", actions: ["revert_approval"], payload: approved };
  let refreshed = false;
  await page.route("**/api/v1/approval/sources/welfare/refresh", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().headers()["x-csrf-token"]).toBe("csrf");
    refreshed = true;
    return route.fulfill({json: {data: {refreshed: true}}});
  });
  await page.route("**/api/v1/approval/items?**", (route) => route.fulfill({json: {data: {items: refreshed ? [] : [reviewed], counts: {pending: 0, fulfillment: refreshed ? 0 : 1, exceptions: 0, history: 0}, next_cursor: "", unavailable: []}}}));
  await page.route("**/api/v1/approval/items/welfare/9", (route) => route.fulfill({json: {data: reviewed}}));
  await page.route("**/api/v1/welfare/cases/9", (route) => route.fulfill({json: {data: {item: approved, history: []}}}));
  await page.goto("/approvals?view=fulfillment&source=welfare&id=9");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", {name: "回退审批", exact: true}).click();
  await dialog.getByRole("textbox", {name: "处理说明"}).fill("审批错误");
  await dialog.getByRole("checkbox", {name: /已在游戏中核对/}).check();
  await dialog.getByRole("button", {name: "确认", exact: true}).click();
  await expect.poll(() => refreshed).toBe(true);
  await expect(page.getByRole("row").filter({hasText: "#9"})).toHaveCount(0);
});
test("补损提交与补充说明分条倒排，旧单成功核价不误报故障", async ({ page }, info) => {
  const { writes } = await setup(page, { loss: true });
  if (info.project.name === "desktop") await page.setViewportSize({ width: 1920, height: 1080 });
  const extra = "返航时在星门遭遇拦截，已上传击毁报告。\n" +
    "撤离前负责掩护后勤舰离场，最后一轮交火中损失舰船。舰队出勤可按当晚的集结记录核对。";
  const detail = {
    ...lossItem.detail,
    evidence: extra,
    valuation: { ...lossItem.detail.valuation, reason: "市场估价服务暂不可用" },
  };
  await page.route("**/api/v1/welfare/cases/9", route =>
    route.fulfill({ json: { data: { item: { ...lossItem, detail }, history: [
      { action: "apply", note: detail.description, created_at: lossItem.created_at },
    ] } } }),
  );
  await page.goto("/approvals?source=welfare&id=9");
  const dialog = page.getByRole("dialog");
  const steps = dialog.locator(".rv-steps li");
  await expect(steps.locator(":scope > span")).toHaveText(["待审核", "补充说明", "提交申请"]);
  const supplement = steps.nth(1);
  const submission = steps.nth(2);
  await expect(dialog.locator(".rv-summary .case-review-note, .rv-tabs .case-review-note")).toHaveCount(0);
  await dialog.locator(".rv-steps").scrollIntoViewIfNeeded();
  await expect(submission.getByText("主动 PVP 损失")).toBeInViewport();
  await expect(submission).not.toContainText("补充说明");
  await expect(submission.locator("time")).toHaveAttribute("datetime", lossItem.created_at);
  await expect(supplement.locator("time")).toHaveAttribute("datetime", lossItem.created_at);
  const more = supplement.getByRole("button", { name: "显示更多 · 补充说明" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  const text = supplement.locator(".case-note-body");
  const height = await text.evaluate(node => node.clientHeight);
  const panel = dialog.getByRole("tabpanel");
  const initialPanel = await panel.boundingBox();
  await more.click();
  await expect(text).toHaveText(extra);
  await expect.poll(() => text.evaluate(node => node.clientHeight)).toBeGreaterThan(height);
  await expect(dialog.getByRole("button", { name: "批准", exact: true })).toBeInViewport();
  if (info.project.name === "desktop") expect(await panel.boundingBox()).toEqual(initialPanel);
  await supplement.getByRole("button", { name: "收起 · 补充说明" }).click();
  await dialog.getByRole("tab", { name: "核价明细" }).click();
  await expect(dialog.getByRole("tabpanel")).toContainText("53,526,666.51 ISK");
  await expect(dialog).not.toContainText("市场估价服务暂不可用");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.getByRole("button", { name: "批准", exact: true })).toBeInViewport();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole("tab", { name: "击毁报告" }).click();
  await expect(dialog.getByText("主动 PVP 损失")).toHaveCount(1);
  await dialog.locator(".rv-steps").scrollIntoViewIfNeeded();
  await expect(supplement).toBeInViewport();
  await expect(submission).toBeInViewport();
  await dialog.screenshot({ path: info.outputPath("history-notes.png"), scale: "css" });
  expect(writes).toHaveLength(0);
});

test("补损审批保留核损金额，在战报、核价和击毁报告之间切换", async ({ page }, info) => {
  const { writes } = await setup(page, { loss: true });
  await page.goto("/approvals");
  await expect(page.getByRole("row").filter({ hasText: "#9" })).toContainText("核价金额 · 53,526,666.51 ISK");
  await page.goto("/approvals?source=welfare&id=9");
  const dialog = page.getByRole("dialog");
  const overview = dialog.getByRole("region", { name: "补损审查要点" });
  await expect(overview).toContainText("厄里斯级");
  await expect(dialog.locator(".rv-recipient dt")).toHaveText("接收角色");
  await expect(dialog.locator(".rv-recipient dd")).toHaveText("Loss Pilot");
  await expect(overview).toContainText("J1-KJP");
  await expect(overview).toContainText("53,526,666.51 ISK");
  await expect(overview.locator(".rv-amount")).toContainText("42,821,333.2 ISK");
  const battle = dialog.getByRole("tab", { name: "战报摘要" });
  const report = dialog.getByRole("tab", { name: "击毁报告" });
  await expect(battle).toHaveAttribute("aria-selected", "true");
  await dialog.getByRole("tab", { name: "核价明细" }).click();
  await expect(dialog.getByRole("tabpanel")).toContainText("53,526,666.51 ISK");
  await expect(dialog.getByRole("button", { name: "重新核价" })).toBeVisible();
  await report.click();
  const equipment = dialog.getByRole("tabpanel", { name: "击毁报告" });
  await expect(equipment).toBeVisible();
  await expect(equipment.getByRole("table", { name: "装备与货物" })).toContainText("三钛合金");
  await expect(equipment).toContainText("三钛合金");
  await expect(equipment).toContainText("参与者 (2)");
  await expect(equipment).toContainText("承受伤害 66,387");
  await expect(equipment).toContainText("Attacker One");
  await expect(equipment).toContainText("Test Corporation · Test Alliance");
  await expect(equipment).toContainText("最后一击");
  await battle.click();
  await expect(equipment).not.toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "处理说明" })).toHaveValue("");
  expect(writes).toHaveLength(0);
  mkdirSync("../docs/ui/reviews/approval", { recursive: true });
  await page.screenshot({
    path: `../docs/ui/reviews/approval/loss-review-${info.project.name}.png`,
    fullPage: true,
  });
  await report.click();
  await expect(equipment).toBeVisible();
  await expect(equipment).toContainText("三钛合金");
  await page.screenshot({
    path: `../docs/ui/reviews/approval/loss-km-${info.project.name}.png`,
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.getByRole("button", { name: "批准", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    action: "approve", id: "9", version: "2", note: "已批准",
    manual_pricing: false, loss_policy_version: "1", detail: { base_minor: 5352666651 },
  });
});
test("大量 KM 参与者分批展开并保留最后一击", async ({ page }) => {
  await setup(page, { loss: true, manyAttackers: true });
  await page.goto("/approvals?source=welfare&id=9");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "击毁报告" }).click();
  const support = dialog.getByRole("tabpanel", { name: "击毁报告" });
  await expect(support).toBeVisible();
  await expect(support).toContainText("参与者 (51)");
  await expect(support.locator(".welfare-km-attacker")).toHaveCount(5);
  await expect(support).toContainText("Attacker 51");
  await expect(support.getByText("Attacker 25", { exact: true })).toHaveCount(0);
  await support.getByRole("button", { name: /显示更多/ }).click();
  await expect(support.locator(".welfare-km-attacker")).toHaveCount(25);
  await support.getByRole("button", { name: /显示更多/ }).click();
  await expect(support.locator(".welfare-km-attacker")).toHaveCount(45);
  await support.getByRole("button", { name: /显示更多/ }).click();
  await expect(support.locator(".welfare-km-attacker")).toHaveCount(51);
  await support.getByRole("button", { name: "收起" }).click();
  await expect(support.locator(".welfare-km-attacker")).toHaveCount(5);
});
test("兑换取消审核需要理由和未交付确认", async ({ page }) => {
  const { writes } = await setup(page);
  await page.goto("/approvals?source=exchange&id=8");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".rv-recipient dt")).toHaveText("接收角色");
  await expect(dialog.locator(".rv-recipient dd")).toHaveText("Recipient");
  await dialog.getByRole("button", { name: "同意取消", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  const submit = dialog.getByRole("button", { name: /确认取消/ });
  await expect(submit).toBeDisabled();
  await dialog.getByRole("textbox").fill("游戏中核对未发放");
  await dialog.getByRole("checkbox").check();
  await submit.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    state: "cancelled",
    version: "2",
    undelivered_confirmed: true,
  });
});
test("误驳回的兑换取消审批可退回待审", async ({ page }) => {
  const { writes } = await setup(page);
  const pending = { ...order, state: "pending" };
  const reviewed = { ...rows.find((row) => row.source === "exchange")!, state: "pending", action: "pending", actions: ["revert_cancel_review"], payload: pending };
  await page.route("**/api/v1/approval/items/exchange/8", (route) => route.fulfill({json: {data: reviewed}}));
  await page.goto("/approvals?source=exchange&id=8");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", {name: "回退审批", exact: true}).click();
  await dialog.getByRole("textbox", {name: "回退原因"}).fill("误驳回");
  await dialog.getByRole("button", {name: "确认回退"}).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({state: "revert_cancel_review", version: "2", note: "误驳回"});
});
test("普通成员没有入口，不查询管理列表", async ({ page }) => {
  const { reads } = await setup(page, { allowed: false });
  await page.goto("/approvals");
  await expect(page.getByRole("alert")).toContainText("无权访问审批中心");
  await expect(
    page.getByRole("link", { name: "审批中心", exact: true }),
  ).toHaveCount(0);
  expect(reads.some((p) => p.startsWith("/api/v1/approval/items"))).toBe(false);
});
test("来源失败不显示零计数也不越过失败来源翻页", async ({ page }) => {
  await setup(page, { partial: true });
  await page.goto("/approvals");
  await expect(page.getByRole("alert")).toContainText("部分来源不可用");
  await expect(page.getByRole("button", { name: "下一页" })).toBeDisabled();
  await expect(
    page.getByRole("navigation", { name: "审批视图" }),
  ).toContainText("—");
});
test("原福利页收敛管理记录，保留配置", async ({ page }) => {
  const { reads } = await setup(page);
  await page.goto("/welfare");
  await expect(
    page.getByRole("heading", { name: "军团福利", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "申请范围" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "补损设置" })).toBeVisible();
  expect(
    reads
      .filter((p) => p.startsWith("/api/v1/welfare/cases?"))
      .every((p) => !p.includes("all=true")),
  ).toBe(true);
});
test("分页和详情关闭保留筛选", async ({ page }) => {
  await setup(page);
  await page.goto("/approvals?kind=growth");
  await page.getByRole("button", { name: "查看 成长福利 #7" }).click();
  await page
    .getByRole("dialog")
    .locator(".ui-modal-header")
    .getByRole("button", { name: "关闭", exact: true })
    .click();
  expect(new URL(page.url()).searchParams.get("kind")).toBe("growth");
  await page.getByRole("button", { name: "下一页" }).click();
  await expect(page.getByText("暂无符合条件的记录")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("cursor")).toBe("page-2");
});

test("有福利管理权限的非站点管理员可见入口", async ({ page }) => {
  await setup(page);
  await page.route("**/api/v1/access/me", (r) =>
    r.fulfill({
      json: {
        data: {
          administrator: false,
          can_manage: false,
          can_manage_sync: false,
          site_roles: [],
          characters: [],
        },
      },
    }),
  );
  await page.goto("/approvals");
  await expect(
    page.getByRole("heading", { name: "审批中心", exact: true }),
  ).toBeVisible();
  // Mobile navigation is collapsed, but the same authorized link is present.
  await expect(
    page.getByRole("link", {
      name: "审批中心",
      exact: true,
      includeHidden: true,
    }),
  ).toHaveCount(1);
});

test("原兑换页面只有个人记录与中心链接", async ({ page }) => {
  const { reads } = await setup(page);
  await page.goto("/exchange");
  await expect(
    page.getByRole("heading", { name: "兑换记录", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "兑换记录范围" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "同意取消", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "合同信息", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "前往审批中心", exact: true }),
  ).toBeVisible();
  expect(
    reads
      .filter((p) => p.startsWith("/api/v1/exchange/rewards/orders?"))
      .every((p) => !p.includes("all=true")),
  ).toBe(true);
});

for (const language of ["zh-CN", "en"]) {
  for (const [deliveryStatus, chinese, english, contractID, view] of [
    ["waiting_contract", "等待合同", "Waiting for contract", undefined, "fulfillment"],
    ["contract_deleted", "合同已删除", "Contract deleted", 237156587, "fulfillment"],
    ["awaiting_acceptance", "等待领取合同", "Awaiting contract acceptance", 236787534, "history"],
    ["multiple_contracts", "合同重复", "Duplicate contracts", undefined, "fulfillment"],
  ] as const) {
    test(`batch progress ${deliveryStatus} ${language}`, async ({ page }, info) => {
      await setup(page, { language });
      await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } } }));
      const batch = { id: "14", request_key: admin, actor_id: admin, note: "", state: "pending", total_count: 3, completed_count: 0, failed_count: 0, created_at: "2026-10-13T00:00:00Z", next_run_at: "2026-10-18T00:00:00Z", version: "1", settlement_reference: "BATCH-20261013-000002", account_id: member, isk_minor: 19563315493, items: [], recipient_ids: [2117334386], recipient_names: ["zhuyuan"], delivery_status: deliveryStatus, contract_id: contractID };
      await page.route("**/api/v1/welfare/settlements**", route => {
        const url = new URL(route.request().url());
        return route.fulfill({ json: { data: url.pathname.endsWith("/14")
          ? { batch, items: [] } : url.search ? { resolved: true, items: [] } : { items: [batch] } } });
      });
      await page.goto(`/approvals?view=${view}`);
      const open = page.getByRole("button", { name: language === "en" ? "View batch settlement" : "查看批量结算", exact: true });
      await expect(open).toHaveCount(1);
      await open.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".approval-status")).toHaveText(language === "en" ? english : chinese);
      if (deliveryStatus === "multiple_contracts") {
        await expect(dialog).not.toContainText("请在游戏内核对使用同一结算编号的合同");
      }
      await expect(dialog.getByLabel(language === "en" ? "Payment amount / ISK" : "支付金额 / ISK", { exact: true })).toHaveValue("195633154");
      const label = language === "en" ? "In-game contract ID" : "游戏合同 ID";
      await expect(dialog.getByLabel(label, { exact: true })).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: language === "en" ? `Copy ${label}` : `复制 ${label}`, exact: true })).toHaveCount(0);
      if (contractID && deliveryStatus === "awaiting_acceptance") {
        await expect(dialog.getByText(String(contractID), { exact: true })).toBeVisible();
      }
      await page.screenshot({ path: info.outputPath(`${deliveryStatus}-${language}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
  for (const [format, reference, copied] of [
    ["short", "BATCH-20261018-000001", "BATCH-20261018-000001"],
    ["legacy", "BATCH-20260930-21DE0416-40ED-4E85-9424-5CB1E8687F39", "BATCH-20260930-21DE0416-40ED-4E85-9424-5CB1E8687F3"],
  ]) {
    test(`contract title copy ${format} ${language}`, async ({ page }, info) => {
      await setup(page, { language });
      await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } } }));
      const batch = { id: "1", request_key: admin, actor_id: admin, note: "", state: "pending", total_count: 1, completed_count: 0, failed_count: 0, created_at: "2026-10-18T00:00:00Z", next_run_at: "2026-10-18T00:00:00Z", version: "1", settlement_reference: reference, account_id: member, isk_minor: 10000, items: [], recipient_ids: ["123"], recipient_names: ["Main Pilot"] };
      const duplicate_check = { state: "clear", candidates: [], truncated: false };
      await page.route("**/api/v1/welfare/settlements**", route => {
        const url = new URL(route.request().url());
        return route.fulfill({ json: { data: url.pathname.endsWith("/1")
          ? { batch, items: [], duplicate_check } : url.search ? { resolved: true, items: [] } : { items: [batch] } } });
      });
      await page.goto("/approvals?view=fulfillment&batch=1");
      const dialog = page.getByRole("dialog");
      const label = language === "en" ? "Contract settlement ID" : "合同结算 ID";
      await expect(dialog.getByLabel(label, { exact: true })).toHaveValue(copied);
      await dialog.getByRole("button", { name: language === "en" ? `Copy ${label}` : `复制 ${label}`, exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-copied", copied);
      await expect(dialog.getByText(reference, { exact: true })).toBeVisible();
      await page.screenshot({ path: info.outputPath(`${format}-${language}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}
