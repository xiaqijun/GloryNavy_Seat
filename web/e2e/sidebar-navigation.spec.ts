import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

const modules = [
  "system",
  "identity",
  "eve",
  "access",
  "approval",
  "attendance",
  "fittings",
  "skills",
  "welfare",
  "exchange",
  "wallet",
  "market",
  "courier",
  "feedback",
  "community",
  "reminder",
  "sentry",
  "structures",
  "loan",
];

async function setup(
  page: Page,
  role: "administrator" | "member" | "officer",
  enabled = modules,
) {
  await page.route("https://images.evetech.net/**", (route) => route.abort());
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown;
    if (path === "/api/v1/modules")
      data = enabled.map((id) => ({ id, api_version: 1, version: "0.1.0" }));
    else if (path === "/api/v1/identity/session")
      data = {
        authenticated: true,
        session: {
          user_id: "member",
          character: { id: "123", name: "Pilot" },
          csrf_token: "csrf",
          expires_at: "2099-01-01T00:00:00Z",
        },
      };
    else if (path === "/api/v1/access/me")
      data = {
        administrator: role === "administrator",
        can_manage: role === "administrator",
        can_manage_sync: role === "administrator",
        site_roles: [],
        characters: [],
      };
    else if (path === "/api/v1/approval/context")
      data = {
        allowed: role !== "member",
        sources: [],
        corporations: [],
        people: [],
        unavailable: [],
      };
    else
      return route.fulfill({
        status: 403,
        json: { error: { message: "Unavailable in navigation fixture" } },
      });
    return route.fulfill({ json: { data } });
  });
}

async function openMenu(page: Page) {
  const toggle = page.locator(".navigation-toggle");
  await expect(page.locator("#workspace-navigation")).toBeAttached();
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) !== "true"
  )
    await toggle.click();
  return page.locator("#workspace-navigation");
}

test("desktop sidebar and mobile menu toggles retain keyboard focus", async ({ page, isMobile }) => {
  await setup(page, "administrator");
  await page.goto("/wallet?lang=zh-CN");
  const rail = page.locator("#member-sidebar");
  const main = page.locator(".main-shell");
  await expect(rail).toBeVisible();
  if (isMobile) {
    const toggle = rail.getByRole("button", { name: "菜单", exact: true });
    const nav = rail.locator("#workspace-navigation");
    await expect(toggle).toHaveAttribute("aria-controls", "workspace-navigation");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(nav).toBeHidden();
    await toggle.tap();
    await expect(nav).toBeVisible();
    await expect(nav.locator('a[href="/wallet"]')).toHaveAttribute("aria-current", "page");
    await toggle.focus();
    await toggle.press("Space");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(nav).toBeHidden();
    await expect(rail.locator(".brand")).toBeVisible();
    await toggle.press("Enter");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(nav.locator('a[href="/wallet"]')).toBeVisible();
    return;
  }
  const hide = page.getByRole("button", { name: "隐藏侧栏" });
  const openWidth = (await main.boundingBox())!.width;
  await hide.focus();
  await hide.press("Enter");
  await expect(rail).toBeHidden();
  const show = page.getByRole("button", { name: "显示侧栏" });
  await expect(show).toBeFocused();
  await expect(show).toHaveAttribute("aria-expanded", "false");
  expect((await main.boundingBox())!.width).toBeGreaterThan(openWidth);
  await show.press("Enter");
  await expect(rail).toBeVisible();
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute("aria-expanded", "true");
});

test("short screens reach the last menu link by scrolling and keyboard", async ({ page, isMobile }) => {
  await setup(page, "administrator");
  await page.setViewportSize(isMobile ? { width: 375, height: 460 } : { width: 1280, height: 360 });
  await page.goto("/wallet?lang=zh-CN");
  const rail = page.locator("#member-sidebar");
  const toggle = rail.getByRole("button", { name: "菜单", exact: true });
  if (isMobile) await toggle.tap();
  const nav = rail.getByRole("navigation", { name: "主导航" });
  const help = nav.getByRole("link", { name: "使用帮助" });
  await expect(help).toBeVisible();
  const scrollTop = () => rail.evaluate((element) => element.scrollTop);
  if (isMobile) {
    // The phone menu scrolls with the document.
    await expect(help).not.toBeInViewport();
    const beforeSwipe = await page.evaluate(() => scrollY);
    const touch = await page.context().newCDPSession(page);
    try {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 180, y: 400 }] });
      for (let y = 350; y >= 50; y -= 50) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 180, y }] });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await touch.detach();
    }
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(beforeSwipe);
    expect(await scrollTop()).toBe(0);
    // The toggle can still have focus after the swipe. Return to the start of the menu.
    await toggle.scrollIntoViewIfNeeded();
  } else {
    await expect(rail).toHaveCSS("scrollbar-width", "none");
    const bounds = (await rail.boundingBox())!;
    expect(await rail.evaluate((element) => element.scrollHeight)).toBeGreaterThan(bounds.height);
    await page.mouse.move(bounds.x + 40, bounds.y + 120);
    await page.mouse.wheel(0, 200);
    await expect.poll(scrollTop).toBeGreaterThan(0);
  }

  const start = isMobile ? toggle : rail.locator(".brand");
  await start.focus();
  await expect(start).toBeInViewport();
  const entries = nav.locator("a:visible, button:visible");
  const count = await entries.count();
  for (let i = 0; i < count; i++) await page.keyboard.press("Tab");
  await expect(help).toBeFocused();
  await expect(help).toBeInViewport();

  if (isMobile) {
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/help(?:[?#]|$)/);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  } else {
    await page.emulateMedia({ forcedColors: "active" });
    await expect(rail).toHaveCSS("scrollbar-width", "auto");
  }
});

for (const language of ["zh-CN", "en"]) {
  test(`${language}: 分组、当前页、键盘、历史与手机收起`, async ({
    page,
  }, info) => {
    await setup(page, "administrator");
    await page.goto(`/wallet?lang=${language}`);
    const nav = await openMenu(page);
    const english = language === "en";
    await expect(nav.locator(".navigation-group-trigger")).toHaveText(
      english
        ? [
            "Corporation",
            "Combat & training",
            "Assets & services",
            "Benefits & exchange",
            "Administration",
          ]
        : ["军团事务", "作战训练", "资产服务", "福利兑换", "系统管理"],
    );
    await expect(nav.locator(".navigation-primary > a")).toHaveText(
      english
        ? ["Dashboard", "Request center", "Approval center"]
        : ["工作台", "申请中心", "审批中心"],
    );
    await expect(nav.locator(".navigation-footer a")).toHaveText(
      english ? ["Feedback", "User guide"] : ["意见反馈", "使用帮助"],
    );
    await expect(
      nav.locator('.navigation-footer a[href="/help"]'),
    ).toBeVisible();
    await expect(nav.locator("#navigation-finance a")).toHaveText(
      english
        ? ["Wallet", "Contracts", "Item appraisal", "Loans", "Courier service"]
        : ["钱包", "合同", "物品估价", "贷款", "快递服务"],
    );
    await expect(nav.locator('a[href="/wallet"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    const corporation = nav.locator('[aria-controls="navigation-corporation"]');
    await corporation.focus();
    await page.keyboard.press("Enter");
    await expect(corporation).toHaveAttribute("aria-expanded", "true");
    await expect(nav.locator("#navigation-finance")).toBeHidden();
    await expect(nav.locator("#navigation-corporation a")).toHaveText(
      english
        ? [
            "Corporation operations",
            "Corporation attendance",
            "Structure management",
            "Members",
          ]
        : ["军团运营", "军团考勤", "建筑管理", "成员"],
    );
    await page.keyboard.press("Space");
    await expect(corporation).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Tab");
    await expect(
      nav.locator('[aria-controls="navigation-operations"]'),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await nav.locator('a[href="/skills"]').click();
    await expect(page).toHaveURL(/\/skills$/);
    if (info.project.name !== "desktop")
      await expect(page.locator(".navigation-toggle")).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    await openMenu(page);
    await expect(
      nav.locator('[aria-controls="navigation-operations"]'),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(nav.locator('a[href="/skills"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.goBack();
    await openMenu(page);
    await expect(
      nav.locator('[aria-controls="navigation-finance"]'),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(nav.locator('a[href="/wallet"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect.poll(() => nav.locator("a:visible, button:visible").evaluateAll(
      (els) => els
        .filter((el) => el.getBoundingClientRect().height < 44)
        .map((el) => el.textContent),
    )).toEqual([]);
    mkdirSync(".local/navigation/screenshots", { recursive: true });
    await page.screenshot({
      path: `.local/navigation/screenshots/${language}-${info.project.name}.png`,
      fullPage: true,
    });
    if (info.project.name !== "desktop") {
      await page.keyboard.press("Escape");
      await expect(page.locator(".navigation-toggle")).toBeFocused();
      await expect(nav).toBeHidden();
      await openMenu(page);
      await nav.locator('.navigation-footer a[href="/help"]').focus();
      await page.keyboard.press("Escape");
      await expect(page.locator(".navigation-toggle")).toBeFocused();
      await expect(nav).toBeHidden();
    }
  });

  for (const role of ["member", "officer"] as const) {
    test(`${language}: ${role} 不显示越权入口`, async ({ page }) => {
      await setup(page, role);
      await page.goto(`/wallet?lang=${language}`);
      const nav = await openMenu(page);
      await expect(
        nav.locator('[aria-controls="navigation-administration"]'),
      ).toHaveCount(0);
      for (const path of [
        "/access",
        "/members",
        "/operations",
        "/rewards",
        "/sync",
        "/system",
        "/reminders",
        "/community",
      ])
        await expect(nav.locator(`a[href="${path}"]`)).toHaveCount(0);
      await expect(nav.locator('a[href="/approvals"]')).toHaveCount(
        role === "officer" ? 1 : 0,
      );
      await expect(nav.locator('a[href="/requests"]')).toHaveCount(1);
      await expect(nav.locator("#navigation-corporation a")).toHaveCount(2);
      await expect(nav.locator("#navigation-benefits a")).toHaveCount(2);
    });
  }

  test(`${language}: 停用模块后隐藏空组与反馈`, async ({ page }) => {
    await setup(page, "member", ["system", "identity", "access", "wallet"]);
    await page.goto(`/wallet?lang=${language}`);
    const nav = await openMenu(page);
    await expect(nav.locator(".navigation-group-trigger")).toHaveCount(1);
    await expect(
      nav.locator('.navigation-footer a[href="/feedback"]'),
    ).toHaveCount(0);
    await expect(
      nav.locator('.navigation-footer a[href="/help"]'),
    ).toBeVisible();
    await expect(nav.locator("a")).toHaveCount(4);
    await expect(nav.locator('a[href="/requests"]')).toBeVisible();
    await expect(nav.locator('a[href="/wallet"]')).toBeVisible();
  });
}

test("grouped navigation opens pages by keyboard without a page finder", async ({ page }) => {
  await setup(page, "member");
  await page.goto("/help?lang=zh-CN");
  const nav = await openMenu(page);
  await expect(nav.getByRole("textbox")).toHaveCount(0);
  await expect(nav.getByRole("searchbox")).toHaveCount(0);
  const finance = nav.getByRole("button", { name: "资产服务" });
  await finance.focus();
  await finance.press("Enter");
  const contract = nav.getByRole("link", { name: "合同", exact: true });
  await expect(contract).toBeVisible();
  await contract.focus();
  await contract.press("Enter");
  await expect(page).toHaveURL(/\/contracts$/);
});

test("top title card keeps the selected theme and language on navigation", async ({ page }, info) => {
  await setup(page, "member");
  await page.goto("/help?lang=zh-CN&topic=wallet");
  const card = page.locator(".topbar");
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("使用帮助");
  await card.getByRole("combobox", { name: "主题" }).click();
  await page.getByRole("option", { name: "暗色", exact: true }).click();
  await card.getByRole("button", { name: "切换为英文" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page).toHaveURL(/topic=wallet/);
  const nav = await openMenu(page);
  await nav.locator('a[href="/workspace"]').click();
  await expect(page).toHaveURL(/\/workspace(?:[?#]|$)/);
  const heading = card.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Dashboard");
  await expect(heading).toBeVisible();
  await expect(page).toHaveTitle("Dashboard · GloryNavy");
  await expect(card.getByRole("combobox", { name: "Theme" })).toBeVisible();
  await card.screenshot({ path: info.outputPath("workspace-title-card-dark-en.png") });
});
