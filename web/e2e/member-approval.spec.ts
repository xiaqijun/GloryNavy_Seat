import { expect, test, type Page, type Locator } from "@playwright/test";

const time = "2026-12-16T04:00:00Z";
const row = {
  source: "welfare",
  id: "152",
  version: "1",
  account_id: "tenant",
  corporation_id: "10",
  kind: "activity_supply",
  state: "submitted",
  status: "submitted",
  applicant: "北辰",
  recipient: "Pilot A",
  title: "后勤补给",
  reference: "WF-152",
  amount_minor: 18500000000,
  unit: "isk",
  time,
  action: "",
  actions: ["approve", "reject"],
  payload: {
    detail: {
      rewards: {
        coins_minor: 300,
        items: [{ type_id: "34", name: "三钛合金", quantity: 100 }],
      },
    },
  },
};
const batch = {
  id: "7",
  request_key: "qa-batch",
  actor_id: "admin",
  note: "",
  state: "processing",
  total_count: 4,
  completed_count: 3,
  failed_count: 0,
  delivery_status: "waiting_contract",
  created_at: time,
  next_run_at: time,
  version: "1",
  isk_minor: 2000000000,
  items: [{ type_id: "34", quantity: "100", name: "三钛合金" }],
  recipient_ids: ["105"],
  recipient_names: ["秋叶"],
  applicant: "清风",
  entries: [],
};

async function mockQueue(page: Page) {
  const pilot = { id: "10", name: "QA" };
  const writes: string[] = [];
  await page.route("https://images.evetech.net/**", (route) => route.abort());
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (request.method() !== "GET") {
      writes.push(pathname);
      return route.abort();
    }
    let data: unknown = {};
    if (pathname.endsWith("/modules")) {
      data = ["system", "identity", "access", "eve", "approval", "welfare"].map(
        (id) => ({ id, version: "0.1.0", api_version: 1 }),
      );
    } else if (pathname.endsWith("/identity/session")) {
      data = {
        authenticated: true,
        member_preview: true,
        session: {
          user_id: "admin",
          character: pilot,
          csrf_token: "test",
          expires_at: "2099-01-01T00:00:00Z",
        },
      };
    } else if (pathname.endsWith("/identity/characters")) {
      data = { characters: [{ ...pilot, status: "active", is_main: true }] };
    } else if (pathname.endsWith("/access/me")) {
      data = {
        administrator: true,
        can_manage: true,
        can_manage_sync: true,
        site_roles: [],
        characters: [],
      };
    } else if (pathname.endsWith("/approval/context")) {
      data = {
        allowed: true,
        sources: ["welfare"],
        corporations: [{ id: "10", name: "Glory Navy" }],
        people: searchParams.has("include_people") ? [{ id: "tenant", name: "北辰" }] : [],
        unavailable: [],
      };
    } else if (pathname.endsWith("/approval/items")) {
      const view = searchParams.get("view") || "pending";
      const first =
        view === "pending"
          ? row
          : {
              ...row,
              actions: [],
              state: view === "history" ? "fulfilled" : "approved",
              status: view === "exceptions" ? "mismatch" : "waiting_contract",
              action: view === "history" ? "delivery" : "",
            };
      const long = {
        ...first,
        id: "153",
        applicant: "Long Pilot Name ".repeat(8),
        title: "物资申请".repeat(32),
        account_id: "other",
      };
      const items = searchParams.get("cursor") ? [long] : [first, long];
      data = {
        items,
        counts: { pending: 3, fulfillment: 2, exceptions: 2, history: 2 },
        next_cursor: items.length === 1 ? "" : "next",
        unavailable: [],
      };
    } else if (pathname.endsWith("/welfare/settlements")) {
      data = searchParams.size ? { resolved: true, items: [] } : { items: [batch] };
    } else if (pathname.endsWith("/welfare/settlements/7")) {
      data = { batch, items: [] };
    } else if (pathname.endsWith("/approval/items/welfare/152")) {
      data = { ...row, applicant: "", detail_kind: "preview" };
    }
    return route.fulfill({ json: { data } });
  });
  return writes;
}

// Count text positions. A fixed-height row can conceal two lines, and comparing
// only the row height would then mask a regression.
async function expectSingleLine(fields: Locator) {
  expect(await fields.count()).toBeGreaterThan(0);
  const wrapped = await fields.evaluateAll((nodes) =>
    nodes.flatMap((cell) => {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      const centers: number[] = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width && rect.height > 1)
            centers.push(rect.top + rect.height / 2);
        }
      }
      return centers.length && Math.max(...centers) - Math.min(...centers) > 5
        ? [cell.textContent?.slice(0, 55)]
        : [];
    }),
  );
  expect(wrapped).toEqual([]);
}
test("approval cells keep a single line across views and layouts without losing row actions", async ({
  page,
  hasTouch,
}) => {
  const writes = await mockQueue(page);
  const wide = { width: 1920, height: 1080 },
    phone = { width: 390, height: 844 };
  await page.setViewportSize(hasTouch ? phone : wide);
  await page.goto("/member.html?lang=zh-CN#/approvals?view=pending");
  const list = page.locator(".approval-table-wrap");
  const first = list.locator('[data-row-key="welfare:152"]');
  const second = list.locator('[data-row-key="welfare:153"]');
  const cells = list.locator(
    "tbody tr[data-row-key] td, .op-approval-row > div",
  );
  const applicant = first.locator(".approval-applicant, .op-applicant");
  await expect(applicant).toHaveText("北辰");
  await expect(applicant.locator("strong")).toHaveAttribute("title", "北辰");
  await expect(first).not.toContainText("Pilot A");
  await first.locator(".op-record-title").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".rv-applicant")).toContainText("北辰");
  await expect(dialog.getByText("接收角色", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Pilot A", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(first.locator(".approval-value")).toHaveAttribute(
    "title",
    /185,000,000 ISK.*3 果壳币.*三钛合金/,
  );
  await expect(second.locator(".op-record-title")).toHaveAttribute(
    "title",
    /#153.*物资申请/,
  );
  await expectSingleLine(cells);
  if (!hasTouch) {
    await expect(list.getByRole("columnheader")).toHaveText([
      "申请内容",
      "申请人",
      "金额 / 物品",
      "提交时间",
      "状态",
      "操作",
    ]);
    expect((await first.boundingBox())!.height).toBe(60);
    await expect(
      page.getByRole("combobox", { name: "业务类型" }),
    ).toBeVisible();
    await expect(first.locator(".op-request-action")).toHaveText("审批");
    await page.setViewportSize({ width: 1536, height: 720 });
    await expectSingleLine(cells);
    await list.locator('[data-grid-sort="time"]').click();
    await expect(page).toHaveURL(/sort=time_desc/);
    await expect(list.locator('th[aria-sort="descending"]')).toHaveText(
      "提交时间",
    );
  }
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(first).toHaveCount(0);
  await page.getByRole("button", { name: "返回首页", exact: true }).click();
  await expect(first).toBeVisible();
  for (const [view, label] of [
    ["exceptions", "合同内容不符"],
    ["history", "系统核验"],
    ["fulfillment", "等待合同同步"],
  ]) {
    await page
      .locator(".approval-tabs button")
      .nth(["pending", "fulfillment", "exceptions", "history"].indexOf(view))
      .click();
    await expect(first.locator(".op-request-status")).toContainText(label);
    await expect(applicant).toHaveText("北辰");
    await expect(first).not.toContainText("Pilot A");
    await expectSingleLine(cells);
  }
  const combined = list.locator('[data-row-key="batch:7"]');
  await expect(combined).toContainText("3/4");
  await expect(combined.locator(".approval-applicant, .op-applicant")).toHaveText("清风");
  await expect(combined).not.toContainText("秋叶");
  await expect(combined.locator(".approval-value")).toContainText("物品 1 类");
  await expect(combined.getByRole("checkbox")).toHaveCount(0);
  await first.getByRole("checkbox").check();
  await expect(second.getByRole("checkbox")).toBeDisabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize(hasTouch ? { width: 320, height: 710 } : phone);
  await expect(list.getByRole("list")).toBeVisible();
  await expect(first.getByRole("checkbox")).toBeChecked();
  await expectSingleLine(cells);
  await first.getByRole("checkbox").uncheck();
  await expect(second.getByRole("checkbox")).toBeEnabled();
  await combined.locator(".op-record-title").click();
  await expect(page).toHaveURL(/batch=7/);
  await expect(dialog.getByLabel("合同接收角色", { exact: true })).toHaveValue("秋叶");
  expect(writes).toEqual([]);
});

test("approval filters discard cached names on failure and reload without clearing the query", async ({ page, hasTouch }) => {
  const writes = await mockQueue(page);
  let name = "旧申请人";
  await page.route("**/approval/context?include_people=true", (route) =>
    name ? route.fulfill({ json: { data: {
      allowed: true, sources: ["welfare"], corporations: [{ id: "10", name: "Glory Navy" }],
      people: [{ id: "person", name }], unavailable: [],
    } } }) : route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Forbidden" } } }),
  );
  await page.goto("/member.html?lang=zh-CN#/approvals?view=pending&q=152");
  const open = page.getByRole("button", { name: "筛选", exact: true });
  const panel = page.getByRole("dialog", { name: hasTouch ? "筛选与排序" : "更多筛选" });
  const close = panel.getByRole("button", { name: hasTouch ? /查看结果/ : "完成" });
  const option = (label: string) => hasTouch
    ? panel.getByRole("button", { name: label, exact: true })
    : page.getByRole("option", { name: label, exact: true });
  const showNames = async () => {
    if (!hasTouch) await panel.getByRole("combobox", { name: "申请人", exact: true }).click();
  };
  await open.click();
  await showNames();
  await expect(option(name)).toBeVisible();
  if (!hasTouch) await page.keyboard.press("Escape");
  await close.click();
  name = "";
  await open.click();
  await expect(panel.getByText("申请人筛选暂不可用")).toBeVisible();
  await showNames();
  await expect(option("旧申请人")).toHaveCount(0);
  if (!hasTouch) await page.keyboard.press("Escape");
  name = "新申请人";
  await panel.locator(".approval-refresh").click();
  await showNames();
  await expect(option(name)).toBeVisible();
  await expect(page).toHaveURL(/q=152/);
  expect(writes).toEqual([]);
});

test("approval filters stay anchored and keep server filtering in sync", async ({
  page,
  hasTouch,
}) => {
  const writes = await mockQueue(page);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/approval/")) requests.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(
    hasTouch ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
  );
  await page.goto(
    "/member.html?lang=zh-CN#/approvals?view=pending&q=152&cursor=next",
  );
  const list = page.locator(".approval-table-wrap");
  await expect(list.locator('[data-row-key="welfare:153"]')).toBeVisible();
  expect(requests.some((url) => url.includes("include_people=true"))).toBe(
    false,
  );
  const before = await list.boundingBox();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const trigger = button("筛选");
  const panel = page.getByRole("dialog", {
    name: hasTouch ? "筛选与排序" : "更多筛选",
  });
  const choose = async (label: string, value: string) => {
    if (hasTouch) {
      await panel
        .getByRole("group", { name: label, exact: true })
        .getByRole("button", { name: value, exact: true })
        .click();
    } else {
      await panel.getByRole("combobox", { name: label, exact: true }).click();
      await page.getByRole("option", { name: value, exact: true }).click();
    }
  };
  await trigger.click();
  await expect(panel).toBeVisible();
  await expect
    .poll(() => requests.some((url) => url.includes("include_people=true")))
    .toBe(true);
  if (hasTouch) {
    await expect(button("列表密度")).toHaveCount(0);
    await expect(
      panel.getByRole("button", { name: /查看结果/ }),
    ).toBeInViewport();
    await choose("业务类型", "活动福利");
    await expect(page).toHaveURL(/kind=activity/);
    await choose("排序方式", "编号降序");
    await expect(page).toHaveURL(/sort=id_desc/);
  } else {
    const pop = page.locator(".op-filter-popover");
    const anchor = (await trigger.boundingBox())!;
    const box = (await pop.boundingBox())!;
    expect(anchor.width).toBe(44);
    expect(box.width).toBe(276);
    expect(box.x + box.width).toBeCloseTo(anchor.x + anchor.width, 0);
    expect(box.y - anchor.y - anchor.height).toBeCloseTo(4, 0);
    expect((await list.boundingBox())!.y).toEqual(before!.y);
    await panel.getByRole("combobox", { name: "申请人" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(panel).toBeVisible();
  }
  await choose("申请人", "北辰");
  await expect(page).toHaveURL(/account=tenant/);
  await expect(page).not.toHaveURL(/cursor=/);
  await choose("待办类型", "待补充");
  await expect(page).toHaveURL(/view=information/);
  await choose("军团", "Glory Navy");
  await expect(page).toHaveURL(/corporation=10/);
  await choose("日期", "近 3 天");
  await expect(page).toHaveURL(/until=/);
  const query = new URLSearchParams(new URL(page.url()).hash.split("?")[1]);
  expect(Date.parse(query.get("until")!) - Date.parse(query.get("from")!)).toBe(
    3 * 86400000,
  );
  expect(query.get("from")).toMatch(/T00:00:00Z$/);
  await choose("日期", "自定义");
  const from = panel.getByLabel("起始日期（UTC）");
  const until = panel.getByLabel("截止日期（UTC，不含）");
  await from.fill("2026-01-01");
  await expect(page).toHaveURL(/from=2026-01-01/);
  await expect(from).toHaveValue("2026-01-01");
  // The hash changes before React applies the new exclusive date bounds.
  await expect(until).toHaveAttribute("min", "2026-01-02");
  await until.fill("2026-01-10");
  await expect(page).toHaveURL(/until=2026-01-10/);
  await expect(until).toHaveValue("2026-01-10");
  await expect(from).toHaveAttribute("max", "2026-01-09");
  await panel
    .getByRole("button", { name: hasTouch ? /查看结果/ : "完成" })
    .click();
  await expect(panel).not.toBeVisible();
  await expect(trigger).toHaveAttribute("data-filtered", "true");
  await expect(trigger).toHaveCSS("width", "44px");
  await trigger.click();
  await panel
    .getByRole("button", { name: hasTouch ? "重置" : "重置筛选", exact: true })
    .click();
  await expect(page).toHaveURL(/view=pending&q=152$/);
  await page.keyboard.press("Escape");
  await expect(panel).not.toBeVisible();
  await expect(trigger).not.toHaveAttribute("data-filtered");
  await button("全部重置").click();
  await expect(page).toHaveURL(/view=pending$/);
  await expect(button("全部重置")).toHaveCount(0);
  await page.locator(".approval-tabs button").last().click();
  await expect(page).toHaveURL(/view=history/);
  if (!hasTouch) await page.setViewportSize({ width: 1180, height: 660 });
  await trigger.click();
  await choose("日期", "自定义");
  const box = (await panel.boundingBox())!;
  const mine = panel.getByRole("checkbox", { name: "我处理的" });
  await mine.click();
  await expect(mine).toBeChecked();
  await expect(page).toHaveURL(/mine=true/);
  expect((await panel.boundingBox())!.x).toEqual(box.x);
  await expect(panel).toBeInViewport({ ratio: 0.99 });
  expect(writes).toEqual([]);
});

test("approval density changes only desktop rows and leaves selections and paging intact", async ({
  page,
  hasTouch,
}) => {
  const writes = await mockQueue(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.emulateMedia({
    reducedMotion: hasTouch ? "no-preference" : "reduce",
  });
  await page.goto(
    "/member.html?lang=zh-CN#/approvals?view=fulfillment&cursor=next",
  );
  const list = page.locator(".approval-table-wrap");
  const item = list.locator('[data-row-key="welfare:153"]');
  const checkbox = item.getByRole("checkbox");
  await checkbox.check();
  const initial = page.url();
  const density = page.getByRole("button", { name: "列表密度" });
  const menu = page.locator(".op-density-menu");
  const top = (await list.boundingBox())!.y;
  for (const [name, height] of [
    ["紧凑", 56],
    ["舒展", 64],
    ["标准", 60],
  ] as const) {
    if (height === 56 && !hasTouch) {
      await density.press("Enter");
      await expect(menu.getByRole("menuitem", { name })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(density).toBeFocused();
    } else {
      await density.click();
      await menu.getByText(name, { exact: true }).click();
    }
    await expect(menu).not.toBeVisible();
    await expect(density).toHaveAttribute("title", "列表密度 · " + name);
    await expect
      .poll(async () => (await item.boundingBox())!.height)
      .toEqual(height);
    await expect(item.locator(".op-request-mark")).toHaveCSS(
      "width",
      height / 2 + 4 + "px",
    );
    expect((await list.boundingBox())!.y).toEqual(top);
    await expect(checkbox).toBeChecked();
    await expect(page).toHaveURL(initial);
    await expectSingleLine(item.locator("td"));
  }
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect.poll(async () => (await item.boundingBox())!.height).toEqual(72);
  await page.setViewportSize({ width: 3840, height: 2160 });
  await expect.poll(async () => (await item.boundingBox())!.height).toEqual(91);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(density).not.toBeVisible();
  await expect(checkbox).toBeChecked();
  expect(writes).toEqual([]);
});

test("loan details resolve the receiving character without filling missing nicknames", async ({
  page,
}) => {
  const writes = await mockQueue(page);
  const loan = {
    ...row,
    source: "loan",
    kind: "loan",
    title: "军团资金池",
    reference: "LN-152",
    applicant: "",
    recipient: "7845123",
    payload: {
      id: row.id,
      public_id: "LN-152",
      version: Number(row.version),
      borrower_account_id: row.account_id,
      pool_name: "军团资金池",
      borrower_character_id: "7845123",
      principal_minor: row.amount_minor,
      total_due_minor: row.amount_minor,
      installment_count: 1,
      interval_days: 30,
      state: "submitted",
    },
  };
  await page.route("**/api/v1/approval/items?**", (route) =>
    route.fulfill({
      json: {
        data: {
          items: [loan],
          counts: { pending: 1 },
          next_cursor: "",
          unavailable: [],
        },
      },
    }),
  );
  await page.route("**/api/v1/approval/items/loan/152", (route) =>
    route.fulfill({ json: { data: loan } }),
  );
  await page.route("**/api/v1/loan/cases/152", (route) =>
    route.fulfill({
      json: {
        data: {
          case: loan.payload,
          borrower_character_name: "Loan Pilot",
          guarantees: [],
          collateral: [],
          installments: [],
          repayment_risk: { status: "adequate" },
        },
      },
    }),
  );
  await page.goto("/member.html?lang=zh-CN#/approvals?view=pending");
  const line = page.locator('[data-row-key="loan:152"]');
  await expect(line.locator(".approval-applicant, .op-applicant")).toHaveText("—");
  await expect(line).not.toContainText(loan.recipient);
  await line.locator(".op-record-title").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("接收角色", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Loan Pilot", { exact: true })).toBeVisible();
  await expect(dialog.locator(".rv-applicant")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("activity review submits once in place, preserves details on failure and retries with the same key", async ({
  page,
  hasTouch,
}) => {
  const writes = await mockQueue(page);
  const recipient = "LongRecipientNameWithoutSpaces".repeat(2);
  const items = Array.from({ length: 24 }, (_, index) => ({
    type_id: String(34 + index),
    name: "后勤补给物品" + (index + 1),
    quantity: index + 100,
  }));
  const item = {
    ...row,
    kind: "activity_1",
    award_minor: 0,
    created_at: time,
    updated_at: time,
    detail: {
      character_name: recipient,
      character_id: "113",
      ship_type_id: "0",
      description: "集结物资",
      evidence: "",
      rule: { project_name: row.title },
      rewards: { items, fittings: [], isk_minor: 0, coins_minor: 100 },
    },
  };
  const entry = { ...row, kind: item.kind, payload: item };
  await page.route("**/api/v1/approval/items?**", (route) =>
    route.fulfill({
      json: {
        data: {
          items: [entry, { ...entry, id: "153" }],
          counts: { pending: 2 },
          next_cursor: "",
          unavailable: [],
        },
      },
    }),
  );
  await page.route("**/api/v1/approval/items/welfare/152", (route) =>
    route.fulfill({ json: { data: entry } }),
  );
  await page.route("**/api/v1/welfare/context?**", (route) =>
    route.fulfill({
      json: {
        data: {
          administrator: true,
          corporations: [
            { id: "10", name: "Glory Navy", can_manage: true, can_compensate: true },
          ],
          characters: [],
          policies: [],
        },
      },
    }),
  );
  await page.route("**/api/v1/welfare/cases/152", (route) =>
    route.fulfill({ json: { data: { item, history: [] } } }),
  );
  await page.setViewportSize(
    hasTouch ? { width: 360, height: 760 } : { width: 1536, height: 730 },
  );
  await page.goto("/member.html?lang=zh-CN#/approvals?view=pending&source=welfare&id=152");
  const dialog = page.getByRole("dialog");
  const body = dialog.locator(".ui-modal-body");
  const approve = dialog.getByRole("button", { name: "批准", exact: true });
  const pager = dialog.getByRole("button", { name: "下一份申请" });
  await expect(dialog.locator(".rv-applicant dd")).toHaveText(row.applicant);
  await expect(dialog.locator(".rv-recipient dd")).toHaveText(recipient);
  await expect(dialog.locator(".rv-identity time")).toHaveAttribute("datetime", time);
  await expect(pager).toBeEnabled();
  await expect(approve).toBeInViewport({ ratio: 1 });
  await expect(body.getByText("后勤补给物品24", { exact: true })).toBeAttached();
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await body.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(approve).toBeInViewport({ ratio: 1 });
  const commands: { request_key: string; note: string }[] = [];
  let refreshed = 0;
  await page.route("**/api/v1/approval/sources/welfare/refresh", (route) => {
    refreshed++;
    return route.fulfill({ json: { data: {} } });
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/welfare/commands", async (route) => {
    commands.push(route.request().postDataJSON());
    if (commands.length === 1) {
      await gate;
      return route.fulfill({ status: 503, json: { error: { message: "提交暂时失败" } } });
    }
    return route.fulfill({ json: { data: { saved: true } } });
  });
  const note = dialog.getByRole("textbox", { name: "处理说明" });
  await note.fill("核对材料");
  await body.evaluate((el) => { el.scrollTop = 0; });
  await expect(approve).toBeEnabled();
  await approve.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect.poll(() => commands.length).toBe(1);
  await expect(pager).toBeDisabled();
  await expect(dialog.locator('[data-action="approve"]')).toBeDisabled();
  await expect(note).toBeDisabled();
  release();
  await expect(dialog.getByText("提交暂时失败")).toBeInViewport({ ratio: 1 });
  await expect(dialog).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "确认", exact: true })).toHaveCount(0);
  await expect(dialog.locator(".rv-recipient dd")).toHaveText(recipient);
  await expect(note).toHaveValue("核对材料");
  await expect(pager).toBeEnabled();
  expect(writes).toEqual([]);
  expect(refreshed).toBe(0);
  await approve.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => refreshed).toBe(1);
  expect(commands).toHaveLength(2);
  expect(commands[0]).toMatchObject({ action: "approve", id: "152", note: "核对材料" });
  expect(commands[0].request_key).toBeTruthy();
  expect(commands[1]).toEqual(commands[0]);
});

test("exchange fulfillment opens from a queue summary with null contracts before detail arrives", async ({ page }) => {
  const writes = await mockQueue(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const reference = "EX-20261223-000007";
  const order = {
    id: "7", version: "1", name: "舰队补给", type_id: "34", quantity: 2,
    recipient_id: "105", recipient_name: "Pilot A", coins_minor: 2500, isk_per_coin: 1,
    isk_value: 25, state: "pending", note: "", reference, created_at: time,
    delivery: { status: "waiting_contract", checked_at: null, contracts: null },
  };
  const entry = {
    ...row, source: "exchange", detail_kind: "exchange", kind: "exchange", id: order.id,
    title: order.name, reference, status: order.delivery.status, state: order.state,
    amount_minor: order.coins_minor, unit: "coins", actions: [], payload: order,
  };
  await page.route("**/api/v1/approval/items?**", route => route.fulfill({
    json: { data: { items: [entry], counts: { fulfillment: 1 }, next_cursor: "", unavailable: [] } },
  }));
  await page.route("**/api/v1/exchange/rewards/orders/7/handoff", route => route.fulfill({
    json: { data: { ...order, started: true } },
  }));
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/approval/items/exchange/7", async route => {
    await pending;
    const delivery = { status: "awaiting_acceptance", checked_at: time, contracts: [{ id: "817", status: "outstanding" }] };
    await route.fulfill({ json: { data: { ...entry, status: delivery.status, payload: { ...order, delivery } } } });
  });
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
  const delivery = page.getByRole("dialog").locator(".exchange-delivery-info");
  try {
    await page.locator('[data-row-key="exchange:7"] .op-record-title').click();
    await expect(delivery).toContainText("等待交付合同");
    await expect(delivery).toContainText(reference);
  } finally {
    release();
  }
  await expect(delivery).toContainText("#817");
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
});

test("approval permissions recheck exchange copy if a contract appears with no order version change", async ({ page }) => {
  const writes = await mockQueue(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } },
  }));
  const order = {
    id: "8", version: "1", name: "舰队补给", type_id: "34", quantity: 2,
    recipient_id: "105", recipient_name: "Pilot A", coins_minor: 2500, isk_per_coin: 1,
    isk_value: 25, state: "pending", note: "", reference: "EX-20261228-000008", created_at: time,
    delivery: { status: "waiting_contract", checked_at: null, contracts: [] },
  };
  const entry = {
    ...row, source: "exchange", detail_kind: "exchange", kind: "exchange", id: order.id,
    title: order.name, reference: order.reference, status: order.delivery.status, state: order.state,
    amount_minor: order.coins_minor, unit: "coins", actions: [], payload: order,
  };
  await page.route("**/api/v1/approval/items?**", route => route.fulfill({
    json: { data: { items: [entry], counts: { fulfillment: 1 }, next_cursor: "", unavailable: [] } },
  }));
  await page.route("**/api/v1/approval/items/exchange/8", route => route.fulfill({ json: { data: entry } }));
  const handoff = { ...order, started: true, can_start: true, amount: "123" };
  await page.route("**/api/v1/exchange/rewards/orders/8/handoff", route => {
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ json: { data: handoff } });
  });
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
  await page.locator('[data-row-key="exchange:8"] .op-record-title').click();
  const dialog = page.getByRole("dialog").last();
  const copied = () => page.evaluate(() => document.documentElement.dataset.copied);
  await dialog.getByRole("button", { name: "复制接收角色", exact: true }).click();
  await expect.poll(copied).toBe("Pilot A");
  handoff.amount = "456";
  await dialog.getByRole("button", { name: "复制支付金额", exact: true }).click();
  await expect(dialog.getByLabel("支付金额 / ISK", { exact: true })).toHaveValue("456");
  expect(await copied()).toBe("Pilot A");
  handoff.can_start = false;
  await dialog.getByRole("button", { name: "复制合同结算 ID", exact: true }).click();
  await expect(dialog).toContainText("合同信息已变化，请重新核对");
  await expect(dialog.getByRole("button", { name: /复制接收角色|复制合同结算 ID|复制支付金额/ })).toHaveCount(0);
  expect(await copied()).toBe("Pilot A");
  expect(writes).toEqual([]);
});

test("approval permissions recheck welfare copy after a batch takes ownership without a case version change", async ({ page }) => {
  const writes = await mockQueue(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } },
  }));
  const item = {
    ...row, state: "approved", kind: "activity_1", award_minor: 0, created_at: time, updated_at: time,
    detail: {
      character_name: "Pilot A", character_id: "113", ship_type_id: "0", description: "集结物资",
      evidence: "", rule: { project_name: row.title }, rewards: { items: [{ type_id: "34", quantity: 2, name: "三钛合金" }], fittings: [], isk_minor: 0, coins_minor: 100 },
    },
  };
  const entry = { ...row, state: item.state, kind: item.kind, actions: ["handoff"], payload: item };
  await page.route("**/api/v1/access/me", route => route.fulfill({
    json: { data: { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] } },
  }));
  await page.route("**/api/v1/approval/items/welfare/152", route => {
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ json: { data: entry } });
  });
  await page.route("**/api/v1/welfare/context?**", route => route.fulfill({ json: { data: {
    administrator: false, corporations: [{ id: "10", name: "Glory Navy", can_manage: true, can_compensate: false }],
    characters: [], policies: [],
  } } }));
  await page.route("**/api/v1/welfare/cases/152", route => route.fulfill({ json: { data: { item, history: [] } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=history&source=welfare&id=152");
  const dialog = page.getByRole("dialog");
  const copied = () => page.evaluate(() => document.documentElement.dataset.copied);
  await dialog.getByRole("button", { name: "复制接收角色", exact: true }).click();
  await expect.poll(copied).toBe("Pilot A");
  entry.actions = [];
  const copy = dialog.getByRole("button", { name: "复制合同结算 ID", exact: true });
  await copy.click();
  await expect(copy).toHaveCount(0);
  expect(await copied()).toBe("Pilot A");
  expect(writes).toEqual([]);
});

test("approval permissions require fresh exchange handoff clearance before copying", async ({ page }) => {
  const writes = await mockQueue(page);
  const reference = "EX-20261228-000008";
  const order = {
    id: "8", version: "1", name: "舰队补给", type_id: "34", quantity: 2,
    recipient_id: "105", recipient_name: "Pilot A", coins_minor: 2500, isk_per_coin: 1,
    isk_value: 25, state: "pending", note: "", reference, created_at: time,
    delivery: { status: "waiting_contract", checked_at: null, contracts: [] },
  };
  const entry = {
    ...row, source: "exchange", detail_kind: "exchange", kind: "exchange", id: order.id,
    title: order.name, reference, status: order.delivery.status, state: order.state,
    amount_minor: order.coins_minor, unit: "coins", actions: [], payload: order,
  };
  await page.route("**/api/v1/approval/items?**", route => route.fulfill({
    json: { data: { items: [entry], counts: { fulfillment: 1 }, next_cursor: "", unavailable: [] } },
  }));
  await page.route("**/api/v1/approval/items/exchange/8", route => route.fulfill({ json: { data: entry } }));
  let permission: boolean | undefined;
  await page.route("**/api/v1/exchange/rewards/orders/8/handoff", route =>
    route.fulfill({ json: { data: { ...order, started: true, can_start: permission, amount: "123" } } }),
  );
  for (const allowed of [true, false, undefined]) {
    permission = allowed;
    await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
    await page.locator('[data-row-key="exchange:8"] .op-record-title').click();
    const dialog = page.getByRole("dialog").last();
    const copy = dialog.getByRole("button", { name: "复制合同结算 ID", exact: true });
    if (allowed) {
      await expect(copy).toBeEnabled();
      await expect(dialog.getByLabel("支付金额 / ISK", { exact: true })).toHaveValue("123");
    } else {
      await expect(dialog).toContainText("合同信息已变化，请重新核对");
      await expect(copy).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: /复制接收角色|复制支付金额|开始发放/ })).toHaveCount(0);
    }
    await page.goto("about:blank");
  }
  expect(writes).toEqual([]);
});

test("settlement details reuse only the matching batch nickname and keep the contract recipient separate", async ({
  page,
}) => {
  const writes = await mockQueue(page);
  await page.route("**/api/v1/welfare/settlements/7", (route) =>
    route.fulfill({
      json: { data: { batch: { ...batch, applicant: "" }, items: [] } },
    }),
  );
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&batch=7");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".rv-applicant dd")).toHaveText(batch.applicant);
  await expect(dialog.getByLabel("合同接收角色", { exact: true })).toHaveValue("秋叶");
  await expect(dialog.getByRole("progressbar")).toHaveAttribute("value", "3");
  await expect(dialog.getByRole("button", { name: "下一份申请" })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("merged contract checks distinguish missing evidence from sync and authorization failures", async ({ page, hasTouch }) => {
  const writes = await mockQueue(page);
  for (const [contract_check, text] of [
    ["not_found", "尚未找到合同"],
    ["sync_pending", "等待合同同步"],
    ["sync_error", "合同同步异常"],
    ["reauthorize", "授权已失效"],
  ]) {
    const current = { ...batch, state: "pending", contract_check, completed_count: 0, settlement_reference: "BATCH-20261226-000021" };
    await page.route("**/api/v1/welfare/settlements", route =>
      route.fulfill({ json: { data: { items: [current] } } }),
    );
    await page.route("**/api/v1/welfare/settlements/7", route =>
      route.fulfill({ json: { data: { batch: current, items: [] } } }),
    );
    await page.setViewportSize(hasTouch ? { width: contract_check === "reauthorize" ? 320 : 375, height: 812 } : { width: 1920, height: 1080 });
    await page.goto("/member.html?lang=zh-CN&test=" + contract_check + "#/approvals?view=fulfillment&batch=7");
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(".approval-status")).toHaveText(text);
    await expect(dialog.getByRole("progressbar")).toHaveAttribute("value", "0");
    await expect(dialog).not.toContainText("等待领取合同");
    if (contract_check === "reauthorize") await expect(dialog).toContainText("更新 EVE 授权");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
  }
  expect(writes).toEqual([]);
});

test("duplicate contracts keep the discrepancy and the related requests without a redundant prompt", async ({ page, hasTouch }, info) => {
  const writes = await mockQueue(page);
  const duplicate = { ...batch, account_id: row.account_id, delivery_status: "multiple_contracts", settlement_reference: "BATCH-20261223-000007" };
  const source = { id: "1", batch_id: "7", source: "welfare", source_id: "152", state: "pending", attempts: 0, created_at: time, updated_at: time };
  await page.route("**/api/v1/welfare/settlements/7", route =>
    route.fulfill({ json: { data: { batch: duplicate, items: [source] } } }),
  );
  await page.setViewportSize(hasTouch ? { width: 390, height: 844 } : { width: 1920, height: 1080 });
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&batch=7");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".approval-status")).toHaveText("合同重复");
  await expect(dialog).not.toContainText("请在游戏内核对使用同一结算编号的合同");
  await expect(dialog.getByLabel("合同结算 ID", { exact: true })).toHaveValue(duplicate.settlement_reference);
  await page.screenshot({ path: info.outputPath("duplicate-detail.png") });
  await dialog.getByRole("tab", { name: "发放清单" }).click();
  await expect(dialog.getByRole("tabpanel")).toContainText("三钛合金");
  await dialog.getByRole("tab", { name: "关联单据" }).click();
  await expect(dialog.getByRole("tabpanel")).toContainText("#152");
  await dialog.getByRole("tab", { name: "发放合同" }).click();
  await expect(dialog.locator(".approval-status")).toHaveText("合同重复");
  expect(writes).toEqual([]);
});

test("leaving loan reversal clears the reason and the undisbursed confirmation", async ({ page }) => {
  const writes = await mockQueue(page);
  const payload = {
    id: "156",
    public_id: "LN-156",
    version: Number(row.version),
    borrower_account_id: row.account_id,
    borrower_character_id: "7845123",
    state: "approved",
    pool_name: "军团资金池",
    principal_minor: 80000000000,
    interest_minor: 800000000,
    total_due_minor: 80800000000,
    installment_count: 1,
    interval_days: 30,
  };
  await page.route("**/api/v1/approval/items/loan/156", (route) =>
    route.fulfill({
      json: {
        data: {
          ...row,
          source: "loan",
          kind: "loan",
          id: payload.id,
          title: payload.pool_name,
          reference: payload.public_id,
          state: payload.state,
          actions: ["revert_review"],
          payload,
        },
      },
    }),
  );
  await page.route("**/api/v1/loan/cases/156", (route) =>
    route.fulfill({
      json: { data: { case: payload, collateral: [], guarantees: [], installments: [] } },
    }),
  );
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&source=loan&id=156");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".rv-loan-amounts")).toContainText("808,000,000");
  const revert = dialog.getByRole("button", { name: "回退审批", exact: true });
  const submit = dialog.getByRole("button", { name: "确认回退", exact: true });
  const note = dialog.getByRole("textbox", { name: "回退原因" });
  const check = dialog.getByRole("checkbox", { name: /未放款/ });
  await revert.click();
  await note.fill("录入错误");
  await expect(submit).toBeDisabled();
  await check.check();
  await expect(submit).toBeEnabled();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await revert.click();
  await expect(note).toHaveValue("");
  await expect(check).not.toBeChecked();
  await expect(submit).toBeDisabled();
  expect(writes).toEqual([]);
});

const pendingBatch = {
  ...batch, account_id: "tenant", state: "pending", total_count: 1, completed_count: 0, settlement_reference: "BATCH-20261226-000007",
};
const possibleContract = {
  contract_id: "237000001", recipient_id: "105", issuer_id: "106", issued_at: time,
  status: "finished", title: "", reward: "20000000", match: "total",
};
const suspectedPayment = { state: "suspected", candidates: [possibleContract], truncated: false };

test("approval permissions keep the operator's own merged payout read-only", async ({ page }) => {
  const writes = await mockQueue(page);
  const mine = { ...pendingBatch, account_id: "admin", actor_id: "other" };
  let failed = false;
  await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({ json: { data: {
    batch: failed ? { ...mine, state: "failed", failed_count: 1 } : mine,
    items: [{ id: "1", batch_id: "7", source: "exchange", source_id: "152", state: failed ? "failed" : "pending", attempts: 1, created_at: time, updated_at: time }],
  } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&batch=7");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(mine.settlement_reference);
  await expect.soft(dialog.getByRole("checkbox")).toHaveCount(0, { timeout: 2000 });
  await expect.soft(dialog.getByRole("button", { name: /^复制/ })).toHaveCount(0, { timeout: 2000 });
  failed = true;
  await page.reload();
  await expect(dialog).toContainText(mine.settlement_reference);
  await expect(dialog.getByRole("button", { name: "重试", exact: true })).toHaveCount(0, { timeout: 2000 });
  expect(writes).toEqual([]);
});

for (const status of ["contract_failed", undefined]) {
  test(`approval permissions keep ${status === undefined ? "unresolved" : "failed"} contracts under review in the list and merged payout`, async ({ page }) => {
    const writes = await mockQueue(page);
    const held = { ...pendingBatch, delivery_status: status, contract_id: possibleContract.contract_id };
    await page.route("**/api/v1/welfare/settlements", route => route.fulfill({ json: { data: { items: [held] } } }));
    await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({ json: { data: {
      batch: held, items: [], duplicate_check: { state: "clear", candidates: [], truncated: false },
    } } }));
    await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
    const listRow = page.locator('[data-row-key="batch:7"]');
    await expect(listRow).toContainText("交付待核对");
    await listRow.locator(".op-record-title").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("交付待核对");
    await expect(dialog).toContainText(possibleContract.contract_id);
    await expect(dialog.getByRole("button", { name: /^复制/ })).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}

test("approval permissions recheck a merged payout after recipient or source changes", async ({ page }) => {
  const writes = await mockQueue(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async (value: string) => { document.documentElement.dataset.copied = value; } },
  }));
  const current = { ...pendingBatch, account_id: "tenant" };
  const entry = { id: "1", batch_id: "7", source: "welfare", source_id: "152", state: "pending", attempts: 0, created_at: time, updated_at: time };
  await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({ json: { data: {
    batch: current, items: [entry], duplicate_check: suspectedPayment,
  } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&batch=7");
  const dialog = page.getByRole("dialog");
  const confirmation = dialog.getByRole("checkbox", { name: /确认本批次尚未发放/ });
  const copies = dialog.locator(".approval-batch-copy-field button");
  await confirmation.check();
  current.recipient_ids = ["107"];
  current.recipient_names = ["Pilot B"];
  await copies.first().click();
  await expect(confirmation).not.toBeChecked();
  await expect(dialog.locator(".approval-batch-copy-field input").first()).toHaveValue("Pilot B");
  await confirmation.check();
  entry.source_id = "200";
  await copies.nth(1).click();
  await expect(confirmation).not.toBeChecked({ timeout: 5000 });
  await confirmation.check();
  current.recipient_ids = [];
  current.recipient_names = [];
  await copies.last().click();
  await expect(copies).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-copied");
  expect(writes).toEqual([]);
});

test("merged payment review resets on evidence changes and rechecks before copying", async ({ page, hasTouch }) => {
  const writes = await mockQueue(page);
  await page.setViewportSize(hasTouch ? { width: 320, height: 812 } : { width: 1920, height: 1080 });
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } },
  }));
  let duplicate_check = suspectedPayment;
  await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({
    json: { data: { batch: pendingBatch, items: [], duplicate_check } },
  }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&batch=7");
  const dialog = page.getByRole("dialog");
  const copies = dialog.locator(".approval-batch-copy-field button");
  const confirm = dialog.getByRole("checkbox", { name: /确认本批次尚未发放/ });
  const refresh = dialog.getByRole("button", { name: "重新排查" });
  await expect(dialog).toContainText("未填合同描述");
  await expect(dialog).toContainText("#237000001");
  await expect(dialog).toContainText("20,000,000 ISK");
  await expect(copies).toHaveCount(3);
  for (const button of await copies.all()) await expect(button).toBeDisabled();
  await confirm.check();
  await expect(copies.last()).toBeEnabled();
  duplicate_check = { ...suspectedPayment, candidates: [{ ...possibleContract, title: "BATCH-".repeat(8) }] };
  await copies.last().click();
  await expect(confirm).not.toBeChecked();
  await expect(page.locator("html")).not.toHaveAttribute("data-copied");
  expect(await dialog.locator(".rv-tab-panel:visible").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await confirm.check();
  await copies.last().click();
  await expect(page.locator("html")).toHaveAttribute("data-copied", pendingBatch.settlement_reference);
  duplicate_check = { ...suspectedPayment, candidates: [{ ...possibleContract, match: "reference", title: pendingBatch.settlement_reference }] };
  await refresh.click();
  await expect(dialog).toContainText("请勿重复发放");
  await expect(confirm).toHaveCount(0);
  await expect(copies).toHaveCount(0);
  duplicate_check = { ...suspectedPayment, state: "source_conflict", candidates: [] };
  await refresh.click();
  await expect(dialog).toContainText("关联单据已有发放记录");
  await expect(copies).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("merged payment review redirects a batched source and clears incomplete-check approval on close", async ({ page }) => {
  const writes = await mockQueue(page);
  const entry = { id: "1", batch_id: "7", source: "welfare", source_id: "152", state: "pending", attempts: 0, created_at: time, updated_at: time };
  await page.route("**/api/v1/welfare/settlements?**", route => route.fulfill({
    json: { data: { resolved: true, items: [{ ...pendingBatch, entries: [entry] }] } },
  }));
  await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({
    json: { data: { batch: pendingBatch, items: [entry], duplicate_check: { state: "incomplete", candidates: [], truncated: false } } },
  }));
  await page.goto("/member.html?lang=en#/approvals?view=fulfillment&source=welfare&id=152");
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("checkbox");
  await expect(dialog).toContainText("Contract check incomplete");
  await expect(dialog.locator(".approval-batch-copy-field button").last()).toBeDisabled();
  await confirm.check();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.locator('[data-row-key="batch:7"] .op-record-title').click();
  await expect(confirm).not.toBeChecked();
  expect(writes).toEqual([]);
});

test("review parity keeps the workbench category and redirects merged fulfillment before loading a single handoff", async ({ page }) => {
  const writes = await mockQueue(page);
  const entry = { id: "1", batch_id: "7", source: "welfare", source_id: "152", state: "pending", attempts: 0, created_at: time, updated_at: time };
  let singles = 0;
  page.on("request", req => { if (req.url().endsWith("/approval/items/welfare/152")) singles++; });
  await page.route("**/api/v1/welfare/settlements?**", route => route.fulfill({
    json: { data: { resolved: true, items: [{ ...pendingBatch, entries: [entry] }] } },
  }));
  await page.goto("/member.html?lang=zh-CN#/workspace");
  const desk = page.locator(".lm-review");
  for (const [label, view] of [["待补充", "information"], ["异常", "exceptions"], ["待发放", "fulfillment"]]) {
    await desk.getByRole("button", { name: new RegExp("^" + label) }).click();
    await expect(desk.locator(".lm-review-row").first()).toHaveAttribute("href", new RegExp("view=" + view));
  }
  await desk.locator(".lm-review-row").first().click();
  await expect(page.getByRole("dialog").getByLabel("合同接收角色", { exact: true })).toHaveValue("秋叶");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/view=fulfillment$/);
  await expect(page.locator('[data-row-key="batch:7"]')).toBeVisible();
  expect(singles).toBe(0);
  expect(writes).toEqual([]);
});

test("review parity excludes unrelated batch summaries from filtered and paginated results and refreshes the batch list", async ({ page }) => {
  const writes = await mockQueue(page);
  let reads = 0;
  let batches = [pendingBatch];
  await page.route("**/api/v1/welfare/settlements", route => {
    reads++;
    return route.fulfill({ json: { data: { items: batches } } });
  });
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
  const merged = page.locator('[data-row-key="batch:7"]');
  await expect(merged).toBeVisible();
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(page).toHaveURL(/cursor=next/);
  await expect(page.locator('[data-row-key="welfare:153"]')).toBeVisible();
  await expect(merged).toHaveCount(0);
  await page.getByRole("button", { name: "返回首页", exact: true }).click();
  await expect(merged).toBeVisible();
  await page.getByRole("textbox", { name: "搜索编号或角色" }).fill("153");
  await page.getByRole("textbox", { name: "搜索编号或角色" }).press("Enter");
  await expect(page).toHaveURL(/q=153/);
  await expect(merged).toHaveCount(0);
  await page.goBack();
  await expect(merged).toBeVisible();
  await page.getByRole("button", {name: "筛选", exact: true}).click();
  const beforeRefresh = reads;
  batches = [];
  await page.locator(".approval-refresh").click();
  await expect(merged).toHaveCount(0);
  expect(reads).toBeGreaterThan(beforeRefresh);
  expect(writes).toEqual([]);
});

test("review parity hides administrator-only settlement controls from specialists", async ({ page }) => {
  const writes = await mockQueue(page);
  const batches: string[] = [];
  page.on("request", req => { if (req.url().includes("/welfare/settlements")) batches.push(req.url()); });
  await page.route("**/api/v1/access/me", route => route.fulfill({json:{data:{
    administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [],
  }}}));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
  const item = page.locator('[data-row-key="welfare:152"]');
  await expect(item).toBeVisible();
  await expect(item.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", {name: "批量结算"})).toHaveCount(0);
  expect(batches).toEqual([]);
  expect(writes).toEqual([]);
});

test("review parity blocks the single handoff until failed settlement checks recover", async ({ page }) => {
  const writes = await mockQueue(page);
  let failed = true;
  let singles = 0;
  const entry = { id: "1", batch_id: "7", source: "welfare", source_id: "152", state: "pending", attempts: 0, created_at: time, updated_at: time };
  page.on("request", req => { if (req.url().endsWith("/approval/items/welfare/152")) singles++; });
  await page.route("**/api/v1/welfare/settlements?**", route => failed
    ? route.fulfill({ status: 503, json: { error: { message: "暂不可用" } } })
    : route.fulfill({ json: { data: { resolved: true, items: [{ ...pendingBatch, entries: [entry] }] } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&source=welfare&id=152");
  const message = page.getByRole("alert").filter({ hasText: "无法核对当前批次" });
  await expect(message).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".approval-batch-toolbar")).toHaveCount(0);
  failed = false;
  await message.getByRole("button").click();
  await expect(page.getByRole("dialog").getByLabel("合同接收角色", { exact: true })).toHaveValue("秋叶");
  expect(singles).toBe(0);
  expect(writes).toEqual([]);
});

test("review parity shows a linked batch on its source page or by exact settlement reference", async ({ page }) => {
  const writes = await mockQueue(page);
  const entry = { id: "1", batch_id: "7", source: "welfare", source_id: "154", state: "pending", attempts: 0, created_at: time, updated_at: time };
  await page.route("**/api/v1/welfare/settlements", route => route.fulfill({
    json: { data: { items: [{ ...pendingBatch, entries: [entry] }] } },
  }));
  await page.route("**/api/v1/welfare/settlements?**", route => {
    const params = new URL(route.request().url()).searchParams;
    const match = params.getAll("source").includes("welfare:154") ||
      params.get("reference") === pendingBatch.settlement_reference;
    return route.fulfill({ json: { data: { resolved: true,
      items: match ? [{ ...pendingBatch, entries: [entry] }] : [],
    } } });
  });
  await page.route("**/api/v1/approval/items?**", route => {
    const params = new URL(route.request().url()).searchParams;
    const found = !params.has("q") && params.get("view") === "fulfillment";
    const second = params.has("cursor");
    const items = found ? [{ ...row, id: second ? "154" : "152", actions: [], state: "approved", status: "waiting_contract" }] : [];
    return route.fulfill({ json: { data: {
      items, counts: { fulfillment: found ? 2 : 0 }, next_cursor: found && !second ? "p2" : "", unavailable: [],
    } } });
  });
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
  const merged = page.locator('[data-row-key="batch:7"]');
  await expect(page.locator('[data-row-key="welfare:152"]')).toBeVisible();
  await expect(merged).toHaveCount(0);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(merged).toBeVisible();
  await expect(page.locator('[data-row-key="welfare:154"]')).toHaveCount(0);
  const search = page.getByRole("textbox", { name: "搜索编号或角色" });
  await search.fill("BATCH-20261226");
  await search.press("Enter");
  await expect(merged).toHaveCount(0);
  await search.fill(pendingBatch.settlement_reference);
  await search.press("Enter");
  await expect(merged).toBeVisible();
  expect(writes).toEqual([]);
});

test("own fulfillment stays readable but cannot be selected individually or by group", async ({ page }) => {
  const writes = await mockQueue(page);
  const order = {
    id: "152", version: "1", name: "个人补给", type_id: "34", quantity: 1,
    recipient_id: "10", recipient_name: "QA", coins_minor: 2500, isk_per_coin: 1,
    isk_value: 25, state: "pending", note: "", reference: "EX-20261223-000152", created_at: time,
    delivery: { status: "waiting_contract", checked_at: null, contracts: [] },
  };
  const own = { ...row, account_id: "admin", source: "exchange", kind: "exchange", state: order.state,
    title: order.name, reference: order.reference, unit: "coins", actions: [], payload: order };
  const peer = { ...row, state: "approved", status: "waiting_contract", actions: [] };
  await page.route("**/api/v1/approval/items?**", route => {
    const first = !new URL(route.request().url()).searchParams.has("cursor");
    return route.fulfill({ json: { data: {
      items: first ? [own, peer] : [{ ...peer, account_id: "admin" }],
      counts: { fulfillment: 3 }, next_cursor: first ? "p2" : "", unavailable: [],
    } } });
  });
  await page.route("**/api/v1/approval/items/exchange/152", route => route.fulfill({ json: { data: own } }));
  await page.route("**/api/v1/welfare/settlements", route => route.fulfill({ json: { data: { items: [] } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
  const mine = page.locator('[data-row-key="exchange:152"]');
  const welfare = page.locator('[data-row-key="welfare:152"]');
  const all = page.locator(".approval-batch-toolbar").getByRole("checkbox");
  const submit = page.getByRole("button", { name: "批量结算", exact: true });
  await expect(mine).toBeVisible();
  await expect(mine.getByRole("checkbox")).toHaveCount(0);
  await all.check();
  await expect(welfare.getByRole("checkbox")).toBeChecked();
  await expect(page.locator(".approval-batch-count")).toHaveText("已选 1 项");
  await mine.locator(".op-record-title").click();
  await expect(page.getByRole("dialog")).toContainText(order.name);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(mine).toHaveCount(0);
  await expect(welfare).toBeVisible();
  await expect(welfare.getByRole("checkbox")).toHaveCount(0);
  await expect(all).toBeDisabled();
  await expect(submit).toBeDisabled();
  await expect(page.locator(".approval-batch-count")).toHaveText("已选 0 项");
  expect(writes).toEqual([]);
});

test("historical settlement resolves off-page links, aliases and same-number sources without paying twice", async ({ page }) => {
  const writes = await mockQueue(page);
  const entry = { id: "1", batch_id: "7", source: "exchange", source_id: "152", state: "completed", attempts: 1, created_at: time, updated_at: time };
  const completed = { ...pendingBatch, state: "completed", completed_count: 1, total_count: 1, entries: [entry] };
  const alias = "BATCH-20260930-21DE0416-40ED-4E85-9424-5CB1E8687F39";
  let singles = 0;
  page.on("request", req => { if (req.url().endsWith("/approval/items/exchange/152")) singles++; });
  // Neither the recent list nor the current source page includes exchange:152.
  await page.route("**/api/v1/welfare/settlements", route => route.fulfill({ json: { data: { items: [] } } }));
  await page.route("**/api/v1/welfare/settlements?**", route => {
    const params = new URL(route.request().url()).searchParams;
    const found = params.getAll("source").includes("exchange:152") || params.get("reference") === alias;
    return route.fulfill({ json: { data: { resolved: true, items: found ? [completed] : [] } } });
  });
  await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({
    json: { data: { batch: completed, items: [entry] } },
  }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&source=exchange&id=152");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".approval-status")).toHaveText("批次已完成");
  await expect(dialog.locator(".approval-batch-copy-field button")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-row-key="welfare:152"]')).toBeVisible();
  await expect(page.locator('[data-row-key="batch:7"]')).toHaveCount(0);
  await page.goto("/member.html?lang=zh-CN#/approvals?view=history&q=" + alias);
  await expect(page.locator('[data-row-key="batch:7"]')).toBeVisible();
  await page.goto("/member.html?lang=zh-CN#/approvals?view=history&source=exchange&id=152");
  await expect(dialog.locator(".approval-status")).toHaveText("批次已完成");
  expect(singles).toBe(0);
  expect(writes).toEqual([]);
});

test("historical settlement blocks an outdated server and keeps cancellation rejection available", async ({ page }) => {
  const writes = await mockQueue(page);
  const entry = { id: "1", batch_id: "7", source: "exchange", source_id: "152", state: "pending", attempts: 0, created_at: time, updated_at: time };
  const order = {
    id: "152", version: "1", name: "舰队补给", type_id: "34", quantity: 2,
    recipient_id: "105", recipient_name: "Pilot A", coins_minor: 2500, isk_per_coin: 1,
    isk_value: 25, state: "cancel_requested", note: "", reference: "EX-20261223-000152", created_at: time,
    delivery: { status: "waiting_contract", checked_at: null, contracts: null },
  };
  const item = { ...row, source: "exchange", detail_kind: "exchange", kind: "exchange", state: order.state,
    title: order.name, reference: order.reference, unit: "coins", actions: ["pending"], payload: order };
  let oldServer = true;
  await page.route("**/api/v1/welfare/settlements?**", route => route.fulfill({
    json: { data: oldServer ? { items: [] } : { resolved: true, items: [{ ...pendingBatch, entries: [entry] }] } },
  }));
  await page.route("**/api/v1/approval/items/exchange/152", route => route.fulfill({ json: { data: item } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=pending&source=exchange&id=152");
  const retry = page.getByRole("alert").filter({ hasText: "无法核对当前批次" });
  await expect(retry).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  oldServer = false;
  await retry.getByRole("button").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "驳回取消" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "同意取消" })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("approval permissions keep a specialist's merged welfare request read-only after approval", async ({ page }) => {
  const writes = await mockQueue(page);
  const item = {
    ...row, state: "approved", kind: "activity_1", award_minor: 0, created_at: time, updated_at: time,
    detail: {
      character_name: "Pilot A", character_id: "113", ship_type_id: "0", description: "集结物资",
      evidence: "", rule: { project_name: row.title }, rewards: { items: [{ type_id: '34', quantity: 2, name: '三钛合金' }], fittings: [], isk_minor: 0, coins_minor: 100 },
    },
  };
  const entry = { ...row, state: "approved", kind: item.kind, actions: [] as string[], payload: item };
  const batches: string[] = [];
  await page.route("**/api/v1/access/me", route => route.fulfill({
    json: { data: { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] } },
  }));
  await page.route("**/api/v1/welfare/settlements**", route => {
    batches.push(route.request().url());
    return route.abort();
  });
  await page.route("**/api/v1/approval/items/welfare/152", route => route.fulfill({ json: { data: entry } }));
  await page.route("**/api/v1/welfare/context?**", route => route.fulfill({ json: { data: {
    administrator: false, corporations: [{ id: "10", name: "Glory Navy", can_manage: true, can_compensate: false }],
    characters: [], policies: [],
  } } }));
  await page.route("**/api/v1/welfare/cases/152", route => route.fulfill({ json: { data: { item, history: [] } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=history&source=welfare&id=152");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("集结物资");
  await expect(dialog.getByRole("button", { name: "回退审批" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "复制合同结算 ID" })).toHaveCount(0);
  entry.actions = ["handoff"];
  await page.reload();
  await expect(dialog.getByRole("button", { name: "复制合同结算 ID" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "回退审批" })).toHaveCount(0);
  const deepLink = page.url();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // Batch ownership changed while the case version remained the same.
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/approval/items/welfare/152", async route => {
    await waiting;
    await route.fulfill({ json: { data: { ...entry, actions: [] } } });
  });
  const response = page.waitForResponse(r => r.url().endsWith("/approval/items/welfare/152"));
  try {
    await page.goto(deepLink);
    await expect(dialog).toContainText("集结物资");
    await expect(dialog.getByRole("button", { name: "复制合同结算 ID" })).toHaveCount(0);
  } finally {
    release();
  }
  await response;
  await expect(dialog.getByRole("button", { name: "复制合同结算 ID" })).toHaveCount(0);
  expect(batches).toEqual([]);
  expect(writes).toEqual([]);
});

test("approval permissions keep an operator's own submitted loan read-only", async ({ page }) => {
  const writes = await mockQueue(page);
  const item = {
    ...row, source: "loan", kind: "loan", account_id: "admin", actions: [] as string[], title: "军团资金池", reference: "LN-152",
    payload: {
      version: Number(row.version),
      id: row.id, public_id: "LN-152", pool_name: "军团资金池", borrower_account_id: "admin", borrower_character_id: "7845123",
      principal_minor: row.amount_minor, total_due_minor: row.amount_minor, installment_count: 1, interval_days: 30, state: "submitted",
    },
  };
  await page.route("**/api/v1/approval/items/loan/152", route => route.fulfill({ json: { data: item } }));
  await page.route("**/api/v1/loan/cases/152", route => route.fulfill({ json: { data: {
    case: item.payload, borrower_character_name: "Loan Pilot", guarantees: [], collateral: [], installments: [],
    repayment_risk: { status: "adequate" },
  } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=pending&source=loan&id=152");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Loan Pilot");
  await expect(dialog.getByRole("button", { name: /^(批准|驳回)$/ })).toHaveCount(0);
  item.account_id = item.payload.borrower_account_id = "tenant";
  item.actions = ["reject"];
  await page.reload();
  await expect(dialog.getByRole("button", { name: "驳回", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "批准", exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("approval permissions retry a failed cancellation detail without opening the merged batch", async ({ page, hasTouch }) => {
  const writes = await mockQueue(page);
  const entry = { id: "1", batch_id: "7", source: "exchange", source_id: "152", state: "pending", attempts: 0, created_at: time, updated_at: time };
  const order = {
    id: "152", version: "1", name: "舰队补给", type_id: "34", quantity: 2, recipient_id: "105", recipient_name: "Pilot A",
    coins_minor: 2500, isk_per_coin: 1, isk_value: 25, state: "cancel_requested", note: "", reference: "EX-20261223-000152",
    created_at: time, delivery: { status: "waiting_contract", checked_at: null, contracts: null },
  };
  const item = { ...row, source: "exchange", detail_kind: "exchange", kind: "exchange", state: order.state,
    title: order.name, reference: order.reference, unit: "coins", actions: ["pending"], payload: order };
  let failed = true;
  await page.route("**/api/v1/approval/items?**", route => route.fulfill({ json: { data: {
    items: [item], counts: { pending: 1 }, next_cursor: "", unavailable: [],
  } } }));
  await page.route("**/api/v1/welfare/settlements?**", route => route.fulfill({
    json: { data: { resolved: true, items: [{ ...pendingBatch, entries: [entry] }] } },
  }));
  await page.route("**/api/v1/approval/items/exchange/152", route => failed
    ? route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "请求失败" } } })
    : route.fulfill({ json: { data: item } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=pending&source=exchange&id=152");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toBeVisible();
  failed = false;
  await dialog.getByRole("button", { name: "重试" }).click();
  await expect(dialog.getByRole("button", { name: "驳回取消" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "同意取消" })).toHaveCount(0);
  const record = page.locator('[data-row-key="exchange:152"]');
  // Mobile cards open through the title, desktop rows expose an action label.
  await expect(record.locator(hasTouch ? ".op-record-title" : '[aria-label^="审批"]')).toBeAttached();
  expect(writes).toEqual([]);
});

test("approval permissions offer batch retry only for a complete retryable item list", async ({ page }) => {
  const writes = await mockQueue(page);
  const item = { id: "1", batch_id: "7", source: "exchange", source_id: "152", state: "failed", attempts: 3, created_at: time, updated_at: time };
  let items = [item];
  await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({ json: { data: {
    batch: { ...pendingBatch, state: "failed", failed_count: 1 }, items,
  } } }));
  const dialog = page.getByRole("dialog");
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&batch=7");
  for (const entries of [[item], [], [{ ...item, batch_id: "8", attempts: 1 }], [{ ...item, attempts: 2 }]]) {
    items = entries;
    await page.reload();
    await expect(dialog).toContainText(pendingBatch.settlement_reference);
    await expect(dialog.getByRole("button", { name: "重试", exact: true })).toHaveCount(entries[0]?.attempts === 2 ? 1 : 0);
  }
  expect(writes).toEqual([]);
});

test("approval permissions keep stale rows readable without allowing a new settlement", async ({ page }) => {
  const writes = await mockQueue(page);
  await page.route("**/api/v1/approval/items?**", route => route.fulfill({ json: { data: {
    items: [{ ...row, state: "approved", actions: [], stale: true, source_status: "stale" }],
    counts: { fulfillment: 1 }, source_status: { welfare: "stale" }, next_cursor: "", unavailable: [],
  } } }));
  await page.route("**/api/v1/welfare/settlements?**", route => route.fulfill({ json: { data: { resolved: true, items: [] } } }));
  await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment");
  await expect(page.getByText(/部分来源正在同步/)).toBeVisible();
  const record = page.locator('[data-row-key="welfare:152"]');
  await expect(record).toBeVisible();
  await expect(record.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "批量结算", exact: true })).toBeDisabled();
  expect(writes).toEqual([]);
});

test("approval permissions retain the original contract without copy actions while evidence is missing or ambiguous", async ({ page }) => {
  const writes = await mockQueue(page);
  let status = "awaiting_acceptance";
  await page.route("**/api/v1/welfare/settlements/7", route => route.fulfill({ json: { data: {
    batch: { ...pendingBatch, delivery_status: status, contract_id: possibleContract.contract_id, contract_recipient_id: "105" },
    items: [], duplicate_check: { state: "incomplete", candidates: [], truncated: false },
  } } }));
  const dialog = page.getByRole("dialog");
  for (const [state, label] of [["awaiting_acceptance", "等待领取合同"], ["multiple_contracts", "合同重复"]]) {
    status = state;
    await page.goto("/member.html?lang=zh-CN#/approvals?view=fulfillment&batch=7");
    await expect(dialog).toContainText(label);
    await expect(dialog).toContainText(possibleContract.contract_id);
    await expect(dialog.getByRole("button", { name: /^复制/ })).toHaveCount(0);
    await expect(dialog).not.toContainText("批次已完成");
    await page.goto("about:blank");
  }
  expect(writes).toEqual([]);
});
