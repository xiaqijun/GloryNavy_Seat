import { test, expect, type Page } from "@playwright/test";

type WorkspaceOptions = {
  allowed?: boolean;
  administrator?: boolean;
  partial?: boolean;
  exchange?: boolean;
  metrics?: boolean;
  empty?: boolean;
  emptyApprovalView?: string;
  language?: string;
};

async function setup(
  page: Page,
  {
    allowed = true,
    administrator = allowed,
    partial = false,
    exchange = true,
    metrics = true,
    empty = false,
    emptyApprovalView = "",
    language = "zh-CN",
  }: WorkspaceOptions = {},
) {
  const reads: string[] = [];
  await page.addInitScript(
    (l) => localStorage.setItem("glorynavy.locale", l),
    language,
  );
  await page.route("https://images.evetech.net/**", (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#e2e8f0"/><circle cx="32" cy="25" r="13" fill="#94a3b8"/></svg>',
    }),
  );
  await page.route("**/api/v1/**", (r) => {
    const u = new URL(r.request().url()),
      p = u.pathname;
    reads.push(p + u.search);
    let data: unknown = {};
    if (p.endsWith("/modules"))
      data = [
        "system",
        "identity",
        "eve",
        "access",
        "approval",
        "welfare",
        ...(metrics ? ["attendance", "wallet"] : []),
        "skills",
        "fittings",
        ...(exchange ? ["exchange"] : []),
      ].map((id) => ({ id, version: "0.1.0", api_version: 1 }));
    else if (p.endsWith("/session"))
      data = {
        authenticated: true,
        session: {
          user_id: "account-a",
          character: { id: "123", name: "Login Alt" },
          main_character: { id: "124", name: "Main Pilot" },
          csrf_token: "csrf",
          expires_at: "2099-01-01T00:00:00Z",
        },
      };
    else if (p.endsWith("/access/me"))
      data = {
        administrator,
        can_manage: allowed,
        can_manage_sync: false,
        characters: [],
        site_roles: [],
      };
    else if (p.endsWith("/identity/characters"))
      data = {
        characters: empty
          ? []
          : Array.from({ length: 5 }, (_, i) => ({
              id: String(124 + i),
              name: i ? `Pilot ${i} LongCharacterName` : "Main Pilot",
              is_main: i === 0,
              status: i === 4 ? "blocked" : "active",
            })),
      };
    else if (p.endsWith("/attendance/pap-requirement"))
      data = {
        source: "alliance",
        monthly_points: 3,
        version: "1",
        can_manage: administrator,
      };
    else if (p.endsWith("/attendance/alliance-pap"))
      data = {
        source: "alliance",
        month: "2026-09",
        points: empty ? 0 : 3,
        available: !empty,
        complete: !empty,
        state: empty ? "syncing" : "ready",
        records_total: 72,
        last_synced_at: "2026-09-21T17:26:39Z",
        version: "1",
        can_manage: administrator,
        characters: empty
          ? []
          : [
              { character_id: 124, character_name: "Main Pilot", pap: 2 },
              {
                character_id: 125,
                character_name: "Pilot 1 LongCharacterName",
                pap: 1,
              },
            ],
      };
    else if (p.endsWith("/attendance/context"))
      data = {
        corporations: [],
        characters: [{ id: "124", name: "Main Pilot" }],
      };
    else if (p.endsWith("/attendance/pap"))
      data = {
        points: empty ? 0 : 150,
        events: empty ? 0 : 12,
        participations: empty ? 0 : 25,
        rows: [],
        more: true,
      };
    else if (p.endsWith("/wallet/context"))
      data = {
        owners: empty
          ? []
          : [
              {
                kind: "corporation",
                id: "10",
                name: "Corporation wallet",
                divisions: [1],
                journal: true,
                transactions: true,
              },
              {
                kind: "character",
                id: "125",
                name: "Alt Pilot",
                divisions: [0],
                journal: true,
                transactions: true,
              },
              {
                kind: "character",
                id: "124",
                name: "Main Pilot",
                divisions: [0],
                journal: true,
                transactions: true,
              },
            ],
      };
    else if (p.endsWith("/wallet/summary"))
      data = {
        items: empty ? [] : [
          { owner_id: "125", balance: "0", observed_at: "2026-09-21T03:00:00Z", income: "0", expense: "1000000000", earned_income: "0", spent_expense: "1000000000", corporation_tax_paid: "25000000", market_sale_proceeds: "0", market_transaction_net: "-140000000" },
          { owner_id: "124", balance: "1234567890.12", observed_at: "2026-09-21T03:00:00Z", income: "3000000000", expense: "0", earned_income: "3000000000", spent_expense: "0", corporation_tax_paid: "10000000", market_sale_proceeds: "830000000", market_transaction_net: "710000000" },
        ],
      };
    else if (p.endsWith("/wallet/records"))
      data = {
        items: [
          {
            id: "1",
            division: 0,
            observed_at: "2026-09-21T03:00:00Z",
            ...(u.searchParams.get("part") === "journal"
              ? {
                  amount:
                    u.searchParams.get("owner_id") === "124"
                      ? "3000000000"
                      : "-1000000000",
                }
              : {
                  balance:
                    u.searchParams.get("owner_id") === "124"
                      ? "1234567890.12"
                      : "0",
                }),
          },
        ],
        names: {},
        next_cursor: "",
      };
    else if (p.endsWith("/approval/context"))
      data = {
        allowed,
        sources: allowed ? ["welfare", "exchange"] : [],
        corporations: [],
        people: [],
        unavailable: [],
      };
    else if (p.endsWith("/approval/items"))
      data = {
        items: empty || u.searchParams.get("view") === emptyApprovalView
          ? []
          : Array.from({ length: u.searchParams.get("view") === "pending" ? 12 : 7 }, (_, i) => ({
              source: "welfare",
              id: String(i + 1),
              version: "1",
              account_id: "someone-else",
              corporation_id: "10",
              applicant: "Member Main",
              kind: "solo",
              state: "submitted",
              status: "",
              recipient: "Recipient",
              title:
                u.searchParams.get("view") === "exceptions"
                  ? "Contract mismatch"
                  : "PVP补损",
              reference: "WF-test",
              amount_minor: 1000,
              unit: "isk",
              time: "2026-09-21T03:00:00Z",
              action: "",
              actions: ["approve"],
              payload: {},
            })),
        counts: {
          pending: empty ? 0 : 27,
          fulfillment: emptyApprovalView === "fulfillment" ? 0 : 8,
          exceptions: 2,
          information: 1,
          history: 100,
        },
        next_cursor: "next",
        unavailable: partial ? ["welfare"] : [],
      };
    else if (p.endsWith("/exchange/rewards"))
      data = {
        admin: allowed,
        isk_per_coin: 10000,
        version: "1",
        earned_minor: 1250550,
        reserved_minor: 10000,
        spent_minor: 40500,
        available_minor: 1200050,
        rewards: [],
        next_cursor: "",
      };
    else if (p.endsWith("/exchange/rewards/orders"))
      data = {
        items: empty
          ? []
          : [
              {
                id: "7",
                version: "1",
                type_id: "34",
                name: "巡洋舰配装奖励 / Cruiser fitting package",
                quantity: 1,
                recipient_id: "124",
                recipient_name: "Main Pilot",
                coins_minor: 10000,
                isk_per_coin: 10000,
                isk_value: 1000000,
                state: "pending",
                note: "",
                created_at: "2026-09-21T03:00:00Z",
              },
            ],
        next_cursor: "",
      };
    return r.fulfill({ json: { data } });
  });
  return reads;
}

test("工作台按授权显示审批，使用完整统计并跳转对应单据", async ({ page, isMobile }) => {
  await setup(page);
  await page.goto("/workspace");
  await expect(page.getByRole("button", { name: "待审批 27" })).toBeVisible();
  await expect(page.locator(".desk-queue li")).toHaveCount(isMobile ? 5 : 12);
  await expect(page.locator(".desk-identity")).toContainText("Main Pilot");
  await expect(page.locator(".desk-identity")).toContainText("已绑定 5 个角色");
  await expect(page.locator(".desk-identity img")).toHaveCSS("opacity", "1");
  await expect(page.locator(".desk-summary-value strong").first()).toHaveText(
    "12,000.5",
  );
  await expect(page.locator(".desk-queue a").first()).toHaveAttribute(
    "href",
    "/approvals?source=welfare&id=1",
  );
  await page.getByRole("button", { name: "异常 2" }).click();
  await expect(page.locator(".desk-queue")).toContainText("Contract mismatch");
  await expect(page.locator(".desk-section-heading a")).toHaveAttribute(
    "href",
    "/approvals?view=exceptions",
  );
});

test("审批待办直接显示奖励快照中的物品摘要、金额和旧兑换单品", async ({ page }) => {
  const reads = await setup(page);
  const rows = [
    {
      title: "混合成长福利", kind: "growth_fitting_82", source: "welfare", unit: "reward", amount_minor: 0,
      payload: { detail: { rewards: {
        fittings: [{ fitting_id: "82", name: "后勤巡洋舰配装", quantity: 2 }],
        items: [
          { type_id: "34", name: "三钛合金", quantity: 1500 },
          { type_id: "35", name: "类晶体胶矿", quantity: 3 },
        ],
        isk_minor: 150000, coins_minor: 500,
      } } },
    },
    {
      title: "兑换申请", kind: "exchange", source: "exchange", unit: "coin", amount_minor: 1200,
      payload: { type_id: "36", name: "类银超金属", quantity: 7 },
    },
    {
      title: "历史福利", kind: "growth_fitting_83", source: "welfare", unit: "reward", amount_minor: 0,
      payload: {},
    },
    {
      title: "物资兑换", kind: "exchange", source: "exchange", unit: "coin", amount_minor: 4500,
      payload: { type_id: "0", units: 3, content: {
        fittings: [], items: [{ type_id: "35", name: "类晶体胶矿", quantity: 12 }],
      } },
    },
  ];
  await page.route("**/api/v1/approval/items?view=pending", route => route.fulfill({
    json: { data: {
      items: rows.map((row, i) => ({
        ...row, id: String(i + 1), account_id: "someone-else", version: "1", corporation_id: "10",
        applicant: "Member Main", recipient: "Recipient", state: "submitted", status: "",
        reference: "", time: "2026-09-21T03:00:00Z", action: "", actions: [],
      })),
      counts: { pending: rows.length }, next_cursor: "", unavailable: [],
    } },
  }));

  await page.goto("/workspace");
  const values = page.locator(".desk-queue .desk-task-amount");
  await expect(values).toHaveCount(rows.length);
  const mixed = values.nth(0);
  await expect(mixed).toContainText(/后勤巡洋舰配装\s*×\s*2.*三钛合金\s*×\s*1,500.*另有 1 项/s);
  await expect(mixed).not.toContainText("类晶体胶矿");
  await expect(mixed).toContainText("1,500 ISK");
  await expect(mixed).toContainText("5 果壳币");
  await expect(values.nth(1)).toContainText(/类银超金属\s*×\s*7/);
  await expect(values.nth(1)).toContainText("12 果壳币");
  await expect(values.nth(2)).toHaveText("—");
  await expect(values.nth(3)).toContainText(/类晶体胶矿\s*×\s*12(?:\D|$)/);
  await expect(values.nth(3)).toContainText("45 果壳币");
  expect(reads.filter(path => path.startsWith("/api/v1/approval/items/"))).toEqual([]);
});

test("角色肖像不可用时工作台保留头像位置和角色名称", async ({ page }) => {
  await setup(page);
  await page.route("https://images.evetech.net/characters/**", route => route.abort());
  await page.goto("/workspace");
  const main = page.locator(".desk-identity");
  await expect(main).toHaveAccessibleName(/Main Pilot.*已绑定 5 个角色/);
  const avatar = main.locator(".desk-avatar");
  await expect(avatar.locator("img")).toHaveCount(0);
  await expect(avatar.locator("svg")).toBeVisible();
  await expect(avatar).toHaveCSS("width", "32px");
  await expect(avatar).toHaveCSS("height", "32px");
});

test("审批权限确认前保留工作台入口，授权后才读取待办", async ({ page }) => {
  const reads = await setup(page);
  let releaseContext!: () => void;
  let requestedContext!: () => void;
  const contextGate = new Promise<void>((resolve) => {
    releaseContext = resolve;
  });
  const contextRequested = new Promise<void>((resolve) => { requestedContext = resolve; });
  await page.route("**/api/v1/approval/context", async (route) => {
    requestedContext();
    await contextGate;
    await route.fulfill({
      json: {
        data: {
          allowed: true,
          sources: ["welfare", "exchange"],
          corporations: [],
          people: [],
          unavailable: [],
        },
      },
    });
  });
  try {
    await page.goto("/workspace");
    await expect(page.locator(".desk-launch")).toBeVisible();
    await contextRequested;
    await expect(page.locator(".desk-review")).toHaveCount(0);
    expect(reads.some((p) => p.startsWith("/api/v1/approval/items"))).toBe(false);
  } finally {
    releaseContext();
  }
  await expect(page.getByRole("button", { name: "待审批 27" })).toBeVisible();
});

async function openPendingQueue(page: Page) {
  await Promise.all([
    page.waitForResponse((response) =>
      response.url().endsWith("/api/v1/approval/items?view=pending") && response.ok(),
    ),
    page.goto("/workspace"),
  ]);
}

test("工作台预读审批分类，切换复用缓存", async ({ page }) => {
  const reads = await setup(page);
  await openPendingQueue(page);
  await expect(page.getByRole("button", { name: "待审批 27" })).toBeVisible();
  await expect.poll(() =>
    ["fulfillment", "exceptions", "information"].every((view) =>
      reads.some((path) => path === `/api/v1/approval/items?view=${view}`),
    ),
  ).toBe(true);
  const before = reads.filter((path) => path === "/api/v1/approval/items?view=exceptions").length;
  await page.getByRole("button", { name: "异常 2" }).click();
  await expect(page.locator(".desk-queue")).toContainText("Contract mismatch");
  expect(reads.filter((path) => path === "/api/v1/approval/items?view=exceptions")).toHaveLength(before);
});

test("审批分类首次加载时保留已知计数", async ({ page, isMobile }) => {
  await setup(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/approval/items?view=fulfillment", async (route) => {
    await gate;
    await route.fallback();
  });
  try {
    await page.goto("/workspace");
    await expect(page.getByRole("button", { name: "待审批 27" })).toBeVisible();
    await page.getByRole("button", { name: "待发放 8" }).click();
    await expect(page.getByRole("button", { name: "待审批 27" })).toBeVisible();
    await expect(page.getByRole("button", { name: "待发放 8" })).toBeVisible();
    await expect(page.locator(".desk-queue")).toContainText("正在读取");
  } finally {
    release();
  }
  await expect(page.locator(".desk-queue li")).toHaveCount(isMobile ? 5 : 7);
});

test("普通成员不读取审批队列，不加载关闭模块", async ({ page }) => {
  const reads = await setup(page, {
    allowed: false,
    exchange: false,
    metrics: false,
  });
  await page.setViewportSize({ width: 2560, height: 1350 });
  await page.goto("/workspace");
  await expect(page.locator(".desk-identity")).toContainText("已绑定 5 个角色");
  await expect(page.locator(".desk-summary a")).toHaveCount(1);
  await expect(page.locator(".desk-review")).toHaveCount(0);
  await expect(page.locator(".desk-body h2")).toHaveText(["常用入口"]);
  const body = (await page.locator(".desk-body").boundingBox())!;
  const shortcuts = (await page.locator(".desk-launch").boundingBox())!;
  expect(shortcuts.width).toBeCloseTo(body.width, 0);
  expect(reads.some((p) => p.startsWith("/api/v1/approval/items"))).toBe(false);
  expect(reads.some((p) => p.startsWith("/api/v1/exchange/"))).toBe(false);
  expect(reads.some((p) => p.startsWith("/api/v1/attendance/"))).toBe(false);
  expect(reads.some((p) => p.startsWith("/api/v1/wallet/"))).toBe(false);
});

test("桌面最近兑换紧接钱包，常用入口排在其后", async ({ page }) => {
  const reads = await setup(page);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/workspace");
  const pap = page.locator('.desk-summary a[href="/attendance?view=alliance-pap"]');
  await expect(
    pap.getByRole("img", { name: "本月联盟 PAP: 3 / 3 PAP" }),
  ).toBeVisible();
  await expect(pap).toContainText("达标");
  await expect(pap).not.toContainText("72");
  await expect(page.locator(".desk-isk strong")).toHaveText("1,234,567,890");
  await expect(page.getByText("已读取 2/5 个角色钱包")).toBeVisible();
  const shell = page.locator(".app-shell > .main-shell");
  await expect(shell).toHaveCSS("border-top-width", "0px");
  await expect(shell).toHaveCSS("border-radius", "0px");
  await expect(shell).toHaveCSS("box-shadow", "none");
  const cards = page.locator(
    ".desk-review, .desk-launch, .desk-orders-panel .desk-panel, .desk-wallet .desk-panel",
  );
  await expect(cards).toHaveCount(4);
  for (const card of await cards.all()) {
    await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(card).toHaveCSS("border-radius", "16px");
    await expect(card).toHaveCSS("background-image", "none");
    await expect(card).toHaveCSS("box-shadow", "none");
  }
  const tasks = page.locator(".desk-taskflow");
  const brief = page.locator(".desk-summary");
  const titleBar = page.getByRole("banner");
  await expect(titleBar.getByRole("heading", { level: 1 })).toHaveText("工作台");
  await expect(brief).toHaveCSS("border-top-width", "0px");
  await expect(brief).toHaveCSS("box-shadow", "none");
  await expect(brief.locator(".desk-summary-item")).toHaveCount(3);
  await expect(brief.locator(".desk-summary-item").first()).toHaveCSS("border-top-width", "1px");
  const shortcuts = page.locator(".desk-launch");
  const orders = page.locator(".desk-orders-panel");
  const wallet = page.locator(".desk-wallet");
  await expect(brief.locator(".desk-identity")).toBeInViewport();
  await expect(brief.locator(".desk-summary-value strong").first()).toBeInViewport();
  const taskRows = tasks.locator(".desk-queue li > a");
  await expect(taskRows).toHaveCount(12);
  expect((await taskRows.first().boundingBox())!.height).toBeLessThanOrEqual(72);
  await expect(tasks.getByRole("group", { name: "待办分类" })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const taskRect = await tasks.boundingBox();
  const shortcutRect = await shortcuts.boundingBox();
  const ordersRect = await orders.boundingBox();
  const briefRect = await brief.boundingBox();
  expect(taskRect!.y).toBeGreaterThanOrEqual(briefRect!.y + briefRect!.height);
  expect(shortcutRect!.x).toBeGreaterThanOrEqual(taskRect!.x + taskRect!.width);
  expect(ordersRect!.x).toBeCloseTo(shortcutRect!.x, 0);
  expect(shortcutRect!.y - ordersRect!.y - ordersRect!.height).toBeCloseTo(18, 0);
  const walletRect = (await wallet.boundingBox())!;
  expect(walletRect.x).toBeGreaterThan(taskRect!.x + taskRect!.width);
  expect(walletRect.x).toBeCloseTo(shortcutRect!.x, 0);
  expect(walletRect.y).toBeCloseTo(taskRect!.y, 0);
  expect(ordersRect!.y - walletRect.y - walletRect.height).toBeCloseTo(18, 0);
  await expect(wallet).not.toContainText("Main Pilot");
  await expect(wallet).not.toContainText("Corporation wallet");
  await expect(wallet.getByRole("link", { name: "查看全部" })).toHaveAttribute("href", "/wallet");
  expect(new Set(reads.filter((p) => p.startsWith("/api/v1/wallet/summary?"))).size).toBe(1);
  expect(reads.some((p) => p.startsWith("/api/v1/wallet/records"))).toBe(false);
  expect(reads.some((p) => p.startsWith("/api/v1/wallet/context"))).toBe(false);
  const requests = reads
    .filter((p) => p.startsWith("/api/v1/attendance/alliance-pap"))
    .map((p) => new URL(p, "http://local"));
  expect(requests.length).toBeGreaterThan(0);
  await expect(page.locator(".desk-wallet-speed")).toContainText("赚钱速度");
  await expect(pap).toHaveAttribute(
    "href",
    "/attendance?view=alliance-pap",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const stackedTask = await tasks.boundingBox();
  expect((await taskRows.first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(taskRows.first()).toContainText("10 ISK");
  const stackedShortcuts = await shortcuts.boundingBox();
  const stackedOrders = await orders.boundingBox();
  expect(stackedShortcuts!.y).toBeGreaterThanOrEqual(stackedTask!.y + stackedTask!.height);
  expect(stackedOrders!.y).toBeGreaterThanOrEqual(stackedShortcuts!.y + stackedShortcuts!.height);
  expect((await wallet.boundingBox())!.y).toBeGreaterThanOrEqual(stackedOrders!.y + stackedOrders!.height);
});

test("切换空待办分类时桌面卡片尺寸稳定，手机按内容收起", async ({ page, isMobile }) => {
  await setup(page, { metrics: false, exchange: false, emptyApprovalView: "fulfillment" });
  if (!isMobile) await page.setViewportSize({ width: 1280, height: 510 });
  // Force a classic scrollbar in desktop Chromium, including headless runs.
  if (!isMobile) await page.addInitScript(() => {
    const css = document.createElement("style");
    css.textContent = "::-webkit-scrollbar { width: 16px; }";
    document.documentElement.append(css);
  });
  await page.goto("/workspace");
  const review = page.getByRole("region", { name: "审批待办" });
  await expect(review.locator(".desk-queue li")).toHaveCount(isMobile ? 5 : 12);
  const initial = (await review.boundingBox())!;
  await review.getByRole("button", { name: "待发放 0" }).click();
  await expect(review.getByText("当前分类暂无待办")).toBeVisible();
  const empty = (await review.boundingBox())!;
  if (isMobile) expect(empty.height).toBeLessThan(initial.height);
  else expect(empty.height).toBeCloseTo(initial.height, 1);
  expect(empty.x).toBeCloseTo(initial.x, 1);
  expect(empty.width).toBeCloseTo(initial.width, 1);
  await review.getByRole("button", { name: "待审批 27" }).click();
  await expect(review.locator(".desk-queue li")).toHaveCount(isMobile ? 5 : 12);
  expect((await review.boundingBox())!.width).toBeCloseTo(initial.width, 1);
});

async function mockCompleteWalletCharacters(page: Page) {
  await page.route("**/api/v1/identity/characters", route => route.fulfill({
    json: { data: { characters: [
      { id: "124", name: "Main Pilot", is_main: true, status: "active" },
      { id: "125", name: "Alt Pilot", is_main: false, status: "active" },
    ] } },
  }));
}

for (const reviewer of [true, false]) {
  test(`工作台钱包和常用入口在桌面首屏或手机滚动后可达（${reviewer ? "审批员" : "普通成员"}）`, async ({ page, isMobile }) => {
    const reads = await setup(page, { allowed: reviewer });
    await mockCompleteWalletCharacters(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/workspace");
    await expect(page.locator(".desk-wallet-tally strong")).toHaveText("2,000,000,000");
    await expect(page.locator(".desk-wallet-speed strong")).toHaveCount(2);
    await expect(page.locator(".desk-shortcuts a")).toHaveCount(6);
    await expect(page.locator(".desk-orders li")).toHaveCount(1);
    if (isMobile) {
      await expect(page.locator(".desk-body h2")).toHaveText([
        ...(reviewer ? ["审批待办"] : []), "常用入口", "最近兑换", "个人钱包",
      ]);
      await expect(page.locator(".desk-queue a")).toHaveCount(reviewer ? 5 : 0);
      if (!reviewer) {
        await expect(page.locator(".desk-review")).toHaveCount(0);
        expect(reads.some(path => path.startsWith("/api/v1/approval/items"))).toBe(false);
      }
      for (const link of await page.locator(".desk-shortcuts a").all()) {
        expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      const wallet = page.locator(".desk-wallet-tally");
      await wallet.scrollIntoViewIfNeeded();
      await expect(wallet).toBeInViewport({ ratio: 0.99 });
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
      const shortcut = page.locator(".desk-shortcuts a").last();
      await expect(shortcut).toHaveAttribute("href", "/wallet");
      await shortcut.tap();
      await expect(page).toHaveURL("/wallet");
      return;
    }
    await expect(page.locator(".desk-queue a")).toHaveCount(reviewer ? 12 : 0);

    const essentials = page.locator([
      ".desk-summary-item", ".desk-review", ".desk-metrics button", ".desk-wallet",
      ".desk-wallet-tally", ".desk-wallet-rate", ".desk-wallet-rate-scale",
    ].join(", "));
    for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await page.locator(".desk-side").evaluate(el => { el.scrollTop = 0; });
      const pageSize = await page.evaluate(() => ({
        height: document.documentElement.scrollHeight,
        width: document.documentElement.scrollWidth,
      }));
      expect.soft(pageSize.height, `${width}×${height}: document height`).toBeLessThanOrEqual(height + 1);
      expect.soft(pageSize.width, `${width}×${height}: document width`).toBeLessThanOrEqual(width);
      const clipped = await essentials.evaluateAll(elements => new Promise<string[]>(resolve => {
        const observer = new IntersectionObserver(entries => {
          observer.disconnect();
          resolve(entries.filter(entry => entry.intersectionRatio < 0.99)
            .map(entry => entry.target.textContent?.trim().slice(0, 50) || entry.target.className));
        });
        elements.forEach(element => observer.observe(element));
      }));
      expect.soft(clipped, `${width}×${height}: clipped workspace content`).toEqual([]);
      await expect(page.locator(".desk-orders li").first()).toBeInViewport({ ratio: 0.99 });
      await page.locator(".desk-shortcuts a").last().focus();
      await expect(page.locator(".desk-shortcuts a").last()).toBeInViewport({ ratio: 0.99 });
      await page.locator(".desk-orders li").last().scrollIntoViewIfNeeded();
      await expect(page.locator(".desk-orders li").last()).toBeInViewport({ ratio: 0.99 });
      expect.soft(await page.evaluate(() => scrollY)).toBe(0);
      if (reviewer) {
        await page.locator(".desk-metrics button").first().focus();
        const last = page.locator(".desk-queue a").last();
        await last.focus();
        await expect(last).toBeInViewport({ ratio: 0.98 });
        expect.soft(await page.evaluate(() => scrollY), "focusing the queue must keep the page in place").toBe(0);
      }
    }
  });

  test(`工作台卡片按比例排版，窄屏完整展示（${reviewer ? "审批员" : "普通成员"}）`, async ({ page }) => {
    await setup(page, { allowed: reviewer, emptyApprovalView: "fulfillment" });
    await mockCompleteWalletCharacters(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/workspace");
    await expect(page.locator(".desk-orders li")).toHaveCount(1);
    await expect(page.locator(".desk-isk strong")).toHaveText("1,234,567,890");
    const summaries = page.locator(".desk-summary-item");
    await expect(summaries).toHaveCount(3);
    for (const summary of await summaries.all()) {
      const rect = (await summary.boundingBox())!;
      expect(Math.abs(rect.height - rect.width / 6)).toBeLessThan(1);
    }
    if (reviewer) {
      const card = (await page.locator(".desk-review").boundingBox())!;
      expect(1000 - card.y - card.height).toBeLessThanOrEqual(48);
      const last = page.locator(".desk-queue a").last();
      await last.focus();
      await expect(last).toBeInViewport({ ratio: 0.95 });
    }
    for (const [width, height] of [[1280, 720], [1366, 768], [1440, 1000], [1920, 990], [2560, 1350], [3840, 2070]]) {
      await page.setViewportSize({ width, height });
      const shortDesktop = reviewer && height <= 900;
      await expect(page.locator(".desk-taskflow .desk-launch-slot")).toHaveCount(shortDesktop ? 1 : 0);
      await page.locator(".desk-side").evaluate(el => { el.scrollTop = 0; });
      await expect(page.locator(".desk-body h2")).toHaveText(reviewer
        ? shortDesktop ? ["审批待办", "常用入口", "个人钱包", "最近兑换"] : ["审批待办", "个人钱包", "最近兑换", "常用入口"]
        : ["个人钱包", "最近兑换", "常用入口"]);
      const wallet = (await page.locator(".desk-wallet .desk-panel").boundingBox())!;
      const net = (await page.locator(".desk-wallet-tally").boundingBox())!;
      const scale = (await page.locator(".desk-wallet-rate-scale").boundingBox())!;
      const walletGap = wallet.y + wallet.height - Math.max(net.y + net.height, scale.y + scale.height);
      expect(walletGap, `wallet bottom padding at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(walletGap, `wallet bottom padding at ${width}px`).toBeLessThanOrEqual(32);
      const shortcuts = page.locator(".desk-launch");
      const orders = page.locator(".desk-orders-panel .desk-panel");
      const launchRect = (await shortcuts.boundingBox())!;
      const ordersRect = (await orders.boundingBox())!;
      const sideRect = (await page.locator(".desk-side").boundingBox())!;
      const summaryCells = await summaries.evaluateAll(cards => cards.map(card => {
        const { left, right, height } = card.getBoundingClientRect();
        return { left, right, height };
      }));
      const summaryRow = (await page.locator(".desk-summary").boundingBox())!;
      expect(summaryCells[0].left).toBeCloseTo(summaryRow.x, 0);
      expect(summaryCells[2].right).toBeCloseTo(summaryRow.x + summaryRow.width, 0);
      for (const [index, cell] of summaryCells.entries()) {
        expect(cell.height, `summary ${index} at ${width}px`).toBeLessThanOrEqual(88);
        if (index) expect(cell.left - summaryCells[index - 1].right).toBeCloseTo(8, 0);
      }
      if (reviewer) {
        const reviewRect = (await page.locator(".desk-review").boundingBox())!;
        expect(wallet.height, `compact wallet at ${width}px`).toBeLessThanOrEqual(width < 1920 ? 440 : 380);
        expect(wallet.y).toBeCloseTo(reviewRect.y, 0);
        expect(wallet.x).toBeGreaterThan(reviewRect.x + reviewRect.width);
        expect(ordersRect.x).toBeCloseTo(wallet.x, 0);
        expect(ordersRect.y - wallet.y - wallet.height).toBeCloseTo(18, 0);
        if (shortDesktop) {
          expect(launchRect.x).toBeCloseTo(reviewRect.x, 0);
          expect(launchRect.y - reviewRect.y - reviewRect.height).toBeCloseTo(18, 0);
          expect(launchRect.y + launchRect.height).toBeCloseTo(sideRect.y + sideRect.height, 0);
        } else {
          expect(reviewRect.y + reviewRect.height).toBeCloseTo(sideRect.y + sideRect.height, 0);
          expect(launchRect.x).toBeCloseTo(wallet.x, 0);
          expect(launchRect.y - ordersRect.y - ordersRect.height).toBeCloseTo(18, 0);
        }
        expect(height - sideRect.y - sideRect.height).toBeLessThanOrEqual(48);
      } else {
        expect(ordersRect.y).toBeCloseTo(wallet.y, 0);
        expect(ordersRect.x).toBeGreaterThan(wallet.x + wallet.width);
        expect(ordersRect.x).toBeCloseTo(launchRect.x, 0);
        expect(launchRect.y - ordersRect.y - ordersRect.height).toBeCloseTo(18, 0);
        expect(sideRect.y + sideRect.height).toBeCloseTo(wallet.y + wallet.height, 0);
        expect(height - wallet.y - wallet.height).toBeLessThanOrEqual(48);
      }
      const cardHeight = (await orders.boundingBox())!.height;
      const wrapperHeight = (await page.locator(".desk-orders-panel").boundingBox())!.height;
      expect((await shortcuts.boundingBox())!.height, `shortcuts at ${width}px`).toBeLessThanOrEqual(220);
      expect(cardHeight, `orders at ${width}px`).toBeGreaterThanOrEqual(144);
      expect(Math.abs(wrapperHeight - cardHeight), `orders wrapper at ${width}px`).toBeLessThanOrEqual(1);
      // Reset focus after restoring the scroll position for each viewport.
      await page.locator(".desk-summary a").first().focus();
      await page.locator(".desk-shortcuts a").last().focus();
      await expect(page.locator(".desk-shortcuts a").last()).toBeInViewport({ ratio: 0.99 });
      await orders.locator("li").scrollIntoViewIfNeeded();
      await expect(orders.locator("li")).toBeInViewport({ ratio: 0.99 });
      if (reviewer && width >= 2560) {
        const review = page.getByRole("region", { name: "审批待办" });
        const card = (await review.boundingBox())!;
        const last = review.locator(".desk-queue li").last();
        await last.scrollIntoViewIfNeeded();
        await expect(last).toBeInViewport({ ratio: 0.99 });
        const row = (await last.boundingBox())!;
        expect(card.y + card.height - row.y - row.height, `review contains last row at ${width}px`).toBeGreaterThanOrEqual(0);
        await review.getByRole("button", { name: "待发放 0" }).click();
        await expect(review.getByText("当前分类暂无待办")).toBeVisible();
        expect((await page.locator(".desk-wallet").boundingBox())!.y).toBeCloseTo(wallet.y, 0);
        await review.getByRole("button", { name: "待审批 27" }).click();
        await expect(review.locator(".desk-queue li")).toHaveCount(12);
      }
    }
    for (const width of [1440, 1200, 375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await expect(page.locator(".desk-body")).toHaveAttribute(
        "data-layout", width >= 1200 ? "wide" : reviewer ? "review" : "member",
      );
      await expect(page.locator(".desk-taskflow .desk-launch-slot")).toHaveCount(reviewer && width >= 1200 ? 1 : 0);
      const protectedContent = [
        [".desk-launch", ".desk-shortcuts a"],
        [".desk-wallet .desk-panel", ".desk-wallet-rate-scale"],
        [".desk-wallet .desk-panel", ".desk-wallet-tally"],
      ];
      for (const [panel, field] of protectedContent) {
        const card = (await page.locator(panel).boundingBox())!;
        const content = (await page.locator(field).last().boundingBox())!;
        expect(content.x, `${field} at ${width}px`).toBeGreaterThanOrEqual(card.x);
        expect(content.y).toBeGreaterThanOrEqual(card.y);
        expect(content.x + content.width).toBeLessThanOrEqual(card.x + card.width);
        expect(content.y + content.height).toBeLessThanOrEqual(card.y + card.height);
      }
      if (width < 820) {
        for (const selector of [".desk-shortcuts", ".desk-wallet .desk-panel", ".desk-orders", ...(reviewer ? [".desk-queue"] : [])]) {
          const content = page.locator(selector);
          expect(await content.evaluate(el => el.scrollHeight - el.clientHeight), selector).toBeLessThanOrEqual(1);
        }
      }
      await expect(page.locator(".desk-wallet-speed strong")).toHaveCount(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });
}

test.describe("笔记本 1080p 系统 120% 缩放与手机短屏", () => {
  // Apply laptop scaling only on desktop. Keep the phone project's device metrics.
  test.use({
    viewport: async ({ isMobile, viewport }, provide) =>
      provide(isMobile ? viewport : { width: 1600, height: 780 }),
    deviceScaleFactor: async ({ isMobile, deviceScaleFactor }, provide) =>
      provide(isMobile ? deviceScaleFactor : 1.2),
  });

  for (const reviewer of [true, false]) {
    test(`笔记本首屏容纳卡片，手机可滚动查看全部兑换记录（${reviewer ? "审批员" : "普通成员"}）`, async ({ page, isMobile }) => {
      await setup(page, { allowed: reviewer });
      await mockCompleteWalletCharacters(page);
      await page.route("**/api/v1/exchange/rewards/orders?**", route => route.fulfill({ json: { data: {
        items: Array.from({ length: 5 }, (_, index) => ({
          id: String(index + 1), version: "1", type_id: "34", name: "GNV.救世两套炮与舰船配装奖励", quantity: 1,
          recipient_id: "124", recipient_name: "Main Pilot", coins_minor: 10000, isk_per_coin: 10000,
          isk_value: 1000000, state: "fulfilled", note: "", created_at: "2026-09-21T03:00:00Z",
        })), next_cursor: "",
      } } }));
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/workspace");
      await expect(page.locator(".desk-wallet-tally strong")).toHaveText("2,000,000,000");
      await expect(page.locator(".desk-orders li")).toHaveCount(5);
      await expect(page.locator(".desk-shortcuts a")).toHaveCount(6);

      if (isMobile) {
        const orders = page.locator(".desk-orders");
        const last = orders.locator("li").last();
        await expect(last).toContainText("GNV.救世两套炮与舰船配装奖励");
        await expect(last.locator(".desk-order-state")).toHaveText("已发放");
        await expect(page.locator(".desk-queue a")).toHaveCount(reviewer ? 5 : 0);
        for (const [width, height] of [[320, 568], [667, 375]]) {
          await page.setViewportSize({ width, height });
          await expect(page.locator(".desk-body")).toHaveAttribute("data-layout", reviewer ? "review" : "member");
          await expect.poll(() => orders.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
          await last.scrollIntoViewIfNeeded();
          await expect(last).toBeInViewport({ ratio: 0.99 });
          expect(await orders.locator("li").evaluateAll(rows =>
            rows.every(row => row.scrollWidth <= row.clientWidth + 1),
          )).toBe(true);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
        await page.locator(".desk-wallet .desk-more").tap();
        await expect(page).toHaveURL("/wallet");
        return;
      }

      for (const [width, height] of [[1600, 900], [1600, 860], [1600, 820], [1600, 780], [1600, 740], [1600, 700], [1536, 740], [1440, 760], [1280, 720]]) {
        await page.setViewportSize({ width, height });
        await expect(page.locator(".desk-body")).toHaveAttribute("data-layout", "wide");
        await expect(page.locator(".desk-taskflow .desk-launch-slot")).toHaveCount(reviewer ? 1 : 0);
        const side = page.locator(".desk-side");
        await expect.poll(() => side.evaluate(el => el.scrollHeight - el.clientHeight),
          { message: `${width}×${height}: all auxiliary cards fit without rail scrolling` },
        ).toBeLessThanOrEqual(1);
        for (const selector of [
          ".desk-summary", ".desk-wallet-tally", ".desk-wallet-rate-scale",
          ".desk-orders-panel h2", ".desk-shortcuts a",
        ]) {
          for (const element of await page.locator(selector).all()) {
            await expect(element).toBeInViewport({ ratio: 0.99 });
          }
        }
        await expect(page.locator(".desk-orders li").first()).toBeInViewport({ ratio: 0.99 });
        const size = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
          scroll: scrollY,
        }));
        expect(size.width).toBeLessThanOrEqual(width);
        expect(size.height).toBeLessThanOrEqual(height + 1);
        expect(size.scroll).toBe(0);
      }
    });
  }
});

test("宽屏和手机的键盘顺序跟随卡片排布", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 2560, height: 1350 });
  await openPendingQueue(page);
  const records = page.locator(".desk-queue a");
  await expect(records).toHaveCount(12);
  await records.last().focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".desk-wallet .desk-more")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".desk-orders-panel .desk-more")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".desk-shortcuts a").first()).toBeFocused();

  await page.setViewportSize({ width: 1600, height: 740 });
  await expect(page.locator(".desk-taskflow .desk-launch-slot")).toHaveCount(1);
  await records.last().focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".desk-shortcuts a").first()).toBeFocused();
  await page.locator(".desk-shortcuts a").last().focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".desk-wallet .desk-more")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".desk-orders-panel .desk-more")).toBeFocused();

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator(".desk-body h2")).toHaveText(["审批待办", "常用入口", "最近兑换", "个人钱包"]);
  await expect(records).toHaveCount(5);
  await records.last().focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".desk-shortcuts a").first()).toBeFocused();
});

test("切换成员菜单时侧栏与正文宽度保持一致", async ({ page, isMobile }) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (!isMobile) {
    await page.setViewportSize({ width: 1360, height: 640 });
    // Use a classic scrollbar even when Chromium would normally overlay it.
    await page.addInitScript(() => {
      const css = document.createElement("style");
      css.textContent = "::-webkit-scrollbar { width: 16px; }";
      document.documentElement.append(css);
    });
  }
  await page.goto("/workspace");
  await expect(page.locator(".desk-queue li")).toHaveCount(isMobile ? 5 : 12);

  const sidebar = page.locator("#member-sidebar");
  const nav = page.getByRole("navigation", { name: "主导航" });
  const shell = page.locator(".main-shell");
  const measure = async () => ({
    rail: (await sidebar.boundingBox())!.width,
    contentX: (await shell.boundingBox())!.x,
    contentWidth: (await shell.boundingBox())!.width,
  });
  const initial = await measure();
  const menu = sidebar.getByRole("button", { name: "菜单", exact: true });
  if (isMobile) {
    await menu.tap();
    await expect(nav).toBeVisible();
    expect(await measure()).toEqual(initial);
  }

  const finance = nav.getByRole("button", { name: "资产服务" });
  if (isMobile) await finance.tap();
  else await finance.click();
  await expect(finance).toHaveAttribute("aria-expanded", "true");
  expect(await measure()).toEqual(initial);

  const help = nav.getByRole("link", { name: "使用帮助" });
  if (isMobile) await help.tap();
  else await help.click();
  await expect(page.getByRole("heading", { level: 1, name: "使用帮助" })).toBeVisible();
  if (isMobile) await expect(nav).toBeHidden();
  expect(await measure()).toEqual(initial);

  const workspace = nav.getByRole("link", { name: "工作台" });
  if (isMobile) {
    await menu.tap();
    await workspace.tap();
    await expect(nav).toBeHidden();
  } else await workspace.click();
  await expect(page.locator(".desk-queue li")).toHaveCount(isMobile ? 5 : 12);
  expect(await measure()).toEqual(initial);
});

test("审批待办为空时桌面两栏对齐", async ({ page }, info) => {
  await setup(page, { empty: true });
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto("/workspace");
  await expect(page.getByText("当前分类暂无待办")).toBeVisible();
  const review = (await page.locator(".desk-review").boundingBox())!;
  const wallet = (await page.locator(".desk-wallet").boundingBox())!;
  const shortcuts = (await page.locator(".desk-launch").boundingBox())!;
  const orders = (await page.locator(".desk-orders-panel .desk-panel").boundingBox())!;
  expect(wallet.y).toBeCloseTo(review.y, 0);
  expect(wallet.x).toBeGreaterThan(review.x + review.width);
  expect(orders.y - wallet.y - wallet.height).toBeCloseTo(18, 0);
  expect(shortcuts.y - orders.y - orders.height).toBeCloseTo(18, 0);
  expect(shortcuts.y + shortcuts.height).toBeCloseTo(review.y + review.height, 0);
  await page.locator(".desk-body").screenshot({ path: info.outputPath("short-review.png") });
});

async function setupQueueLayout(page: Page, initialCount: number) {
  await setup(page);
  await mockCompleteWalletCharacters(page);
  let maximum = initialCount;
  await page.route("**/api/v1/approval/items?**", route => {
    const view = new URL(route.request().url()).searchParams.get("view");
    const pending = Math.min(maximum, 2);
    const count = view === "exceptions" ? maximum : view === "pending" ? pending : 0;
    const items = Array.from({ length: count }, (_, index) => ({
      source: "welfare", id: String(index + 1), version: "1", account_id: "someone-else",
      corporation_id: "10", applicant: "Member Main", kind: "solo", state: "submitted",
      status: "", recipient: "Recipient", title: "PVP补损", reference: "WF-test",
      amount_minor: 1000, unit: "isk", time: "2026-09-21T03:00:00Z", action: "", actions: [], payload: {},
    }));
    return route.fulfill({ json: { data: {
      items, counts: { pending, fulfillment: 0, exceptions: maximum, information: 0, history: 99 },
      next_cursor: "", unavailable: [],
    } } });
  });
  return (count: number) => { maximum = count; };
}

for (const count of [10, 2, 1, 0]) {
  test(`切换待办分类时桌面审批卡和后续卡片固定，手机按当前内容排版（${count} 条异常）`, async ({ page }) => {
    await setupQueueLayout(page, count);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/workspace");
    const review = page.getByRole("region", { name: "审批待办" });
    await expect(review.getByRole("button", { name: `异常 ${count}` })).toBeVisible();
    await review.getByRole("button", { name: `异常 ${count}` }).click();
    await expect(review.locator(".desk-queue li")).toHaveCount(count);
    const regularCard = (await review.boundingBox())!;
    const regularSide = (await page.locator(".desk-side").boundingBox())!;
    expect(regularCard.y + regularCard.height).toBeCloseTo(regularSide.y + regularSide.height, 0);
    const wallet = page.locator(".desk-wallet");
    const top = (await wallet.boundingBox())!.y;
    await review.getByRole("button", { name: "待发放 0" }).click();
    await expect(review.getByText("当前分类暂无待办")).toBeVisible();
    expect((await review.boundingBox())!.height).toBeCloseTo(regularCard.height, 0);
    expect((await wallet.boundingBox())!.y).toBeCloseTo(top, 0);
    await page.setViewportSize({ width: 2560, height: 1350 });
    await expect(page.locator(".desk-body h2")).toHaveText(["审批待办", "个人钱包", "最近兑换", "常用入口"]);
    await expect(review.getByRole("button", { name: "待发放 0" })).toHaveAttribute("aria-pressed", "true");
    await expect(review.getByText("当前分类暂无待办")).toBeVisible();
    const emptyCard = (await review.boundingBox())!;
    const nextCard = (await page.locator(".desk-side").boundingBox())!;
    expect(nextCard.y + nextCard.height).toBeCloseTo(emptyCard.y + emptyCard.height, 0);
    expect((await wallet.boundingBox())!.y).toBeCloseTo(emptyCard.y, 0);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator(".desk-body h2")).toHaveText(["审批待办", "常用入口", "最近兑换", "个人钱包"]);
    await expect(review.getByRole("button", { name: "待发放 0" })).toHaveAttribute("aria-pressed", "true");
    await review.getByRole("button", { name: `异常 ${count}` }).click();
    await expect(review.locator(".desk-queue li")).toHaveCount(Math.min(count, 5));
    expect(await review.locator(".desk-queue").evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  });
}

for (const [width, height] of [[1920, 990], [2560, 1350], [3840, 2070]]) {
  test(`切换待办分类时长列表可滚动，审批卡和最近兑换位置固定（${width}px）`, async ({ page }) => {
    const setMaximum = await setupQueueLayout(page, 24);
    await page.setViewportSize({ width, height });
    await page.goto("/workspace");
    const review = page.getByRole("region", { name: "审批待办" });
    const orders = page.locator(".desk-orders-panel .desk-panel");
    const queue = review.locator(".desk-queue");
    await expect(orders.locator("li")).toHaveCount(1);
    await review.getByRole("button", { name: "异常 24" }).click();
    await expect(queue.locator("li")).toHaveCount(20);
    const initial = (await review.boundingBox())!;
    const ordersTop = (await orders.boundingBox())!.y;
    for (const [category, count] of [["待审批 2", 2], ["待发放 0", 0], ["异常 24", 20]] as const) {
      await review.getByRole("button", { name: category }).click();
      await expect(queue.locator("li")).toHaveCount(count);
      if (count === 0) await expect(queue.getByText("当前分类暂无待办")).toBeVisible();
      const card = (await review.boundingBox())!;
      expect(card.height, `审批高度 ${width}px ${category}`).toBeCloseTo(initial.height, 0);
      expect(card.width).toBeCloseTo(initial.width, 0);
      expect(card.x).toBeCloseTo(initial.x, 0);
      expect(card.y).toBeCloseTo(initial.y, 0);
      expect((await orders.boundingBox())!.y, `最近兑换位置 ${width}px ${category}`).toBeCloseTo(ordersTop, 0);
    }
    if (width === 1920) {
      expect(await queue.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(1);
      const last = queue.locator("li").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 0.99 });
      expect(await queue.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      expect(await page.evaluate(() => scrollY)).toBe(0);
      for (const remaining of [2, 0]) {
        setMaximum(remaining);
        await page.reload();
        await review.getByRole("button", { name: `异常 ${remaining}` }).click();
        await expect(queue.locator("li")).toHaveCount(remaining);
        await expect(orders.locator("li")).toHaveCount(1);
        expect((await review.boundingBox())!.height, `刷新后剩余 ${remaining} 条时的审批高度`).toBeCloseTo(initial.height, 0);
        expect((await orders.boundingBox())!.y, `刷新后剩余 ${remaining} 条时的最近兑换位置`).toBeCloseTo(ordersTop, 0);
      }
    }
  });
}

test("钱包无快照与PAP失败不冒充零值", async ({ page }) => {
  await setup(page);
  await page.route("**/api/v1/attendance/alliance-pap", (r) =>
    r.fulfill({ status: 503, json: { error: { message: "Unavailable" } } }),
  );
  await page.route("**/api/v1/wallet/summary?**", (r) =>
    r.fulfill({ json: { data: { items: [
      { owner_id: "124", balance: null, observed_at: null, income: "0", expense: "0" },
      { owner_id: "125", balance: null, observed_at: null, income: "0", expense: "0" },
    ] } } }),
  );
  await page.goto("/workspace");
  const pap = page.locator('.desk-summary a[href="/attendance?view=alliance-pap"]');
  await expect(pap).toContainText("数据暂不可用");
  await expect(pap.locator(".desk-summary-value strong")).toHaveText("—");
  await expect(page.locator(".desk-isk strong")).toHaveText("—");
  await expect(page.locator(".desk-isk").getByRole("status")).toContainText("已读取 0/5 个角色钱包");
});

test("全部钱包精确合计，缺少单角色快照只显示已读取余额", async ({ page }) => {
  await setup(page);
  await page.route("**/api/v1/identity/characters", (r) =>
    r.fulfill({
      json: {
        data: {
          characters: [
            { id: "124", name: "Main Pilot", is_main: true, status: "active" },
            { id: "125", name: "Alt Pilot", is_main: false, status: "active" },
          ],
        },
      },
    }),
  );
  await page.route("**/api/v1/wallet/summary?**", (r) =>
    r.fulfill({ json: { data: { items: [
      { owner_id: "124", balance: "0.7", observed_at: "2026-09-21T03:00:00Z", income: "1", expense: "0" },
      { owner_id: "125", balance: "0.5", observed_at: "2026-09-21T03:00:00Z", income: "0", expense: "1" },
    ] } } }),
  );
  await page.goto("/workspace");
  await expect(page.locator(".desk-isk")).toContainText("全部角色合计（ISK）");
  await expect(page.locator(".desk-isk strong")).toHaveText("1");
  await page.route("**/api/v1/wallet/summary?**", (r) =>
    r.fulfill({ json: { data: { items: [
      { owner_id: "124", balance: "0.7", observed_at: "2026-09-21T03:00:00Z", income: "1", expense: "0" },
      { owner_id: "125", balance: null, observed_at: null, income: "0", expense: "0" },
    ] } } }),
  );
  await page.reload();
  await expect(page.locator(".desk-isk")).toContainText(
    "已读取余额合计（ISK）",
  );
  await expect(page.locator(".desk-isk strong")).toHaveText("0");
});

test("部分失败不显示错误零值，空状态独立展示", async ({ page }) => {
  await setup(page, { partial: true, empty: true });
  await page.goto("/workspace");
  await expect(page.getByRole("alert")).toContainText("部分待办暂不可用");
  await expect(page.locator(".desk-metrics strong")).toHaveText([
    "—",
    "—",
    "—",
    "—",
  ]);
  await expect(page.locator(".desk-queue")).toContainText("暂无可显示的待办");
  await expect(page.getByText("暂无兑换记录")).toBeVisible();
});

test("有业务审批权限的专员可查看待办并进入已授权详情", async ({ page }) => {
  const reads = await setup(page, { allowed: true, administrator: false });
  await page.goto("/workspace");
  await expect(page.getByRole("button", { name: "待审批 27" })).toBeVisible();
  await expect(page.locator(".desk-queue a").first()).toHaveAttribute(
    "href", "/approvals?source=welfare&id=1",
  );
  expect(reads.some((p) => p.startsWith("/api/v1/approval/items?view=pending"))).toBe(true);
});

test("普通成员按桌面和手机布局查看钱包、入口和兑换", async ({ page }, info) => {
  const reads = await setup(page, { allowed: false });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: info.project.name === "desktop" ? 1440 : 390, height: 950 });
  await page.goto("/workspace");
  await expect(page.locator(".desk-summary a")).toHaveCount(3);
  await expect(page.locator(".desk-orders")).toContainText("巡洋舰配装奖励");
  const sections = page.locator(".desk-body > * h2");
  await expect(sections).toHaveText(info.project.name === "desktop"
    ? ["个人钱包", "最近兑换", "常用入口"]
    : ["常用入口", "最近兑换", "个人钱包"]);
  const shortcuts = (await page.locator(".desk-launch").boundingBox())!;
  const orders = (await page.locator(".desk-orders-panel").boundingBox())!;
  if (info.project.name === "desktop") {
    expect(shortcuts.y - orders.y - orders.height).toBeCloseTo(18, 0);
    expect(orders.x).toBeCloseTo(shortcuts.x, 0);
  } else {
    expect(orders.y).toBeGreaterThanOrEqual(shortcuts.y + shortcuts.height);
  }
  expect(reads.some((p) => p.startsWith("/api/v1/approval/items"))).toBe(false);
  await page.screenshot({ path: info.outputPath("member-workspace.png"), fullPage: true });
});

test("窄栏中的兑换名称、金额和状态留在卡片内", async ({ page }, info) => {
  await setup(page, { language: "en" });
  await page.route("**/api/v1/identity/characters", route =>
    route.fulfill({ json: { data: { characters: [] } } }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  const longName = "CruiserFitting".repeat(10);
  await page.route("**/api/v1/exchange/rewards/orders?**", (route) =>
    route.fulfill({ json: { data: {
      items: Array.from({ length: 5 }, (_, index) => ({
        id: String(index + 1), version: "1", type_id: "34", name: longName, quantity: 1,
        recipient_id: "124", recipient_name: "Member".repeat(9),
        coins_minor: Number.MAX_SAFE_INTEGER, isk_per_coin: 10_000,
        isk_value: 1_000_000, state: "cancel_requested", note: "",
        created_at: "2026-09-21T03:00:00Z",
      })),
      next_cursor: "",
    } } }),
  );
  await page.goto("/workspace");
  const list = page.locator(".desk-orders");
  const order = list.locator("li").first();
  await expect(list.locator("li")).toHaveCount(5);
  await expect(order).toContainText(longName);
  await page.setViewportSize({ width: 1920, height: 990 });
  // ResizeObserver moves the orders into a new column after the viewport changes.
  await expect(page.locator(".desk-body")).toHaveAttribute("data-layout", "wide");
  await expect(list.locator("li")).toHaveCount(5);
  await expect.poll(() => list.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  const lastState = list.locator(".desk-order-state").last();
  await lastState.scrollIntoViewIfNeeded();
  await expect(lastState).toBeInViewport({ ratio: 0.99 });
  expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.setViewportSize({ width: 2560, height: 1350 });
  await expect(page.locator(".desk-body h2")).toHaveText(["Review tasks", "Personal wallet", "Recent redemptions", "Quick access"]);
  const wallet = page.locator(".desk-wallet .desk-panel");
  await expect(wallet.locator(".desk-empty")).toBeVisible();
  const review = (await page.locator(".desk-review").boundingBox())!;
  expect((await wallet.boundingBox())!.y).toBeCloseTo(review.y, 0);
  expect((await wallet.boundingBox())!.x).toBeGreaterThan(review.x + review.width);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator(".desk-queue li").first()).toBeInViewport({ ratio: 0.98 });
  expect(await page.evaluate(() => scrollY)).toBe(0);
  for (const width of [1100, 390, 320, 280]) {
    await page.setViewportSize({ width, height: 900 });
    const clippedFields = await order.evaluate((row) => {
      const bounds = row.getBoundingClientRect();
      return Array.from(row.children).filter((field) => {
        const content = document.createRange();
        content.selectNodeContents(field);
        return Array.from(content.getClientRects()).some(
          (rect) => rect.left < bounds.left - 1 || rect.right > bounds.right + 1,
        );
      }).map((field) => field.textContent);
    });
    expect(clippedFields, `width ${width}px`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.locator(".desk-orders-panel").screenshot({ path: info.outputPath("narrow-redemptions.png") });
});

test("联盟PAP要求配置与军团PAP统计分开", async ({ page }, info) => {
  await setup(page);
  let points = 3,
    version = 1;
  await page.route("**/api/v1/attendance/pap-requirement", async (r) => {
    if (r.request().method() === "POST") {
      expect(r.request().headers()["x-csrf-token"]).toBe("csrf");
      const b = r.request().postDataJSON();
      expect(b.version).toBe(String(version));
      points = b.monthly_points;
      version++;
      return r.fulfill({ json: { data: { saved: true } } });
    }
    return r.fulfill({
      json: {
        data: {
          source: "alliance",
          monthly_points: points,
          version: String(version),
          can_manage: true,
        },
      },
    });
  });
  await page.goto("/attendance?view=pap");
  await expect(
    page.getByRole("heading", { name: "军团 PAP 明细", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".pap-requirement")).toHaveCount(0);
  await page.getByRole("tab", { name: "联盟 PAP", exact: true }).click();
  await expect(page.getByRole("img", { name: /本月联盟 PAP/ })).toHaveCount(1);
  await page
    .getByRole("button", { name: "集结分要求配置", exact: true })
    .click();
  await page
    .getByRole("spinbutton", { name: "每人每月最低联盟 PAP" })
    .fill("151");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".pap-requirement")).toContainText("联盟 PAP");
  await page.getByRole("tab", { name: "军团 PAP", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "军团 PAP 明细", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("attendance-pap.png"),
    fullPage: true,
  });
  await page.goto("/workspace");
  await expect(
    page.locator(".desk-summary").filter({ hasText: "联盟 PAP" }),
  ).toBeVisible();
});

test("联盟PAP要求不可用时不伪造军团PAP达标图", async ({ page }) => {
  await setup(page);
  let points = 0;
  await page.route("**/api/v1/attendance/pap?**", (r) =>
    r.fulfill({
      json: {
        data: {
          points,
          events: 1,
          participations: 1,
          rows: [],
          more: false,
        },
      },
    }),
  );
  await page.route("**/api/v1/attendance/pap-requirement", (r) =>
    r.fulfill({ status: 503, json: { error: { message: "Unavailable" } } }),
  );
  await page.goto("/workspace");
  await expect(page.getByText("集结分要求暂不可用")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  const pap = page.locator('.desk-summary a[href="/attendance?view=alliance-pap"]');
  await expect(pap.locator(".desk-summary-value strong")).toHaveText("3");
  await expect(pap.getByRole("img")).toHaveCount(0);
});

for (const language of ["zh-CN", "en"])
  test(`工作台响应式 ${language}`, async ({ page, isMobile }, info) => {
    await setup(page, { language });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto("/workspace");
    await expect(page.locator(".desk-queue li")).toHaveCount(isMobile ? 5 : 12);
    await expect(page.locator('.desk-metrics button[aria-pressed="true"]'))
      .toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    for (const width of [1440, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      const buttons = page.locator(".desk-metrics button");
      expect(
        await buttons
          .first()
          .evaluate((el) => el.getBoundingClientRect().height),
      ).toBeGreaterThanOrEqual(44);
      await page.screenshot({
        path: info.outputPath(`workspace-${language}-${width}.png`),
        fullPage: true,
      });
    }
  });

test("联盟图表遵循配置门槛，完整钱包显示真实收支速度", async ({ page }, info) => {
  await setup(page, { administrator: false });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.route("**/api/v1/attendance/pap-requirement", (r) =>
    r.fulfill({
      json: {
        data: {
          source: "alliance",
          monthly_points: 5,
          version: "2",
          can_manage: false,
        },
      },
    }),
  );
  await page.route("**/api/v1/identity/characters", (r) =>
    r.fulfill({
      json: {
        data: {
          characters: [
            { id: "124", name: "Main Pilot", is_main: true, status: "active" },
            { id: "125", name: "Alt Pilot", is_main: false, status: "active" },
          ],
        },
      },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/workspace");
  await expect(
    page.getByRole("img", { name: "本月联盟 PAP: 3 / 5 PAP" }),
  ).toBeVisible();
  await expect(page.getByText("还差 2 PAP")).toBeVisible();
  await expect(
    page.locator(".desk-wallet-speed strong").first(),
  ).not.toHaveText("—");
  const amounts = await page
    .locator(".desk-wallet-speed strong")
    .allTextContents();
  expect(
    Number(amounts[0].replaceAll(",", "")) /
      Number(amounts[1].replaceAll(",", "")),
  ).toBeCloseTo(3, 5);
  const wallet = page.locator(".desk-wallet");
  const total = wallet.locator(".desk-isk");
  const income = wallet.locator(".desk-wallet-speed > div").first();
  const expense = wallet.locator(".desk-wallet-speed > div").last();
  const monthly = wallet.locator(".desk-wallet-monthly");
  await expect(wallet).not.toContainText("Main Pilot");
  await expect(wallet).not.toContainText("Alt Pilot");
  await expect(wallet.locator("img, a[href*='owner=']")).toHaveCount(0);
  await expect(wallet.getByRole("link", { name: "查看全部" })).toHaveAttribute("href", "/wallet");
  await expect(wallet.locator("time")).toHaveCount(0);
  await expect(wallet.getByText("本月日均，不含转账", { exact: false })).toHaveCount(1);

  const statement = wallet.locator(".desk-wallet-statement");
  const net = statement.locator(".desk-wallet-tally");
  const speed = wallet.locator(".desk-wallet-speed");
  await expect(wallet.locator("details, summary")).toHaveCount(0);
  await expect(speed).toBeVisible();
  await expect(net.locator("strong")).toHaveText("2,000,000,000");
  await expect(speed.getByRole("heading", { name: /本月日均/ })).toBeVisible();
  for (const width of [1440, 1366, 1280, 1024, 768, 375, 280]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(statement.getByRole("heading", { name: /本月收支/ })).toBeVisible();
    await expect(monthly.locator("dd:visible")).toHaveCount(4);
    await expect(speed.locator("strong:visible")).toHaveCount(2);
    for (const part of [total, statement, net, monthly, speed]) {
      await expect(part).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    const valueSizes = await wallet
      .locator("strong, .desk-wallet-monthly dd")
      .evaluateAll((values) => values.map((value) => getComputedStyle(value).fontSize));
    const labelSizes = await wallet
      .locator(".desk-isk span, .desk-wallet-rate-label, dt, small, .desk-more")
      .evaluateAll((labels) => labels.map((label) => getComputedStyle(label).fontSize));
    expect([...new Set(valueSizes)]).toEqual(["16px"]);
    expect([...new Set(labelSizes)]).toEqual(["13px"]);
    const panelWidth = (await wallet.boundingBox())!.width;
    const header = (await total.boundingBox())!;
    const bill = (await statement.boundingBox())!;
    const rates = (await speed.boundingBox())!;
    expect(bill.y).toBeGreaterThan(header.y + header.height);
    if (width >= 1280 || panelWidth >= 580) {
      expect(rates.y).toBeCloseTo(bill.y, 0);
      expect(rates.x).toBeGreaterThan(bill.x + bill.width);
    } else {
      expect(rates.y).toBeGreaterThan(bill.y + bill.height);
    }
    const statementLines = (await monthly.boundingBox())!;
    expect((await net.boundingBox())!.y).toBeGreaterThan(statementLines.y + statementLines.height);
    const edges = await statement.locator("dd, .desk-wallet-tally strong").evaluateAll((amounts) =>
      amounts.map((amount) => amount.getBoundingClientRect().right));
    expect(Math.max(...edges) - Math.min(...edges)).toBeLessThan(1);
    const firstRate = (await income.boundingBox())!;
    const lastRate = (await expense.boundingBox())!;
    expect(lastRate.y).toBeGreaterThan(firstRate.y + firstRate.height);
    const bars = await speed.locator(".desk-wallet-rate-track").evaluateAll((tracks) =>
      tracks.map((track) => ({
        start: track.getBoundingClientRect().left,
        width: track.getBoundingClientRect().width,
        fill: track.firstElementChild!.getBoundingClientRect().width,
      })));
    expect(bars).toHaveLength(2);
    expect(bars[0].width).toBeGreaterThan(0);
    expect(bars[0].start).toBeCloseTo(bars[1].start, 0);
    expect(bars[0].width).toBeCloseTo(bars[1].width, 0);
    expect(bars[0].fill).toBeLessThanOrEqual(bars[0].width);
    expect(bars[0].fill).toBeGreaterThan(bars[1].fill);
    expect(bars[1].fill).toBeCloseTo(bars[0].fill / 3, 0);
    const amount = (await income.locator("strong").boundingBox())!;
    const expenseAmount = (await expense.locator("strong").boundingBox())!;
    expect(amount.x + amount.width).toBeCloseTo(expenseAmount.x + expenseAmount.width, 0);
    const track = (await income.locator(".desk-wallet-rate-track").boundingBox())!;
    expect(track.y).toBeGreaterThanOrEqual(amount.y + amount.height);
    for (const amount of await wallet.locator("dd, .desk-wallet-speed strong").all()) {
      expect(await amount.evaluate((el) => {
        const number = document.createRange();
        number.selectNode(el.lastChild!);
        return number.getClientRects().length;
      })).toBe(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await wallet.screenshot({ path: info.outputPath(`wallet-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(monthly).toBeVisible();
  await expect(total).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await wallet.screenshot({ path: info.outputPath("wallet-dark.png") });
});
