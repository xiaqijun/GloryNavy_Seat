import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium, expect as playwrightExpect } from "@playwright/test";
const { origin, limited, dist, actors, cookie, memberID } = JSON.parse(
  readFileSync(0, "utf8"),
);
execFileSync(process.execPath, ["tooling/build-public-home.mjs", "--member", dist], {
  stdio: ["ignore", "inherit", "inherit"],
});
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : process.platform === "win32"
      ? { channel: "msedge" }
      : {},
);
const expect = playwrightExpect.configure({ timeout: 15000 });
const errors = [];
const unavailable = new Set([
  "/api/v1/courier/routes",
  "/api/v1/lp/catalog",
  "/api/v1/eve/public/corporation",
]);
async function pageFor(role, width = 1920, height = 1080, site = origin, display) {
  const context = await browser.newContext({
    viewport: { width, height },
    screen: display?.screen,
    deviceScaleFactor: display?.deviceScaleFactor,
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === site
      ? route.continue()
      : route.abort(),
  );
  if (role)
    await context.addCookies([
      {
        name: cookie,
        value: actors[role],
        url: site,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
  const p = await context.newPage();
  p.setDefaultTimeout(15000);
  p.on("pageerror", (err) => errors.push([p.url().split("#")[1], err.message]));
  p.on("response", (r) => {
    const u = new URL(r.url());
    if (r.status() < 400 || u.origin !== site) return;
    if (r.status() === 503 && unavailable.has(u.pathname)) return;
    if (r.status() === 401 && u.pathname === "/api/v1/identity/session") return;
    if (r.status() === 503 && u.pathname === "/api/v1/identity/session") {
      const { requestStart, responseStart } = r.request().timing();
      console.error("Session 503", {
        requestId: r.headers()["x-request-id"],
        waitMs: requestStart >= 0 && responseStart >= requestStart
          ? Math.round(responseStart - requestStart)
          : undefined,
      });
    }
    errors.push([p.url().split("#")[1], u.pathname, r.status()]);
  });
  return p;
}
const main = (p) => p.locator("main").first();
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function visit(p, path) {
  await p.goto(origin + "/member.html#/" + path, {
    waitUntil: "domcontentloaded",
  });
  await main(p).waitFor();
  await expect(p).toHaveURL(origin + "/member.html#/" + path);
}

const screens = {
  workspace: "当前分类暂无待办",
  requests: "待我处理",
  wallet: "收支构成",
  account: "生成入群绑定码",
  approvals: "暂无符合条件的记录",
  losses: "暂无已同步的损失记录",
  welfare: "暂无军团补损记录",
  exchange: "QA 补给",
  attendance: "QA 外团活动",
  members: "Pilot 303",
  structures: "QA 空间站",
  fittings: "暂无配置方案",
  skills: "待同步",
  contracts: "暂无已同步合同",
  appraisal: "折算比例",
  courier: "快递服务暂不可用",
  loans: "整体借贷信息",
  "loans/operations": "暂无贷款记录",
  lp: "重试",
  feedback: "奖励设置",
  help: "登录与绑定角色",
  operations: "查看审批中心",
  access: "福利专员",
  rewards: "QA 补给",
  sentry: "创建预警密钥",
  sync: "基础资料",
  reminders: "游戏内邮件",
  community: "保存 QQ 配置",
  system: "连接正常",
};
const denied = "当前身份无权查看该页面";
async function check(p, path, label) {
  await visit(p, path);
  // Inactive loan ledgers stay mounted with disabled queries in pending state.
  const area = path === "loans/operations" ? main(p).locator(".mt-loan-cases") : main(p);
  await expect(area, path).toContainText(label);
  await expect(area, path).not.toContainText(
    /正在加载|正在读取|服务响应格式异常|读取失败，请重试/,
  );
  await expect
    .poll(
      () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      { message: path },
    )
    .toBeLessThanOrEqual(1);
}
async function checkLoanLedgers(p, phone) {
  const select = async (name) => {
    if (phone) {
      await button(p, "更多贷款操作").click();
      await p.getByRole("menuitem", { name, exact: true }).click();
    } else {
      await button(p, name).click();
    }
  };
  const cases = main(p).locator(".mt-loan-cases");
  const lending = main(p).locator('.ms-ledger aside[data-ledger="lending"]');
  await expect(cases).toBeVisible();
  await select("出借记录");
  await expect(lending.getByText("暂无出借记录", { exact: true })).toBeVisible();
  await expect(cases).toBeHidden();
  await select("我的贷款");
  await expect(main(p).locator(".ms-ledger aside")).toBeHidden();
  await expect(cases.getByText("暂无贷款记录", { exact: true })).toBeVisible();
}
async function checkReviewTabs(page) {
  const card = page.locator(".lm-review");
  const tabs = card.locator(".mn-segments button");
  const body = card.locator(".lm-review-body");
  const measure = () => card.evaluate(el => {
    const bar = el.querySelector(".mn-segments");
    const buttons = Array.from(bar.querySelectorAll("button"));
    return {
      size: [el.offsetWidth, el.offsetHeight],
      overflow: bar.scrollWidth - bar.clientWidth,
      tabs: buttons.map(b => [b.offsetLeft, b.offsetTop, b.offsetWidth]),
    };
  });
  await expect(tabs).toHaveCount(4);
  await expect(body).toHaveAttribute("aria-busy", "false");
  const before = await measure();
  expect(before.overflow).toBeLessThanOrEqual(1);
  for (const index of [1, 2, 3, 0]) {
    await tabs.nth(index).click();
    await expect(tabs.nth(index)).toHaveAttribute("aria-pressed", "true");
    expect(await measure()).toEqual(before);
    await expect(body).toHaveAttribute("aria-busy", "false");
    expect(await measure()).toEqual(before);
  }
}
async function checkWalletPeriod(page, days) {
  const card = page.locator(".lm-pocket");
  const trigger = card.locator(".lm-period .ui-select-trigger");
  const picker = page.getByRole("dialog", { name: "统计周期" });
  const custom = button(picker, "自定义");
  const openPicker = async () => {
    await trigger.click();
    await expect(picker.getByRole("button")).toHaveText([
      "近 7 天", "近 14 天", "近 30 天", "自定义",
    ]);
    await expect(picker.getByLabel("开始日期")).toHaveCount(0);
    return picker.evaluate(async el => {
      // Measure final bounds, not a frame of the menu's opening scale animation.
      await Promise.all(el.getAnimations().map(animation => animation.finished));
      const rect = el.getBoundingClientRect();
      return { x: rect.x, width: rect.width, fits: rect.left >= 0 && rect.right <= document.documentElement.clientWidth };
    });
  };
  const measure = () => page.locator(".lm-board").evaluate(board =>
    [".lm-inbox", ".lm-pocket", ".lm-period .ui-select-trigger", ".lm-pair", ".lm-board-recent", ".lm-quick"].map(selector => {
      const el = board.querySelector(selector);
      return el && [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight];
    }),
  );
  await expect(card).toContainText("暂无余额记录");
  const before = await measure();
  const original = await openPicker();
  expect(original.fits).toBe(true);
  expect(original.width).toBe(88);
  expect(await measure()).toEqual(before);
  // Hold the next ledger response so a short-lived layout change cannot go unnoticed.
  const gate = Promise.withResolvers();
  await page.route(origin + "/api/v1/wallet/records?**", async route => {
    await gate.promise;
    await route.continue();
  }, { times: 1 });
  try {
    await picker.getByRole("button", { name: `近 ${days} 天`, exact: true }).click();
    await expect(card).toContainText("正在读取");
    expect(await measure()).toEqual(before);
  } finally {
    gate.resolve();
  }
  await expect(card).toContainText("暂无余额记录");
  expect(await measure()).toEqual(before);
  expect(await openPicker()).toEqual(original);
  const host = await picker.elementHandle();
  await page.keyboard.press("End");
  await expect(custom).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(picker.getByLabel("开始日期")).toBeVisible();
  expect(await host.evaluate(el => el.isConnected && !!el.querySelector(".lm-period-days"))).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(picker).not.toHaveAttribute("aria-modal", "true");
  const today = picker.locator('[aria-current="date"]');
  const apply = button(picker, "应用");
  const originalURL = page.url();
  await today.click();
  await expect(apply).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(apply).toBeEnabled();
  await expect(picker).toBeVisible();
  await expect(page).toHaveURL(originalURL);
  await expect(trigger).toHaveText(`近 ${days} 天`);
  await button(picker, "返回").click();
  await expect(custom).toBeFocused();
  await expect(button(picker, `近 ${days} 天`)).toHaveAttribute("aria-pressed", "true");
  await custom.click();
  await expect(picker.getByLabel("结束日期")).toHaveValue(await today.getAttribute("aria-label"));
  await today.click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(originalURL);
  await expect(trigger).toHaveText(`近 ${days} 天`);
  await expect(trigger).toBeFocused();
  await openPicker();
  await custom.click();
  const day = await today.getAttribute("aria-label");
  await today.click();
  await today.click();
  await expect(picker).toBeVisible();
  await expect(picker.getByLabel("开始日期")).toHaveValue(day);
  await expect(picker.getByLabel("结束日期")).toHaveValue(day);
  await expect(page).toHaveURL(originalURL);
  await apply.click();
  await expect(picker).toBeHidden();
  await expect(trigger).toHaveText(day);
  await expect(card).toContainText("暂无余额记录");
  expect(await measure()).toEqual(before);
  expect(await openPicker()).toEqual(original);
  await expect(custom).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
}
// Physical screen, OS scaling. Reserve 144 CSS pixels for the browser and
// taskbar in this test only. Production layout follows the actual viewport.
async function checkDesktopDisplays() {
  const displays = [
    [1920, 1080, [100, 125, 150]],
    [1920, 1200, [125]],
    [2560, 1440, [100, 125, 150]],
    [2560, 1600, [125, 150]],
    [3840, 2160, [150, 200]],
  ];
  for (const [width, height, scales] of displays) {
    for (const scale of scales) {
      const description = `${width}×${height} at ${scale}%`;
      const deviceScaleFactor = scale / 100;
      const screen = {
        width: Math.round(width / deviceScaleFactor),
        height: Math.round(height / deviceScaleFactor),
      };
      const page = await pageFor("admin", screen.width, screen.height - 144, origin, { screen, deviceScaleFactor });
      try {
        await check(page, "workspace", screens.workspace);
        await expect(page.locator(".lm-pocket")).toContainText("暂无余额记录");
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => window.devicePixelRatio), description).toBe(deviceScaleFactor);
        const bounds = () => page.locator(".lm-board").evaluate(board =>
          [".lm-inbox", ".lm-pocket", ".lm-quick", ".lm-orders"].map(selector => {
            const el = board.querySelector(selector);
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
        const before = await bounds();
        for (const [x, y, w, h] of before) {
          expect(x >= 0 && y >= 0 && x + w <= screen.width && y + h <= page.viewportSize().height,
            description).toBe(true);
        }
        expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
          description).toBeLessThanOrEqual(1);
        await page.locator(".lm-pocket .lm-period button").click();
        const calendar = page.getByRole("dialog", { name: "统计周期" });
        await button(calendar, "自定义").click();
        await expect(calendar.getByLabel("开始日期")).toBeVisible();
        await expect(calendar).toBeInViewport({ ratio: 0.99 });
        expect(await calendar.evaluate(el => el.scrollHeight - el.clientHeight), description).toBeLessThanOrEqual(1);
        expect(await bounds(), description).toEqual(before);
        await page.keyboard.press("Escape");
        expect(await bounds(), description).toEqual(before);
      } finally {
        await page.context().close();
      }
    }
  }
}
async function desktop(admin) {
  await checkDesktopDisplays();
  for (const [path, label] of Object.entries(screens)) {
    await check(admin, path, label);
    if (path === "workspace") {
      const inbox = await admin.locator(".lm-inbox").boundingBox();
      const wallet = await admin.locator(".lm-pocket").boundingBox();
      expect(inbox.width / wallet.width).toBeCloseTo(1.32, 1);
      await expect(admin.locator(".lm-orders")).toBeInViewport({ ratio: 0.99 });
      await checkReviewTabs(admin);
      const original = admin.viewportSize();
      await admin.setViewportSize({ width: 320, height: 680 });
      await checkReviewTabs(admin);
      await checkWalletPeriod(admin, 7);
      await admin.setViewportSize({ width: 3840, height: 2160 });
      await expect(admin.locator(".lm-board-recent")).toBeVisible();
      await checkWalletPeriod(admin, 30);
      await admin.setViewportSize(original);
    }
    if (path === "approvals") {
      const emptyGrid = admin.locator(".approval-table-wrap");
      await expect(emptyGrid.getByRole("table", { name: "审批中心" })).toBeVisible();
      await expect(emptyGrid.locator(".mn-mobile-rows")).toHaveCount(0);
      await expect(emptyGrid.getByText("暂无符合条件的记录")).toHaveCount(1);
      await expect(emptyGrid.getByRole("row")).toHaveCount(1);
      const views = admin.locator(".approval-tabs button");
      const beforeMove = admin.url();
      await views.first().press("ArrowRight");
      await expect(views.nth(1)).toBeFocused();
      await expect(admin).toHaveURL(beforeMove);
      const byId = emptyGrid.locator('[data-grid-sort="id"]');
      const byTime = emptyGrid.locator('[data-grid-sort="time"]');
      const beforeSort = admin.url();
      await byId.press("ArrowRight");
      await expect(byTime).toBeFocused();
      await expect(admin).toHaveURL(beforeSort);
      await byTime.press("ArrowLeft");
      await expect(byId).toBeFocused();
      await admin.keyboard.press("Enter");
      await expect(admin).toHaveURL(/sort=id_asc/);
      await expect(emptyGrid.locator("th[aria-sort]")).toHaveAttribute("aria-sort", "ascending");
      await byId.press("Space");
      await expect(admin).toHaveURL(/sort=id_desc/);
      await expect(emptyGrid.locator("th[aria-sort]")).toHaveAttribute("aria-sort", "descending");
      const tabs = await admin.locator(".approval-tabs").boundingBox();
      const search = await admin.locator(".approval-search").boundingBox();
      const table = await admin.locator(".approval-table-wrap").boundingBox();
      expect(Math.abs(tabs.y - search.y)).toBeLessThan(5);
      expect(table.y - tabs.y - tabs.height).toBeLessThan(26);
      expect(table.x).toBeCloseTo(tabs.x, 0);
      await expect(admin.locator(".approval-table-wrap")).toBeInViewport({ ratio: 0.99 });
      await button(main(admin), "筛选").click();
      const pending = admin.getByRole("combobox", { name: "待办类型" });
      await pending.click();
      await pending.fill("submitted");
      const options = admin.getByRole("listbox");
      await expect(options.getByRole("option")).toHaveText("申请");
      await pending.press("Enter");
      await expect(admin).toHaveURL(/status=submitted/);
      await pending.click();
      await options.getByRole("option", { name: "全部待审批" }).click();
      await expect(admin).not.toHaveURL(/status=/);
    }
    if (path === "operations") {
      await expect(admin.locator(".mt-watch")).toBeInViewport({ ratio: 0.99 });
      await button(admin, "运营报表").click();
      await expect(admin.locator(".operations-queue")).toBeVisible();
      await expect(main(admin)).toContainText("暂无公开快照");
      await button(admin, "运营概览").click();
    }
    if (path === "contracts") {
      const scope = await admin.locator(".contract-scope-bar").boundingBox();
      const tools = await admin.locator(".contract-toolbar").boundingBox();
      expect(Math.abs(scope.y - tools.y)).toBeLessThan(3);
      expect(scope.x + scope.width).toBeLessThanOrEqual(tools.x);
      await expect(admin.locator(".contract-pager")).toBeInViewport({
        ratio: 0.99,
      });
      const character = admin.getByRole("combobox", { name: "查看角色" });
      await expect(character).toHaveAttribute("aria-required", "true");
      await character.click();
      await expect(admin.getByRole("option", { name: "Pilot 101" })).toHaveAttribute("aria-selected", "true");
      await character.press("Escape");
      await expect(character).toBeFocused();
    }
    if (path === "account") {
      const profile = await admin.locator(".lm-profile").boundingBox();
      const roster = await admin.locator(".lm-roster").boundingBox();
      expect(profile.x + profile.width).toBeLessThan(roster.x);
      expect(Math.abs(profile.y - roster.y)).toBeLessThan(2);
      expect(Math.abs(profile.width - 425)).toBeLessThan(2);
    }
    if (path === "sync") {
      const table = admin.getByRole("table", { name: "同步任务" });
      await expect(table).toContainText("基础资料");
      const historyButton = table.getByRole("button", { name: /运行记录/ }).first();
      await historyButton.focus();
      const original = admin.viewportSize();
      await admin.setViewportSize({ width: 320, height: 680 });
      const compact = admin.getByRole("list", { name: "同步任务" });
      const row = compact.getByRole("listitem").filter({ hasText: "基础资料" }).first();
      await expect(table).toHaveCount(0);
      await expect(compact.getByRole("button", { name: /运行记录/ }).first()).toBeFocused();
      await expect(row).toContainText("最近成功");
      await expect(row).toContainText("下次执行");
      await expect(row.getByRole("button", { name: /^重试/ })).toBeDisabled();
      await row.getByRole("button", { name: /运行记录/ }).click();
      await expect(admin.getByRole("dialog")).toBeVisible();
      await admin.keyboard.press("Escape");
      await expect(admin.getByRole("dialog")).toHaveCount(0);
      await admin.setViewportSize(original);
      await expect(table).toBeVisible();
      await expect(compact).toHaveCount(0);
    }
    if (path === "members") {
      const original = admin.viewportSize();
      const roster = admin.locator(".co-directory");
      await expect(roster.getByRole("table", { name: "成员" })).toBeVisible();
      const openers = roster.locator("[data-split-row]");
      const before = admin.url();
      await openers.first().press("ArrowDown");
      await expect(openers.nth(1)).toBeFocused();
      await expect(admin).toHaveURL(before);
      const key = await openers.nth(1).getAttribute("data-split-row");
      await admin.setViewportSize({ width: 390, height: 844 });
      const people = roster.getByRole("list", { name: "成员" });
      await expect(people.getByRole("button", { name: /Pilot 202/ })).toContainText("2 个角色");
      await expect(people.getByRole("button", { name: /Pilot 303/ })).toContainText("福利专员");
      await expect(roster.locator("table")).toHaveCount(0);
      await expect(openers.nth(1)).toHaveAttribute("data-split-row", key);
      await expect(openers.nth(1)).toBeFocused();
      await admin.keyboard.press("Enter");
      await expect(admin.locator(".co-profile h2:focus")).toBeVisible();
      await button(admin, "返回成员列表").press("Enter");
      await expect(openers.nth(1)).toBeFocused();
      await admin.setViewportSize(original);
      await expect(roster.getByRole("table")).toBeVisible();
      await expect(openers.nth(1)).toHaveAttribute("data-split-row", key);
      await expect(openers.nth(1)).toBeFocused();
      const iconGap = await admin.locator(".co-members .search-field").evaluate((field) => {
        const input = field.querySelector("input");
        const icon = field.querySelector(".search-field-icon");
        const style = getComputedStyle(input);
        const textStart = input.getBoundingClientRect().left
          + parseFloat(style.borderInlineStartWidth) + parseFloat(style.paddingInlineStart);
        return textStart - icon.getBoundingClientRect().right;
      });
      expect(iconGap, "member search text must clear the icon").toBeGreaterThanOrEqual(6);
      // Secondary toolbar actions must not submit the search or discard the selected member.
      await button(admin, "查看 Pilot 202").click();
      const profile = admin.locator(".co-profile");
      await expect(profile).toContainText("Pilot 203");
      const selected = admin.url();
      await admin.locator('.co-bar input[aria-label="搜索成员"]').fill("Pilot 101");
      await button(main(admin), "清理规则").click();
      await expect(admin.getByRole("dialog")).toBeVisible();
      await admin.keyboard.press("Escape");
      await expect(admin.getByRole("dialog")).toBeHidden();
      await expect(admin).toHaveURL(selected);
      await button(main(admin), "刷新").click();
      await expect(button(main(admin), "刷新")).toBeEnabled();
      await expect(admin).toHaveURL(selected);
      await expect(profile.getByRole("link", { name: "查看钱包" })).toHaveAttribute(
        "href", "#/wallet?member=" + memberID + "&owner=202",
      );
    }
    if (path === "loans/operations") {
      await expect(
        admin.locator(".mt-loan-cases .mt-distribution"),
      ).toBeInViewport({ ratio: 0.99 });
      await checkLoanLedgers(admin, false);
    }
    if (path === "community") {
      await admin.locator(".mt-bot-summary > summary").click();
      await expect(button(admin, "保存 QQ 配置")).toBeVisible();
      const botSwitch = admin.locator(".mt-bot-summary").getByRole("switch", {
        name: "启用",
        exact: true,
      });
      await expect(botSwitch).toHaveAttribute("type", "button");
      const enabled = await botSwitch.isChecked();
      const track = () =>
        botSwitch.evaluate((el) => getComputedStyle(el).backgroundColor);
      const transparent = "rgba(0, 0, 0, 0)";
      const original = await track();
      expect(original).not.toBe(transparent);
      await botSwitch.press("Space");
      await expect(botSwitch).toBeChecked({ checked: !enabled });
      await expect.poll(track).not.toBe(original);
      // Wait for the CSS transition before checking the final off/on color.
      await botSwitch.evaluate((el) =>
        Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {}))),
      );
      expect(await track()).not.toBe(transparent);
      await botSwitch.press("Space");
      await expect(botSwitch).toBeChecked({ checked: enabled });
      await expect.poll(track).toBe(original);
      await admin.locator(".mt-bot-summary > summary").click();
      await expect(admin.locator(".mt-qq-history")).toBeVisible();
    }
    if (path === "attendance") {
      const create = button(main(admin), "创建活动");
      await create.click();
      const modal = admin.getByRole("dialog", { name: "创建活动" });
      await expect(modal).toBeVisible();
      await expect(modal.locator(".ui-modal-footer")).toBeInViewport({ ratio: 0.99 });
      await expect(button(modal, "取消")).toBeInViewport({ ratio: 0.99 });
      const name = await modal.getByLabel("活动名称").boundingBox();
      const corporation = modal.locator(".ui-select-trigger").first();
      const selector = await corporation.boundingBox();
      expect(name.x + name.width).toBeLessThan(selector.x);
      await corporation.click();
      await expect(admin.getByRole("listbox")).toBeVisible();
      await admin.keyboard.press("Escape");
      await expect(admin.getByRole("listbox")).toBeHidden();
      await expect(modal).toBeVisible();
      await button(modal, "取消").click();
      await expect(create).toBeFocused();
    }
    if (path === "feedback" || path === "rewards") {
      const label = path === "feedback" ? "提交反馈" : "新增奖励";
      await button(main(admin), label).first().click();
      const panel = admin.getByRole("dialog", { name: label });
      await expect(panel).toBeVisible();
      await expect.poll(async () => {
        const box = await panel.boundingBox();
        return Math.round(box.x + box.width);
      }).toBe(admin.viewportSize().width);
      await expect(panel.locator(".ui-modal-footer")).toBeInViewport({ ratio: 0.99 });
      await expect(button(panel, "取消")).toBeInViewport({ ratio: 0.99 });
      await admin.keyboard.press("Escape");
      await expect(panel).toBeHidden();
    }
    if (path === "structures") {
      await expect(main(admin)).toContainText("24 小时内");
      await admin.getByRole("button", { name: /只看告警/ }).click();
      await expect(admin).toHaveURL(/alerts=1/);
      await expect(main(admin)).toContainText("QA 空间站");
    }
  }
  await main(admin)
    .getByRole("link", { name: "同步失败", exact: true })
    .click();
  await expect(admin).toHaveURL(/sync\?state=failed/);
  await expect(main(admin)).toContainText("暂无匹配的同步任务");
  await admin.goBack();
  await expect(main(admin)).toContainText("连接正常");
  const memberScope = "contracts?member=" + memberID + "&kind=character&owner=202&q=9001";
  await check(admin, memberScope, "QA 运输物资");
  const issue = main(admin).locator(".sv-issue button").first();
  await expect(issue).toContainText("日期未知");
  await issue.press("ArrowLeft");
  await expect(issue).toHaveAttribute("aria-expanded", "false");
  await expect(main(admin).locator(".contract-title-link")).toHaveCount(0);
  await issue.press("ArrowRight");
  await expect(issue).toHaveAttribute("aria-expanded", "true");
  await main(admin).locator(".contract-title-link").first().click();
  const contract = admin.getByRole("dialog", { name: "合同详情" });
  await expect(contract).toContainText("Pilot 202");
  await expect(contract.locator(".sv-contract-estimate")).toHaveCount(0);
  await expect(main(admin).locator(".contract-list-card")).toBeAttached();
  await admin.keyboard.press("Escape");
  await expect(contract).toBeHidden();
  await expect(admin).toHaveURL(origin + "/member.html#/" + memberScope);
  await expect(main(admin).locator(".contract-title-link").first()).toBeFocused();
  await check(admin, "wallet?member=" + memberID, "1,244,568");
  await button(main(admin), "每日数据表").click();
  const daily = admin.locator(".lm-chart-table tbody tr");
  await expect(daily.first().locator("td b")).toHaveText(["18,000", "1,350", "16,650", "1,244,568"]);
  await button(admin, "账户选项").click();
  await expect(
    admin.getByRole("menuitem", { name: "打开原页面" }),
  ).toHaveCount(0);
  await admin.keyboard.press("Escape");
  await admin.goto(origin + "/wallet?member=" + memberID + "#original");
  await expect(admin).toHaveURL(origin + "/member.html#/wallet?member=" + memberID);
  await expect(main(admin)).toContainText("1,244,568");
  console.log(
    "PASS admin",
    Object.keys(screens).length,
    "routes, alerts, sync and member wallet",
  );
}
async function mobile(p) {
  const [summary] = await Promise.all([
    p.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/welfare/requests"),
    check(p, "workspace", "1.24M ISK"),
  ]);
  expect(new URL(summary.url()).searchParams.get("summary")).toBe("1");
  expect(summary.status()).toBe(200);
  const balance = p.locator(".lm-pocket-summary strong span");
  await expect(balance).toHaveText("1.24M ISK");
  await expect(balance).toHaveAttribute("title", "1,244,568 ISK");
  await expect(main(p)).toContainText("我的申请");
  await check(p, "wallet", "16,650");
  for (const v of ["1,244,568", "1,000", "7,650"])
    await expect(main(p)).toContainText(v);
  const walletURL = p.url();
  const picker = p.getByRole("dialog", { name: "统计周期" });
  const custom = button(main(p), "自定义");
  await custom.click();
  await button(picker, "上个月").click();
  const days = picker.locator(".lm-period-days button:not([data-outside])");
  const start = await days.first().getAttribute("aria-label");
  const end = await days.nth(1).getAttribute("aria-label");
  await days.nth(1).click();
  await days.first().click();
  await expect(picker).toBeVisible();
  await expect(p).toHaveURL(walletURL);
  await expect(p.locator(".lm-totals")).toContainText("16,650");
  await button(picker, "应用").click();
  await expect(picker).toBeHidden();
  await expect(custom).toHaveAttribute("title", `${start} – ${end}`);
  await expect(custom).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator(".lm-totals")).toContainText("期末余额");
  await expect(p.locator(".lm-totals")).not.toContainText("16,650");
  await check(p, "wallet?owner=202&part=journal", "追击赏金");
  for (const v of ["10,000", "-1,000", "1,234,567"])
    await expect(main(p)).toContainText(v);
  const log = p.locator(".lm-history");
  const journal = log.getByRole("list", { name: "收支流水" });
  await expect(log.locator("table, .mn-pagination")).toHaveCount(0);
  const entries = journal.locator('[data-grid-action="open"]');
  await entries.first().press("ArrowDown");
  await expect(entries.nth(1)).toBeFocused();
  const record = await entries.nth(1).evaluate((node) =>
    node.closest("[data-row-key]").getAttribute("data-row-key"));
  await p.setViewportSize({ width: 1536, height: 720 });
  await expect(log.getByRole("table", { name: "收支流水" })).toBeVisible();
  await expect(log.locator('[data-grid-action="open"]').nth(1)).toBeFocused();
  await expect(log.locator("[data-row-key]").nth(1)).toHaveAttribute("data-row-key", record);
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(entries.nth(1)).toBeFocused();
  const bounty = journal.getByRole("button", { name: /追击赏金/ }).first();
  await bounty.click();
  const details = p.getByRole("dialog", { name: "流水详情" });
  await expect(details).toContainText("追击赏金");
  await expect(details).toContainText("余额");
  await p.keyboard.press("Escape");
  await expect(bounty).toBeFocused();
  const phoneSize = p.viewportSize();
  await p.setViewportSize({ width: 1536, height: 720 });
  await expect(log.getByRole("table", { name: "收支流水" })).toContainText("追击赏金");
  await expect(log.getByRole("columnheader", { name: /余额/ })).toHaveCount(1);
  await expect(journal).toHaveCount(0);
  await p.setViewportSize(phoneSize);
  await expect(bounty).toBeVisible();
  const owner = p.getByRole("combobox", { name: "钱包归属" });
  const sheet = p.getByRole("dialog", { name: "钱包归属" });
  const journalURL = p.url();
  await owner.click();
  await expect(sheet.getByRole("group", { name: "个人钱包" })).toContainText("Pilot 202");
  await sheet.getByRole("option", { name: "全部个人钱包" }).click();
  await button(sheet, "取消").click();
  await expect(p).toHaveURL(journalURL);
  await expect(owner).toBeFocused();
  await owner.click();
  await sheet.getByRole("option", { name: "全部个人钱包" }).click();
  await button(sheet, "确定").click();
  await expect(owner).toContainText("全部个人钱包");
  await expect(p).not.toHaveURL(/owner=/);
  await check(p, "contracts", "QA 运输物资");
  const issue = main(p).locator(".sv-issue button").first();
  await issue.click();
  await expect(issue).toHaveAttribute("aria-expanded", "false");
  const character = p.getByRole("combobox", { name: "查看角色" });
  const choices = p.getByRole("dialog", { name: "查看角色" });
  const wheel = choices.getByRole("spinbutton");
  await character.click();
  await wheel.press("ArrowDown");
  await expect(wheel).toHaveAttribute("aria-valuetext", "Pilot 203");
  await button(choices, "确定").click();
  await expect(p).toHaveURL(/owner=203/);
  await expect(main(p)).toContainText("暂无已同步合同");
  await expect(issue).toHaveCount(0);
  await character.click();
  await wheel.press("ArrowUp");
  await button(choices, "确定").click();
  await expect(p).toHaveURL(/owner=202/);
  await expect(issue).toHaveAttribute("aria-expanded", "true");
  await expect(main(p)).toContainText("QA 运输物资");
  await main(p).locator(".contract-title-link").first().click();
  const contract = p.getByRole("dialog", { name: "合同详情" });
  await expect(contract).toContainText("50,000");
  await expect(contract).toContainText("Pilot 202");
  expect(await contract.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await button(contract, "关闭").click();
  await expect(contract).toBeHidden();
  await expect(main(p)).toContainText("QA 运输物资");
  await check(p, "feedback", "提交反馈");
  await button(main(p), "提交反馈").first().click();
  const panel = p.getByRole("dialog", { name: "提交反馈" });
  await expect(panel).toBeVisible();
  await expect(button(panel, "提交")).toBeInViewport({ ratio: 0.99 });
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await button(panel, "取消").click();
  await expect(panel).toBeHidden();
  await check(p, "attendance", "暂无活动记录");
  await expect(main(p)).not.toContainText("QA 外团活动");
  await check(p, "structures", "暂无可查看的建筑");
  await check(p, "approvals", denied);
  await check(p, "members", denied);
  await check(p, "account", "生成入群绑定码");
  await button(p, "生成入群绑定码").click();
  await expect(p.getByRole("link", { name: "打开 QQ 申请入群" })).toHaveAttribute(
    "href", "https://qm.qq.com/q/TestOnly",
  );
  await p.reload();
  await expect(main(p)).toContainText("入群申请处理中");
  console.log(
    "PASS member mobile wallet, contract, permissions and local group application",
  );
}
async function specialist(p) {
  await check(p, "approvals", "暂无符合条件的记录");
  await check(p, "members", denied);
  await check(p, "access", denied);
  await check(p, "wallet?member=" + memberID, denied);
  await check(p, "contracts?member=" + memberID, denied);
  await check(p, "welfare", "审批中心");
  await check(p, "account", "生成入群绑定码");
  await expect(main(p)).not.toContainText("入群申请处理中");
  console.log("PASS officer scope");
}
async function feedback(member, admin) {
  const title = "联调回归单";
  await visit(member, "feedback");
  await button(member, "提交反馈").first().click();
  const modal = member.getByRole("dialog");
  const heading = modal.getByRole("textbox", { name: "标题", exact: true });
  const details = modal.getByRole("textbox", { name: "详细描述", exact: true });
  await expect(heading).toHaveClass(/mn-input/);
  await expect(details).toHaveClass(/mn-input/);
  await heading.fill(title);
  await details.fill("测试截图与处理流程");
  await member.setViewportSize({ width: 1536, height: 720 });
  await expect(details).toBeFocused();
  await expect(details).toHaveValue("测试截图与处理流程");
  await member.setViewportSize({ width: 390, height: 844 });
  await expect(details).toBeFocused();
  await expect(details).toHaveValue("测试截图与处理流程");
  await expect(heading).toHaveValue(title);
  const png = await member.locator("h1").first().screenshot();
  await modal
    .locator('input[type="file"]')
    .setInputFiles({ name: "qa.png", mimeType: "image/png", buffer: png });
  await button(modal, "移除截图 1").waitFor();
  await button(modal, "提交").click();
  await expect(member).toHaveURL(/feedback\?ticket=\d+/);
  const path = new URL(member.url()).hash.slice(2);
  await expect(member.locator(".feedback-detail-title")).toContainText(title);
  await expect(
    member.getByRole("link", { name: "查看截图 1" }).first(),
  ).toBeVisible();
  await button(member, "返回列表").press("Enter");
  const subject = member.locator(".ms-subject").filter({ hasText: title });
  await expect(subject).toBeFocused();
  await subject.press("Enter");
  await expect(member.locator(".ms-ticket")).toBeFocused();
  await button(member, "返回列表").press("Enter");
  await expect(subject).toBeFocused();
  await subject.press("Enter");
  await expect(member.locator(".feedback-detail-title")).toContainText(title);
  const decide = async (p, name, status, note) => {
    await button(p, name).click();
    if (note) await p.locator("form[id^=feedback-action] textarea").fill(note);
    await button(p, name === "撤销反馈" ? "确认撤销反馈" : "确认操作").click();
    await expect(p.locator(".feedback-status")).toHaveAttribute(
      "data-status",
      status,
    );
  };
  await decide(member, "撤销反馈", "withdrawn");
  await decide(member, "重新提交", "submitted", "补充复现步骤");
  await visit(admin, "feedback");
  const settingsTrigger = button(admin, "奖励设置");
  await settingsTrigger.click();
  const settings = admin.getByRole("dialog");
  await settings.locator("input").fill("12.34");
  // Stall the first save locally. A second submit in the same turn, Escape and
  // a mask click must not produce another write or abandon the form.
  const url = "**/api/v1/feedback/reward-settings";
  const attempts = [];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const interrupt = async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    attempts.push(route.request().postDataJSON().request_key);
    await held;
    await route.abort("failed");
  };
  await admin.route(url, interrupt);
  try {
    await settings.locator("form").evaluate((form) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await expect.poll(() => attempts.length).toBe(1);
    await expect(button(settings, "取消")).toBeDisabled();
    await expect(button(settings, "关闭")).toBeDisabled();
    await expect(button(settings, "正在提交")).toBeDisabled();
    await admin.keyboard.press("Escape");
    await admin.mouse.click(5, 5);
    await expect(settings).toBeVisible();
    release();
    // Wait for the intercepted request to finish before removing its handler.
    await expect(settings.getByRole("alert")).toBeVisible();
  } finally {
    release();
    await admin.unroute(url, interrupt);
  }
  await expect(settings.locator("input")).toHaveValue("12.34");
  expect(attempts).toHaveLength(1);
  const retry = admin.waitForRequest((r) =>
    r.method() === "POST" && r.url().endsWith("/api/v1/feedback/reward-settings"),
  );
  await button(settings, "保存").click();
  expect((await retry).postDataJSON().request_key).toBe(attempts[0]);
  await expect(settings).toHaveCount(0);
  await expect(settingsTrigger).toBeFocused();
  await visit(admin, path);
  await decide(admin, "采纳反馈", "accepted");
  await expect(admin.locator(".is-award")).toContainText("12.34");
  await decide(admin, "开始处理", "in_progress");
  await decide(admin, "提交完成", "awaiting_confirmation", "首次处理");
  await member.reload();
  await expect(button(member, "撤销反馈")).toHaveCount(0);
  await decide(member, "退回处理", "in_progress", "仍需修改");
  await admin.reload();
  await decide(admin, "提交完成", "awaiting_confirmation", "再次处理");
  await member.reload();
  await decide(member, "确认完成", "resolved");
  await decide(member, "重新打开", "in_progress", "补充问题");
  await expect(member.locator(".is-award")).toContainText("12.34");
  await check(member, "exchange", "12.34");
  console.log("PASS feedback");
}
async function onboarding() {
  const p = await pageFor("newbie", 390, 844);
  const requested = "feedback?kind=bug";
  await visit(p, requested);
  await expect(main(p)).toContainText("请先补全 QQ 号与昵称");
  await p.locator("#community-qq").fill("123457");
  await p.locator("#community-kook").fill("QA 新成员");
  await button(p, "保存资料").click();
  await expect(main(p)).toContainText("暂无反馈");
  await expect(p).toHaveURL(origin + "/member.html#/" + requested);
  await visit(p, "account");
  await expect(main(p)).toContainText("QA 新成员");
  await p.context().close();
  console.log("PASS onboarding");
}

async function checkReturnToRow(page, rows, back, detailFocus) {
  const before = page.url();
  await rows.first().press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await expect(page).toHaveURL(before);
  await page.keyboard.press("Enter");
  await expect(page.locator(detailFocus)).toBeFocused();
  await button(page, back).press("Enter");
  await expect(rows.nth(1)).toBeFocused();
}

// The isolated corporation has no fittings. Keep the live context and
// response envelope. This page may refetch when navigating back to fittings.
async function checkFittingRows(page) {
  const endpoint = "**/api/v1/fittings/library?corporation_id=*";
  const supply = async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const corp = new URL(route.request().url()).searchParams.get("corporation_id");
    json.data = ["集结近程护卫", "集结远程护卫"].map((name, i) => ({
      id: String(i + 1), corporation_id: corp, name, ship_name: "裂谷级",
      description: "", group: "护卫舰", eft: "[Rifter, " + name + "]",
      version: "1", updated_at: new Date().toISOString(),
      fit: { name, ship_type_id: "587", skill_mode: "all5", items: [] },
    }));
    await route.fulfill({ response, json });
  };
  await page.route(endpoint, supply);
  try {
    await check(page, "fittings", "集结远程护卫");
    await checkReturnToRow(page, page.locator(".library-choices button"), "返回方案列表", ".library-back");
  } finally {
    await page.unroute(endpoint, supply);
  }
}

async function smallScreen(admin) {
  await admin.setViewportSize({ width: 390, height: 844 });
  try {
    const phone = {
      ...screens,
      workspace: "个人钱包",
      approvals: "待审批",
      access: "角色配置",
      members: "Pilot 303",
      operations: "军团成员",
      system: "平台概览",
      rewards: "新增奖励",
    };
    for (const [path, label] of Object.entries(phone)) {
      await check(admin, path, label);
      if (path === "loans/operations") await checkLoanLedgers(admin, true);
      if (path === "attendance")
        await checkReturnToRow(admin, admin.locator(".co-activity"), "返回活动记录", ".attendance-detail-heading h2");
      if (path === "help")
        await checkReturnToRow(admin, admin.locator(".ms-guide nav button"), "返回目录", ".ms-guide article h2");
    }
    const fittings = await pageFor("admin", 390, 844);
    try {
      await checkFittingRows(fittings);
    } finally {
      await fittings.context().close();
    }
    console.log("PASS phone", Object.keys(phone).length, "routes");
  } finally {
    await admin.setViewportSize({ width: 1920, height: 1080 });
  }
}
// One real unbatched order already exists. Expand the read in a separate
// context to exercise the account boundary without creating any settlements.
async function batchSelection() {
  const p = await pageFor("admin", 1536, 720);
  const writes = [];
  await p.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") {
      writes.push(url.pathname);
      return route.abort();
    }
    if (
      url.pathname !== "/api/v1/approval/items" ||
      url.searchParams.get("view") !== "fulfillment"
    ) {
      return route.fallback();
    }
    const response = await route.fetch();
    const json = await response.json();
    const order = json.data.items.find((item) => item.source === "exchange");
    if (order) {
      json.data.items = [
        order,
        { ...order, id: "90102" },
        { ...order, id: "90103", account_id: "90200" },
      ];
    }
    return route.fulfill({ response, json });
  });
  try {
    await visit(p, "approvals?view=fulfillment");
    const all = main(p).getByRole("checkbox", { name: "全选同组" });
    const rows = main(p).getByRole("checkbox", { name: /^选择 .*#/ });
    await expect(rows).toHaveCount(3);
    await rows.first().press("ArrowDown");
    await expect(rows.nth(1)).toBeFocused();
    await expect(rows.nth(1)).not.toBeChecked();
    await expect(all).not.toBeChecked();
    await rows.first().press("Space");
    await expect(all).toBeChecked({ indeterminate: true });
    await expect(rows.last()).toBeDisabled();
    await rows.first().press("End");
    await expect(rows.nth(1)).toBeFocused();
    await expect(rows.nth(1)).not.toBeChecked();
    await all.press("Space");
    await expect(all).toBeChecked();
    await expect(rows.nth(1)).toBeChecked();
    await expect(rows.last()).not.toBeChecked();
    await rows.nth(1).focus();
    await p.setViewportSize({ width: 390, height: 844 });
    await expect(main(p).getByRole("list", { name: "审批中心" })).toBeVisible();
    await expect(rows.nth(1)).toBeFocused();
    await expect(rows.nth(1)).toBeChecked();
    await rows.nth(1).press("ArrowUp");
    await expect(rows.first()).toBeFocused();
    await rows.first().uncheck();
    await expect(all).toBeChecked({ indeterminate: true });
    await expect(rows.last()).toBeDisabled();
    await rows.nth(1).uncheck();
    await expect(rows.last()).toBeEnabled();
    await rows.last().check();
    await expect(all).toBeChecked();
    await expect(rows.first()).toBeDisabled();
    await expect(p.getByRole("dialog")).toHaveCount(0);
    expect(writes).toEqual([]);
    console.log("PASS fulfillment partial selection, account boundary and zero writes");
  } finally {
    await p.context().close();
  }
}

async function exchange(member, admin) {
  await check(member, "exchange", "QA 补给");
  const balance = member.locator(".op-balance");
  await expect(balance).toContainText(/可用果壳币\s*12\.34/);
  await button(member, "兑换 QA 补给").click();
  const dialog = member.getByRole("dialog");
  await expect(member).toHaveURL(/requests\?new=exchange&reward=/);
  await dialog.getByLabel("兑换份数").fill("2");
  await expect(dialog).toContainText(/扣除果壳币\s*2/);
  await button(dialog, "确认兑换").click();
  await expect(dialog).toHaveCount(0);
  const order = member.locator(".ac-mobile-row").filter({ hasText: "QA 补给" });
  await expect(order).toContainText("待发放");
  await check(member, "exchange", "QA 补给");
  await expect(balance).toContainText(/可用果壳币\s*10\.34/);
  await expect(main(member)).toContainText("库存 1");
  await button(member, "兑换记录").click();
  await expect(main(member)).toContainText("QA 补给");
  await expect(button(member, "撤销兑换")).toBeVisible();
  await admin.goto(origin + "/member.html#/approvals?view=fulfillment");
  await admin.reload();
  await expect(main(admin)).toContainText("QA 补给");
  const desktopSize = admin.viewportSize();
  const table = admin.getByRole("table", { name: "审批中心" });
  const line = table.getByRole("row").filter({ hasText: "QA 补给" });
  const selected = line.getByRole("checkbox");
  await expect(selected).toHaveClass(/ant-checkbox-input/);
  const applicant = line.getByRole("cell").nth(2).locator("strong");
  await expect(applicant).toHaveText(/[^—\s]/);
  const name = await applicant.innerText();
  await selected.check();
  try {
    await admin.setViewportSize({ width: 390, height: 844 });
    const list = admin.getByRole("list", { name: "审批中心" });
    const entry = list.getByRole("listitem").filter({ hasText: "QA 补给" });
    await expect(entry).toContainText(name);
    await expect(table).toHaveCount(0);
    await expect(entry.getByRole("checkbox")).toHaveClass(/ant-checkbox-input/);
    await expect(entry.getByRole("checkbox")).toBeChecked();
    await entry.getByRole("checkbox").uncheck();
    await expect(admin.getByRole("dialog")).toHaveCount(0);
  } finally {
    await admin.setViewportSize(desktopSize);
  }
  await expect(line).toBeVisible();
  await expect(selected).not.toBeChecked();
  await batchSelection();
  await check(member, "requests", "QA 补给");
  await order.click();
  await button(dialog, "撤销兑换").click();
  await button(dialog, "确认撤销").click();
  await expect(dialog).toHaveCount(0);
  await expect(main(member)).toContainText("已取消");
  await member.reload();
  await expect(main(member)).toContainText("已取消");
  await check(member, "exchange", "QA 补给");
  await expect(balance).toContainText(/可用果壳币\s*12\.34/);
  await button(member, "兑换记录").click();
  await expect(main(member)).toContainText("已取消");
  await expect(button(member, "撤销兑换")).toHaveCount(0);
  await button(member, "兑换商店").click();
  await expect(main(member)).toContainText("库存 3");
  await admin.reload();
  await expect(main(admin)).toContainText("暂无符合条件的记录");
  await expect(main(admin)).not.toContainText("QA 补给");
  console.log(
    "PASS redemption, fulfillment list, withdrawal, balance and stock recovery",
  );
}
async function requests(member) {
  const dialog = member.getByRole("dialog");
  const row = (text) => member.locator(".ac-mobile-row").filter({ hasText: text });
  const open = async (kind) => {
    await visit(member, "requests?new=" + kind);
    await expect(dialog).toBeVisible();
    await expect(main(member)).not.toContainText("记录暂不可用");
  };
  for (const kind of ["srp", "solo", "growth", "supercarrier", "titan"]) {
    await open(kind);
    const field = kind === "growth" ? "福利项目"
      : kind === "srp" || kind === "solo" ? "选择损失" : "已完成的购舰合同";
    await expect(dialog, kind).toContainText(field);
    await expect(dialog).not.toContainText(/服务响应格式异常|读取失败/);
    await expect(button(dialog, "提交申请")).toBeDisabled();
  }
  await open("activity&project=activity_4");
  const pilots = dialog.getByRole("checkbox");
  await expect(pilots).toHaveCount(2);
  await expect(pilots.first()).toBeChecked();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "participation.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await dialog.getByLabel("申请说明", { exact: true }).fill("QA participation");
  await button(dialog, "提交申请").click();
  await expect(dialog).toHaveCount(0);
  await expect(row("待审批")).toHaveCount(1);
  await row("待审批").click();
  await button(dialog, "撤回申请").click();
  await button(dialog, "确认撤销").click();
  await expect(dialog).toHaveCount(0);
  await expect(row("已撤销")).toHaveCount(1);
  console.log("PASS welfare evidence gates, activity upload, application and withdrawal");

  await open("contribution");
  await dialog.getByLabel("出借金额（ISK）").fill("123456");
  await button(dialog, "提交出借").click();
  await expect(dialog).toContainText(/GNV-LOAN-DEPOSIT-\d+/);
  await button(dialog, "取消出借").click();
  await button(dialog, "确认取消").click();
  await expect(dialog).toHaveCount(0);
  await expect(row("出借")).toContainText("已取消");

  await open("loan");
  await dialog.getByLabel("借款金额（ISK）").fill("250000");
  await button(dialog, "提交申请").click();
  await button(dialog, "撤回申请").click();
  await button(dialog, "确认撤销").click();
  await expect(dialog).toHaveCount(0);
  await member.reload();
  await expect(row("已撤销")).toHaveCount(2);
  await expect(row("已取消")).toHaveCount(2);
  await expect(main(member)).not.toContainText("记录暂不可用");
  console.log("PASS personal deposit, loan, withdrawal and combined request history");
}
async function accessScopes() {
  const p = await pageFor("admin", 1536, 720);
  // Supply extra names only in this context. Applying the picker must never
  // grant rights before the operator saves the complete role.
  const writes = [];
  await p.route("**/api/v1/access/**", (r) => {
    if (r.request().method() !== "GET") {
      writes.push(new URL(r.request().url()).pathname);
      return r.abort();
    }
    if (r.request().url().endsWith("/scope-options")) {
      return r.fulfill({json: {data: {
        corporations: [{id: "1", name: "Glory Navy"}, {id: "2", name: "QA Academy"}],
        alliances: [{id: "3", name: "QA Alliance"}],
      }}});
    }
    return r.fallback();
  });
  try {
    await check(p, "access", "福利专员");
    await button(p, "新建角色").click();
    const grant = main(p).locator(".access-permission").filter({hasText: "补损审核与交付"});
    const permission = grant.getByRole("checkbox").first();
    await expect(permission).toHaveClass(/ant-checkbox-input/);
    await permission.check();
    const picker = button(grant, "补损审核与交付：军团");
    await picker.click();
    const panel = p.getByRole("dialog", {name: "补损审核与交付：军团"});
    await panel.getByRole("checkbox", {name: "Glory Navy"}).check();
    await panel.getByRole("textbox").fill("Academy");
    await panel.getByRole("checkbox", {name: "QA Academy"}).check();
    await button(panel, "应用").click();
    await expect(picker).toBeFocused();
    await expect(grant.locator(".access-scope-selected li")).toHaveCount(2);
    await picker.click();
    await button(panel, "清空选择").click();
    await p.keyboard.press("Escape");
    await expect(grant.locator(".access-scope-selected li")).toHaveCount(2);
    const remove = button(grant, "移除QA Academy");
    await expect(remove).toHaveAttribute("type", "button");
    await remove.click();
    await expect(grant.locator(".access-scope-selected li")).toHaveText("Glory Navy");
    expect(writes).toEqual([]);
    console.log("PASS multi-corporation scope draft and cancellation");
  } finally {
    await p.context().close();
  }
}

async function roles(admin, officer) {
  await check(admin, "access", "福利专员");
  await admin.getByRole("tab", { name: "成员授权" }).click();
  await admin
    .locator(".access-member-row")
    .filter({ hasText: "Pilot 303" })
    .click();
  const revoke = button(admin, "撤销福利专员");
  await revoke.click();
  const confirm = admin.getByRole("alertdialog");
  await expect(button(confirm, "取消")).toBeFocused();
  await expect(button(confirm, "确认")).toHaveAttribute("data-variant", "destructive");
  await admin.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(revoke).toBeFocused();
  await revoke.click();
  await button(admin, "确认").click();
  await expect(revoke).toHaveCount(0);
  await expect(main(admin)).toContainText("未分配角色");
  await officer.reload();
  await check(officer, "approvals", denied);
  const role = admin.getByRole("combobox", { name: "授予角色" });
  await expect(button(admin, "授予")).toBeDisabled();
  await role.click();
  await admin.getByRole("option", { name: "福利专员" }).click();
  await expect(revoke).toHaveCount(0);
  await expect(admin.getByRole("alertdialog")).toHaveCount(0);
  await button(admin, "授予").click();
  await expect(button(confirm, "取消")).toBeFocused();
  await expect(button(confirm, "授予")).toHaveAttribute("data-variant", "default");
  await button(confirm, "取消").click();
  await expect(confirm).toBeHidden();
  await expect(revoke).toHaveCount(0);
  await button(admin, "授予").click();
  await button(confirm, "授予").click();
  await expect(revoke).toBeVisible();
  await officer.reload();
  await expect(main(officer)).toContainText("暂无符合条件的记录");
  console.log("PASS revoke and regrant");
}
async function characters(p) {
  const select = async (id) => {
    await p
      .locator(".lm-roster button")
      .filter({ hasText: "Pilot " + id })
      .click();
    await expect(p).toHaveURL(new RegExp("character=" + id + "$"));
  };
  await visit(p, "account");
  const roster = p.locator(".lm-roster button[aria-pressed]");
  const expectMain = async (id) => {
    // The roster and the session are refetched independently after a change.
    await expect(p.locator(".lm-character-title")).toContainText("主角色");
    await expect(button(p, "账户选项")).toContainText("Pilot " + id);
    await expect(roster.first()).toBeEnabled();
  };
  const beforeMove = p.url();
  await roster.first().press("ArrowDown");
  await expect(roster.nth(1)).toBeFocused();
  await expect(p).toHaveURL(beforeMove);
  await select("203");
  await button(p, "设为主角色").click();
  await expectMain("203");
  await p.reload();
  await expectMain("203");
  await select("202");
  await button(p, "设为主角色").click();
  await expectMain("202");
  await select("203");
  await button(p, "解绑").click();
  await button(p, "确认解绑").click();
  await expect(p.locator(".lm-roster")).not.toContainText("Pilot 203");
  await expect(roster.first()).toBeEnabled();
  await check(p, "wallet", "1,234,567");
  await expect(main(p)).not.toContainText("1,244,568");
  console.log("PASS main character, unlink synthetic alt, wallet refresh");
}
async function reducedCatalog() {
  const p = await pageFor("member", 1280, 720, limited);
  await p.goto(limited + "/member.html#/feedback");
  await expect(main(p)).toContainText(denied);
  await button(p, "返回工作台").click();
  await expect(p).toHaveURL(limited + "/member.html#/workspace");
  await expect(main(p)).toContainText("常用入口");
  await expect(p.locator('a[href="#/feedback"]')).toHaveCount(0);
  await p.context().close();
  console.log("PASS disabled module and recovery");
}
async function entryPoints() {
  const guest = await pageFor(null, 390, 844);
  try {
    const calls = [];
    guest.on("request", (r) => {
      const url = new URL(r.url());
      if (url.pathname.startsWith("/api/")) calls.push(url.pathname);
    });
    const home = await guest.goto(origin + "/");
    expect(await home.text()).toContain('data-prerendered="zh-CN"');
    await expect(guest.locator("html")).toHaveAttribute("data-app-ready", "true");
    expect(calls).not.toContain("/api/v1/modules");
    calls.length = 0;
    const member = await guest.goto(origin + "/member.html#/contracts?contract=9001");
    const html = await member.text();
    expect(html).toContain("data-live-member");
    expect(html).not.toContain("__stage");
    await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(guest.getByRole("heading", { name: "请先登录" })).toBeVisible();
    expect(calls).toContain("/api/v1/identity/session");
    expect(calls).not.toContain("/api/v1/modules");
    await guest.getByRole("link", { name: "EVE 登录" }).click();
    await expect(guest).toHaveURL(origin + "/");
    console.log("PASS public home, noindex member entry, anonymous login without contract details");
  } finally {
    await guest.context().close();
  }
  const p = await pageFor("member");
  try {
    const wallet = "/wallet?owner=202&part=journal";
    const path = origin + "/member.html#" + wallet;
    const status = "**/api/v1/identity/session";
    await p.route(status, (r) => r.abort());
    await p.goto(origin + wallet);
    const retry = button(p, "重试登录状态");
    await expect(retry).toBeVisible();
    await expect(p).toHaveURL(origin + wallet);
    await p.unroute(status);
    await retry.press("Enter");
    await expect(p).toHaveURL(path);
    await expect(main(p)).toContainText("追击赏金");

    await p.route(status, (r) => r.abort());
    await p.reload();
    await expect(p.getByText("登录状态暂不可用，请重试。")).toBeVisible();
    await p.unroute(status);
    await button(p, "重试").click();
    await expect(main(p)).toContainText("追击赏金");
    await expect(p).toHaveURL(path);
    await p.reload();
    await expect(main(p)).toContainText("追击赏金");
    await expect(p).toHaveURL(path);
    console.log("PASS session recovery and reload preserve the member deep link");
  } finally {
    await p.context().close();
  }
}
async function previewSwitch() {
  const original = "/wallet?owner=202&part=journal";
  const activate = (p) => p.getByRole("link", { name: "体验新版", exact: true });
  for (const width of [1920, 390]) {
    const pilot = await pageFor("member", width, width === 390 ? 844 : 1080);
    try {
      await pilot.goto(origin + original);
      await expect(pilot).toHaveURL(origin + "/member.html#" + original);
      await expect(main(pilot)).toContainText("追击赏金");
      await button(pilot, "账户选项").click();
      await expect(pilot.getByRole("menuitem", { name: "打开原页面" })).toHaveCount(0);
      await pilot.keyboard.press("Escape");
      await pilot.goto(origin + original + "#original");
      await expect(pilot).toHaveURL(origin + "/member.html#" + original);
      await pilot.reload();
      await expect(activate(pilot)).toHaveCount(0);
      await expect.poll(() => pilot.evaluate(() =>
        document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      await expect(pilot).toHaveURL(origin + "/member.html#" + original);
      await expect(main(pilot)).toContainText("追击赏金");
      await pilot.goto(origin + "/workspace/?ignored=1#original");
      await expect(pilot).toHaveURL(origin + "/member.html#/workspace?ignored=1");
      await pilot.goto(origin + "/account");
      await expect(pilot).toHaveURL(origin + "/member.html#/account");
      await expect(main(pilot)).toContainText("生成入群绑定码");
      await pilot.goto(origin + "/");
      await pilot.getByRole("link", { name: "进入工作台" }).click();
      await expect(pilot).toHaveURL(origin + "/member.html#/workspace");
      await expect(main(pilot)).toContainText("常用入口");
    } finally {
      await pilot.context().close();
    }
  }

  const other = await pageFor("outside");
  try {
    await other.goto(origin + "/member.html#/wallet?owner=505&part=journal");
    await expect(other).toHaveURL(origin + "/wallet?owner=505&part=journal");
    await expect(other.locator(".topbar")).toBeVisible();
    await expect(activate(other)).toHaveCount(0);
    await other.goto(origin + "/member.html#/services");
    await expect(other).toHaveURL(origin + "/workspace");
    await expect(other.locator(".topbar")).toBeVisible();
    await expect(activate(other)).toHaveCount(0);
  } finally {
    await other.context().close();
  }
  console.log("PASS unified member UI on desktop and phone, home, account, bookmarked links and excluded accounts");
}

async function run() {
  const admin = await pageFor("admin");
  const member = await pageFor("member", 390, 844);
  const officer = await pageFor("officer", 1366, 768);
  const failed = [];
  async function scenario(name, run) {
    try {
      await run();
    } catch (e) {
      failed.push(name);
      console.error(name, String(e).slice(0, 520));
    }
  }
  if (process.env.SEAT_MEMBER_REQUESTS_ONLY === "1") {
    // The feedback acceptance funds the test member’s redemption balance.
    await scenario("feedback", () => feedback(member, admin));
    await scenario("exchange", () => exchange(member, admin));
    await scenario("requests", () => requests(member));
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
    return;
  }
  await scenario("entries", entryPoints);
  await scenario("preview switch", previewSwitch);
  await Promise.all([
    scenario("desktop", () => desktop(admin)),
    scenario("mobile", () => mobile(member)),
    scenario("specialist", () => specialist(officer)),
    scenario("profile", onboarding),
  ]);
  await scenario("phone", () => smallScreen(admin));
  await scenario("feedback", () => feedback(member, admin));
  await scenario("scope picker", accessScopes);
  await scenario("roles", () => roles(admin, officer));
  await scenario("exchange", () => exchange(member, admin));
  await scenario("requests", () => requests(member));
  await scenario("characters", () => characters(member));
  await scenario("disabled", reducedCatalog);
  await scenario("logout", async () => {
    await check(officer, "account", "生成入群绑定码");
    const other = await officer.context().newPage();
    await check(other, "workspace", "常用入口");
    const offline = await officer.context().newPage();
    await offline.addInitScript(() => { window.BroadcastChannel = undefined; });
    await check(offline, "workspace", "常用入口");
    await button(officer, "退出登录").click();
    await expect(officer).toHaveURL(origin + "/");
    await officer.goto(origin + "/member.html#/wallet");
    await expect(officer.getByText("请先登录", { exact: true })).toBeVisible();
    await expect(officer.getByText("Pilot 303")).toHaveCount(0);
    const signedOut = async (tab) => {
      await expect(tab.getByRole("heading", { name: "请先登录" })).toBeVisible({ timeout: 6000 });
      await expect(tab.getByText("Pilot 303")).toHaveCount(0);
      await expect(tab.locator("#member-main")).toHaveCount(0);
    };
    await signedOut(other);
    const unauthorized = offline.waitForResponse((r) =>
      r.status() === 401 && new URL(r.url()).pathname !== "/api/v1/identity/session",
    );
    await offline.goto(origin + "/member.html#/contracts");
    await unauthorized;
    await signedOut(offline);
    await other.close();
    await offline.close();
    console.log("PASS logout across tabs, including a 401 without BroadcastChannel");
  });
  expect(errors).toEqual([]);
  expect(failed).toEqual([]);
}
try {
  await run();
} finally {
  await browser.close();
}
