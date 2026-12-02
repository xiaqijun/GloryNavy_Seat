import { test, expect, type Page } from "@playwright/test";

async function setup(page: Page, locale = "zh-CN") {
  await page.addInitScript((locale) => localStorage.setItem("glorynavy.locale", locale), locale);
  await page.route("https://images.evetech.net/**", (route) => route.abort());
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = {};
    if (path === "/api/v1/modules") data = ["system", "identity", "eve", "access", "feedback"].map((id) => ({ id, api_version: 1, version: "0.1.0" }));
    if (path === "/api/v1/identity/session") data = { authenticated: true, session: {
      user_id: "00000000-0000-4000-8000-000000000001", character: { id: "123", name: "Pilot" },
      csrf_token: "csrf", expires_at: "2099-01-01T00:00:00Z",
    } };
    if (path === "/api/v1/access/me") data = { administrator: true, can_manage: true, characters: [], site_roles: [] };
    if (path === "/api/v1/feedback/tickets") data = { tickets: [], next_before: "", administrator: true };
    await route.fulfill({ json: { data } });
  });
}

async function select(page: Page, name: string) {
  await page.getByRole("combobox", { name: /^(主题|Theme)$/ }).click();
  await page.getByRole("option", { name, exact: true }).click();
}

test("session loading and errors use the standalone system surface", async ({ page }) => {
  await setup(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/identity/session", async route => {
    await pending;
    await route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Access denied" } } });
  });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
  try {
    await page.goto("/feedback", { waitUntil: "domcontentloaded" });
    const loading = page.locator('#root > p[role="status"]');
    await expect(loading).toHaveCSS("border-radius", "12px");
    const progress = () => loading.evaluate(el => getComputedStyle(el, "::before").animationName);
    await expect.poll(progress).toBe("workspace-progress");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(progress).toBe("none");
  } finally {
    release();
  }
  const error = page.locator('#root > [role="alert"]');
  await expect(error).toBeVisible();
  await expect(error).toHaveCSS("border-inline-start-width", "3px");
});

test("theme follows the system and explicit preferences survive navigation and reload", async ({ page }) => {
  await setup(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/feedback");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await select(page, "浅色");
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "light" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await select(page, "暗色");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await select(page, "跟随系统");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-theme", "dark");
});

test("member content reaches the desktop window edges and fills mobile width", async ({ page, isMobile }, info) => {
  await setup(page);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/feedback");
  await expect(page.getByRole("button", { name: "提交反馈", exact: true })).toBeVisible();
  const sidebar = page.locator("#member-sidebar");
  const content = page.locator(".main-shell");
  const surface = page.locator(isMobile ? ".app-shell" : "body");
  await expect(surface).toHaveCSS("background-color", isMobile ? "rgb(240, 242, 247)" : "rgb(250, 250, 251)");
  const toolbar = content.locator(":scope > .topbar");
  await expect(toolbar.getByRole("heading", { level: 1 })).toHaveText("意见反馈");
  await expect(toolbar.getByRole("combobox", { name: "主题" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "切换为英文" })).toBeVisible();
  await expect(toolbar).toHaveCSS("border-radius", "20px");
  await expect(toolbar).toHaveCSS("border-bottom-width", "1px");
  await expect(toolbar).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const rail = (await sidebar.boundingBox())!;
  const pane = (await content.boundingBox())!;
  if (isMobile) {
    expect(pane.y).toBeGreaterThanOrEqual(rail.y + rail.height);
    expect(pane.width).toBe(rail.width);
  } else {
    expect(pane.x - rail.x - rail.width).toBeGreaterThanOrEqual(10);
    expect(pane.y).toBe(0);
    expect(pane.x + pane.width).toBe(await page.evaluate(() => document.documentElement.clientWidth));
    await expect(sidebar).toHaveCSS("border-top-right-radius", "22px");
    await expect(content).toHaveCSS("border-top-left-radius", "0px");
    await expect(content).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(sidebar).toHaveCSS("backdrop-filter", "blur(22px)");
    await page.emulateMedia({ contrast: "more" });
    await expect(sidebar).toHaveCSS("backdrop-filter", "none");
    await expect(sidebar).toHaveCSS("background-color", "rgb(237, 240, 247)");
    await page.emulateMedia({ contrast: "no-preference" });
  }
  await page.screenshot({ path: info.outputPath("member-window-light.png") });
  await select(page, "暗色");
  await expect(surface).toHaveCSS("background-color", isMobile ? "rgb(35, 38, 48)" : "rgb(32, 33, 38)");
  await expect(toolbar).toHaveCSS("background-color", "rgb(43, 47, 57)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("member-window-dark.png") });
});

test("system typography and motion across buttons, sheets, and menus", async ({ page, isMobile }) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/feedback");
  const open = page.getByRole("button", { name: "提交反馈", exact: true });
  await expect(open).toBeVisible();
  expect(await open.evaluate((button) => getComputedStyle(button).fontFamily)).toMatch(/^system-ui\b/);

  if (isMobile) {
    await open.press("Enter");
  } else {
    await open.hover();
    await page.mouse.down();
    await expect(open).toHaveCSS("scale", "0.975");
    await page.mouse.up();
  }

  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCSS("animation-name", "workspace-sheet-in");
  const selectType = dialog.getByRole("combobox");
  await selectType.click();
  const menu = page.getByRole("listbox");
  await expect(menu).toHaveCSS("animation-name", "workspace-menu-in");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(selectType).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await open.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS("animation-name", "none");
  await selectType.click();
  await expect(menu).toBeVisible();
  await expect(menu).toHaveCSS("animation-name", "none");
});

for (const locale of ["zh-CN", "en"]) {
  test(`theme controls and dark dialogs keep the form draft ${locale}`, async ({ page }, info) => {
    await setup(page, locale);
    const en = locale === "en";
    await page.goto("/feedback");
    const theme = page.getByRole("combobox", { name: en ? "Theme" : "主题", exact: true });
    await theme.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name: en ? "Dark" : "暗色", exact: true }).click();
    await expect(theme).toBeFocused();
    const open = page.getByRole("button", { name: en ? "Submit feedback" : "提交反馈", exact: true });
    await expect(open).toHaveCSS("border-radius", "8px");
    await expect(open).toHaveCSS("background-color", "rgb(131, 186, 255)");
    await open.click();
    const dialog = page.getByRole("dialog");
    const title = dialog.getByLabel(en ? "Title" : "标题", { exact: true });
    await title.fill("Theme draft — 保留输入");
    await page.emulateMedia({ colorScheme: "light" });
    // Cross-tab updates must repaint without a document reload or lost draft.
    await page.evaluate(() => {
      localStorage.setItem("glorynavy.theme", "light");
      dispatchEvent(new StorageEvent("storage", { key: "glorynavy.theme", storageArea: localStorage }));
    });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(title).toHaveValue("Theme draft — 保留输入");
    await page.evaluate(() => {
      localStorage.setItem("glorynavy.theme", "dark");
      dispatchEvent(new StorageEvent("storage", { key: "glorynavy.theme", storageArea: localStorage }));
    });
    await expect(title).toHaveValue("Theme draft — 保留输入");
    await expect(dialog).toHaveCSS("background-color", "rgb(43, 47, 57)");
    await expect(title).toHaveCSS("color", "rgb(242, 242, 245)");
    await dialog.getByRole("combobox").click();
    await expect(page.getByRole("listbox")).toHaveCSS("background-color", "rgb(43, 47, 57)");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`dark-form-${locale}.png`), fullPage: true });
  });
}

test("saved theme runs before React", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem("glorynavy.theme", "dark"));
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).not.toHaveAttribute("data-app-ready");
  await page.goto("/feedback", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#boot-fallback")).toHaveCSS("background-color", "rgb(16, 28, 28)");
  await expect(page.locator("#boot-fallback a")).toHaveCSS("color", "rgb(132, 219, 197)");
});

test("privacy settings fall back to the system", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, "getItem", { value() { throw new DOMException("Blocked", "SecurityError"); } });
    Object.defineProperty(Storage.prototype, "setItem", { value() { throw new DOMException("Blocked", "SecurityError"); } });
  });
  await page.emulateMedia({ colorScheme: "dark" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/feedback");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await select(page, "浅色");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(errors).toEqual([]);
});

test("real browser tabs synchronize preferences and invalid values use the system", async ({ page, context }) => {
  await setup(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/feedback");
  const other = await context.newPage();
  await setup(other);
  await other.goto("/feedback");
  await select(other, "暗色");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await other.evaluate(() => localStorage.setItem("glorynavy.theme", "invalid"));
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.bringToFront();
  await select(page, "暗色");
  await other.evaluate(() => localStorage.clear());
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await other.close();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`public home shares the member toolbar and content palette in ${colorScheme} mode`, async ({ page }, info) => {
    await setup(page);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/feedback");
    const memberAction = page.getByRole("button", { name: "提交反馈", exact: true });
    await expect(memberAction).toBeVisible();
    const actionColor = await memberAction.evaluate(el => getComputedStyle(el).backgroundColor);
    const toolbar = await page.locator(".main-shell > .topbar").evaluate(el => {
      const style = getComputedStyle(el);
      const pane = document.createElement("span").style;
      pane.color = style.getPropertyValue("--workbench-pane").trim();
      return { pane: pane.color, surface: style.backgroundColor, border: style.borderTopColor, radius: style.borderTopLeftRadius };
    });
    expect(toolbar.pane).toBeTruthy();

    await page.goto("/#strength");
    await expect(page.getByRole("combobox", { name: "主题", exact: true })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    const header = page.locator(".landing-header");
    await expect(header).toHaveCSS("background-color", toolbar.surface);
    await expect(header).toHaveCSS("border-top-color", toolbar.border);
    await expect(header).toHaveCSS("border-top-left-radius", toolbar.radius);
    await expect(page.locator("#strength")).toHaveCSS("background-color", toolbar.pane);
    await expect(page.getByRole("link", { name: "进入工作台" })).toHaveCSS("background-color", actionColor);
    await expect(page.locator("#home").getByRole("link", { name: "加入我们", exact: true })).toHaveCSS("background-color", actionColor);
    await expect(page.getByRole("link", { name: "查看公开战绩" })).toHaveCSS("color", actionColor);
    await page.locator("#strength").scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`${colorScheme}-home.png`), fullPage: false });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("existing PAP chart repaints immediately when the theme changes", async ({ page }, info) => {
  await setup(page);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.route("**/api/v1/modules", (route) => route.fulfill({ json: { data:
    ["system", "identity", "eve", "access", "attendance"].map((id) => ({ id, api_version: 1, version: "0.1.0" })),
  } }));
  await page.route("**/api/v1/attendance/pap-requirement", (route) => route.fulfill({ json: { data: {
    source: "alliance", monthly_points: 3, version: "1", can_manage: false,
  } } }));
  await page.route("**/api/v1/attendance/alliance-pap", (route) => route.fulfill({ json: { data: {
    source: "alliance", month: "2026-10", points: 1, available: true, complete: true,
    state: "ready", records_total: 1, last_synced_at: "2026-10-23T00:00:00Z",
    characters: [], version: "1", can_manage: false,
  } } }));
  await page.goto("/workspace");
  const ring = page.locator(".ring-progress");
  await expect(ring.locator('path[fill="#83baff"]')).toHaveCount(1);
  await select(page, "浅色");
  await expect(ring.locator('path[fill="#0068ce"]')).toHaveCount(1);
  await select(page, "暗色");
  await expect(ring.locator('path[fill="#83baff"]')).toHaveCount(1);
  await expect(page.locator(".ring-progress-value")).toHaveText("1");
  await page.screenshot({ path: info.outputPath("dark-chart.png"), fullPage: true });
});

test("theme text tokens retain readable contrast on their matching surfaces", async ({ page }) => {
  await setup(page);
  await page.goto("/feedback");
  for (const mode of ["暗色", "浅色"]) {
    await select(page, mode);
    const contrasts = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      const light = (token: string) => {
        const hex = style.getPropertyValue(token).trim().slice(1);
        const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
        const rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
          .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      };
      return [
        ["--foreground", "--card"], ["--muted", "--card"],
        ["--text-subtle", "--card"], ["--text-subtle", "--surface-muted"],
        ["--muted", "--background"], ["--text-secondary", "--surface-muted"],
        ["--foreground", "--workbench-sidebar"], ["--text-secondary", "--workbench-sidebar"],
        ["--rail-selected-ink", "--rail-selected"], ["--muted", "--workbench-pane"],
        ["--primary-foreground", "--primary"], ["--primary-hover", "--info-surface"],
        ["--danger-text", "--danger-surface"], ["--success", "--success-surface"],
        ["--warning-text", "--warning-surface"],
      ].map(([text, background]) => {
        const a = light(text), b = light(background);
        return { text, background, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
      });
    });
    for (const pair of contrasts) expect(pair.ratio, `${mode}: ${pair.text}/${pair.background}`).toBeGreaterThanOrEqual(4.5);
  }
});

test("keyboard selection stays visible in high-contrast portaled menus", async ({ page }) => {
  await setup(page);
  await page.goto("/feedback");
  const open = page.getByRole("button", { name: "提交反馈", exact: true });
  // Each system preference must work independently of the other.
  for (const preference of [
    { contrast: "more", forcedColors: "none" },
    { contrast: "no-preference", forcedColors: "active" },
  ] as const) {
    await page.emulateMedia({ ...preference, reducedMotion: "reduce" });
    await open.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const trigger = dialog.getByRole("combobox");
    await trigger.press("Space");
    await page.keyboard.press("ArrowDown");
    const current = page.getByRole("listbox").locator('[role="option"][data-highlighted]');
    await expect(current).toBeFocused();
    await expect(current).toHaveCSS("outline-style", "solid");
    expect(await current.evaluate((item) => parseFloat(getComputedStyle(item).outlineWidth))).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
  }
});
